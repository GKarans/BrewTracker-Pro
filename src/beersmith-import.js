// Conservative browser-side reader for BeerSmith XML exports. It extracts
// only fields present in the source (normally RECIPE/NOTES); the server owns
// duplicate detection and the final historical insert.
const datePattern = /(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/;
const numeric = (value) => {
  const parsed = Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
};
const gravity = (value) => {
  const parsed = numeric(value);
  if (parsed == null) return null;
  const candidate = Math.round(parsed >= 0.95 && parsed < 1.2 ? parsed * 1000 : parsed);
  return candidate >= 950 && candidate <= 1200 ? candidate : null;
};
const ph = (value) => {
  const parsed = numeric(value);
  return parsed != null && parsed >= 0 && parsed <= 14 ? parsed : null;
};
const xmlText = (element, names) => {
  for (const name of names) {
    const node = [...element.children].find((child) => child.tagName?.toUpperCase() === name);
    if (node?.textContent?.trim()) return node.textContent.trim();
  }
  return "";
};

function parseDate(value, fallbackYear, brewMonth = null) {
  const match = String(value || "").match(datePattern);
  if (!match) return null;
  let year = match[3] ? Number(match[3]) : fallbackYear;
  if (year < 100) year += 2000;
  if (year < 2010) year = fallbackYear;
  const month = Number(match[2]);
  if (!match[3] && brewMonth && month < brewMonth) year += 1;
  const date = new Date(Date.UTC(year, month - 1, Number(match[1]), 12));
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function actionFor(text) {
  const normalized = text.toLowerCase();
  if (/\b(?:kaķo|katko|hopbag|\bhb\b|\bap\b)/.test(normalized)) return "dry_hop";
  if (/\b(?:uz\s*(?:0|0[.,]5)|met\s+uz\s*0|uz\s+nulli)/.test(normalized)) return "cool";
  if (/\b(?:ciet|piever|griež\s+ciet)/.test(normalized)) return "spund";
  return null;
}

function sourceMeasurements(notes, year, brewMonth, brewDate) {
  const marker = notes.match(/DATUMS-BL[ĪI]VUMS.*?darb[īi]ba\s*\n/i);
  const rows = marker ? notes.slice(marker.index + marker[0].length).split(/\n\s*\n/, 1)[0].split(/\r?\n/).map((row) => row.trim()).filter(Boolean) : [];
  const measurements = [];
  const actionByType = new Map();
  for (const row of rows) {
    const measuredDate = parseDate(row, year, brewMonth);
    if (!measuredDate) continue;
    const action = actionFor(row);
    const rest = row.slice(row.search(datePattern) + (row.match(datePattern)?.[0].length || 0));
    const density = gravity(rest.match(/(?<![\d.])(1?0\d{2,3}|1\.0\d{2})(?!\d)/)?.[1]);
    const rowPh = ph(rest.match(/\bph\s*(\d[.,]\d+)/i)?.[1]);
    const temperature = action === "cool" ? null : numeric(rest.match(/(\d{1,2}[.,]?\d*)\s*[°º]?[cC]\b/)?.[1]);
    const pressure = numeric(rest.match(/(\d[.,]\d+)\s*bar\b/i)?.[1]);
    const record = { measuredAt: `${measuredDate}T12:00:00+00:00`, gravity: density, ph: rowPh, temperature, pressure, co2Vol: null, note: row };
    if ([density, rowPh, temperature, pressure].some((item) => item != null)) measurements.push(record);
    if (action && !actionByType.has(action)) actionByType.set(action, { type: action, performedAt: record.measuredAt, gravity: density, ph: rowPh, temperature, pressure, note: row });
  }
  const og = gravity(notes.match(/MISAS\s+OG\s+TVERTN[ĒE]\s*:\s*([^\n]+)/i)?.[1]);
  const wortPh = ph(notes.match(/MISAS\s+pH\s+TVERTN[ĒE]\s*:\s*([^\n]+)/i)?.[1]);
  if (brewDate && og != null) measurements.unshift({ measuredAt: `${brewDate}T12:00:00+00:00`, gravity: og, ph: wortPh, temperature: null, pressure: null, co2Vol: null, note: "Misas mērījums tvertnē no BeerSmith vēstures" });
  return { measurements, actions: [...actionByType.values()] };
}

function packagingRuns(notes, year, brewMonth, volumeTons) {
  const line = notes.match(/PILD[ĪI]ŠANA\s*([^\n]*)/i)?.[1] || "";
  const dates = line.split(/[\\/,]/).map((item) => parseDate(item, year, brewMonth)).filter(Boolean);
  const values = (pattern, converter) => (notes.match(pattern)?.[1] || "").split(/[\\/]/).map(converter);
  const fgs = values(/(?:^|\n)FG\s*:\s*([^\n]+)/im, gravity);
  const phs = values(/(?:^|\n)pH\s*:\s*([^\n]+)/im, ph);
  const co2s = values(/CO2\s*:\s*([^\n]+)/i, numeric);
  return dates.map((date, index) => ({ runNumber: index + 1, volumeTons: Math.min(4, volumeTons / Math.max(1, dates.length)), packagedAt: `${date}T12:00:00+00:00`, gravity: fgs[index] ?? null, ph: phs[index] ?? null, temperature: null, pressure: null, co2Vol: co2s[index] ?? null, note: "Pildīšana no BeerSmith vēstures" }));
}

function parseRecipe(recipe) {
  const name = xmlText(recipe, ["NAME", "RECIPE_NAME"]);
  const notes = xmlText(recipe, ["NOTES", "TASTE_NOTES", "BREWER_NOTES"]);
  const match = name.match(/^(?:\d{4}\s+)?(\d{5,})\s+(.+?)\s*$/);
  if (!match) return { rejected: `${name || "Bez nosaukuma"}: nav atpazīstams partijas numurs` };
  const batchNumber = match[1];
  const tankFromNotes = Number(notes.match(/TVERTNE\s*NR\s*:\s*(\d{1,2})/i)?.[1]);
  const inferredTank = Number(batchNumber.slice(-2)) >= 10 && Number(batchNumber.slice(-2)) <= 13 ? Number(batchNumber.slice(-2)) : Number(batchNumber.slice(-1));
  const fermenterNumber = tankFromNotes || inferredTank;
  if (!Number.isInteger(fermenterNumber) || fermenterNumber < 1 || fermenterNumber > 12) return { rejected: `${batchNumber}: nav derīga tvertne` };
  const suffixLength = fermenterNumber >= 10 ? 2 : 1;
  const year = 2000 + Number(batchNumber.slice(0, 2));
  const sequence = Number(batchNumber.slice(2, -suffixLength));
  const brewDate = parseDate(notes.match(/DATUMS\s*:\s*([^\n]+)/i)?.[1] || "", year);
  if (!brewDate) return { rejected: `${batchNumber}: trūkst vārīšanas datuma` };
  const brewMonth = Number(brewDate.slice(5, 7));
  const volumeLiters = numeric(xmlText(recipe, ["BATCH_SIZE", "BATCH_VOLUME"]));
  const volumeTons = volumeLiters != null ? Math.max(0.1, volumeLiters / 1000) : (match[2].match(/\b([48])\s*t\b/i)?.[1] ? Number(match[2].match(/\b([48])\s*t\b/i)[1]) : 4);
  const parsed = sourceMeasurements(notes, year, brewMonth, brewDate);
  const ogTarget = gravity(notes.match(/MISAS\s+OG\s+TVERTN[ĒE]\s*:\s*([^\n]+)/i)?.[1]) ?? gravity(xmlText(recipe, ["EST_OG", "OG"]));
  const fgTarget = gravity(notes.match(/(?:^|\n)FG\s*:\s*([^\n]+)/im)?.[1]) ?? gravity(xmlText(recipe, ["EST_FG", "FG"]));
  const coolingGravity = parsed.actions.find((action) => action.type === "cool")?.gravity ?? fgTarget;
  const spundGravity = parsed.actions.find((action) => action.type === "spund")?.gravity ?? null;
  const dryHop = parsed.actions.find((action) => action.type === "dry_hop");
  return { batch: { batchNumber, year, sequence, beerName: match[2].replace(/\s+(?:4|8)t\b/i, "").trim(), fermenterNumber, volumeTons, brewDate, ogTarget, fgTarget, spundGravity, hasDryHop: Boolean(dryHop), dryHopGravity: dryHop?.gravity ?? null, coolingGravity, co2Target: numeric(xmlText(recipe, ["CARBONATION", "CARBONATION_VOL"])) ?? 2.4, measurements: parsed.measurements, actions: parsed.actions, packagingRuns: packagingRuns(notes, year, brewMonth, volumeTons), source: { completionInference: true, rawNotes: notes } } };
}

export async function parseBeerSmithUpload(file) {
  const text = await file.text();
  if (file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("{")) {
    return JSON.parse(text);
  }
  if (typeof DOMParser === "undefined") throw new Error("Šis pārlūks nevar nolasīt BeerSmith XML failu.");
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("BeerSmith fails nav derīgs XML/.bsmx eksports.");
  const recipes = [...document.querySelectorAll("RECIPE")];
  if (!recipes.length) throw new Error("BeerSmith eksportā neatradu nevienu RECIPE ierakstu.");
  const parsed = recipes.map(parseRecipe);
  return { schema: "brewtracker-beersmith-history-v1", source: "BeerSmith XML/.bsmx", batches: parsed.flatMap((item) => item.batch ? [item.batch] : []), rejected: parsed.flatMap((item) => item.rejected ? [item.rejected] : []) };
}
