import { ANALYSIS_METRICS, averageCurve, fermentationMetrics, seriesForBatch } from "./analytics.js";
import { calculateLossLedger } from "./domain.js";

const reportDate = (value, withTime = false) => new Intl.DateTimeFormat("lv-LV", withTime
  ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
  : { day: "2-digit", month: "2-digit", year: "numeric" })
  .format(new Date(withTime ? value : `${String(value).slice(0, 10)}T12:00:00`));

function escape(value) {
  return String(value ?? "-").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function number(value, digits = 1) {
  return value == null || !Number.isFinite(Number(value)) ? "-" : Number(value).toFixed(digits);
}

function chart(metric, batch, historical) {
  const current = seriesForBatch(batch, metric);
  const average = averageCurve(historical, metric);
  const points = [...current, ...average].filter((point) => point?.value != null);
  if (!points.length) return `<div class="no-chart">Nav pietiekamu ${escape(ANALYSIS_METRICS[metric].label)} datu līknei.</div>`;
  const min = Math.min(...points.map((point) => point.value));
  const max = Math.max(...points.map((point) => point.value));
  const span = Math.max(0.001, max - min);
  const maxDay = Math.max(1, ...points.map((point) => point.day));
  const x = (point) => 42 + (point.day / maxDay) * 418;
  const y = (point) => 145 - ((point.value - min) / span) * 108;
  const line = (series) => series.length ? series.map((point, index) => `${index ? "L" : "M"}${x(point).toFixed(1)},${y(point).toFixed(1)}`).join(" ") : "";
  const dots = current.map((point) => `<circle cx="${x(point).toFixed(1)}" cy="${y(point).toFixed(1)}" r="3.3" fill="#e9a916" stroke="#fff2c4" stroke-width="1"><title>${point.day}. diena: ${number(point.value, metric === "gravity" ? 0 : 2)}</title></circle>`).join("");
  return `<figure class="chart"><figcaption><strong>${escape(ANALYSIS_METRICS[metric].label)}${ANALYSIS_METRICS[metric].unit ? `, ${escape(ANALYSIS_METRICS[metric].unit)}` : ""}</strong><span><i class="line white"></i>vēsturiskais vidējais <i class="line yellow"></i>šī partija</span></figcaption><svg viewBox="0 0 500 175" role="img" aria-label="${escape(ANALYSIS_METRICS[metric].label)} līkne"><line x1="42" x2="460" y1="145" y2="145" class="axis"/><line x1="42" x2="42" y1="24" y2="145" class="axis"/><line x1="42" x2="460" y1="85" y2="85" class="grid"/>${average.length > 1 ? `<path d="${line(average)}" class="avg"/>` : ""}${current.length > 1 ? `<path d="${line(current)}" class="current"/>` : ""}${dots}<text x="4" y="30">${number(max, metric === "gravity" ? 0 : 1)}</text><text x="4" y="148">${number(min, metric === "gravity" ? 0 : 1)}</text><text x="370" y="168">Fermentācijas diena 0-${maxDay}</text></svg></figure>`;
}

function insightRows(batch, historical) {
  const stats = fermentationMetrics(batch, historical);
  const latest = stats.latest;
  const rate = stats.gravityRate == null ? "Nav pietiekamu datu" : `${Math.abs(stats.gravityRate).toFixed(1)} blīvuma punkti dienā`;
  const fg = stats.predictedFgDay == null ? "Nav prognozējams" : `${Math.ceil(stats.predictedFgDay)}. fermentācijas diena`;
  const deviation = stats.deviationPercent == null ? "Nav pietiekama vēsturiskā parauga" : `${stats.deviationPercent >= 0 ? "+" : ""}${stats.deviationPercent.toFixed(0)} % pret vidējo`;
  const firstDifference = stats.firstDifference == null ? "Nav konstatēta" : `${stats.firstDifference}. fermentācijas dienā`;
  return `<div class="kpis"><article><small>Pašreizējais blīvums</small><strong>${latest ? latest.value.toFixed(0) : "-"}</strong></article><article><small>Norūgšanas ātrums</small><strong>${rate}</strong></article><article><small>Prognozēts FG</small><strong>${fg}</strong></article><article><small>Novirze no vidējā</small><strong>${deviation}</strong></article><article><small>Pirmā būtiskā atšķirība</small><strong>${firstDifference}</strong></article></div>`;
}

function conclusions(batch, historical) {
  const stats = fermentationMetrics(batch, historical);
  const notes = [];
  if (!historical.length) notes.push("Vēsturiskais salīdzinājums vēl nav iespējams: šim alus profilam nav pabeigtu salīdzināmu partiju.");
  else notes.push(`Salīdzinājumā izmantotas ${historical.length} pabeigtas, līdzīga procesa partijas.`);
  if (stats.firstDifference != null) notes.push(`Procesa novirze no vēsturiskā diapazona sākas ${stats.firstDifference}. fermentācijas dienā. Pārbaudi temperatūras, rauga, misas un spiediena pierakstus šajā periodā.`);
  else if (stats.deviationPercent != null) notes.push("Pašlaik nav būtiskas novirzes no vēsturiskā fermentācijas procesa pēc pieejamajiem datiem.");
  if (stats.predictedFgDay != null) notes.push(`Ja saglabājas pašreizējais temps, FG mērķis varētu tikt sasniegts ap ${Math.ceil(stats.predictedFgDay)}. fermentācijas dienu. Tā ir prognoze, nevis procesa komanda.`);
  notes.push("Lēmumus par recepti, raugu, temperatūru un spundi pieņem operators pēc faktiskajiem mērījumiem un kvalitātes pārbaudes.");
  return `<ul class="conclusions">${notes.map((note) => `<li>${escape(note)}</li>`).join("")}</ul>`;
}

export function openBatchPdfReport({ batch, beer, historicalBatches, operators }) {
  const reportWindow = window.open("", "_blank");
  if (!reportWindow) throw new Error("Pārlūks nobloķēja atskaites logu. Atļauj uznirstošos logus BrewTracker aplikācijai un mēģini vēlreiz.");
  const operatorName = (id) => operators.find((operator) => operator.id === id)?.name || "-";
  const ledger = calculateLossLedger(batch);
  const measurements = [...(batch.measurements || [])].sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
  const actions = [...(batch.actions || [])].sort((a, b) => new Date(a.performedAt) - new Date(b.performedAt));
  const title = `BrewTracker - ${beer?.name || "Partija"} - ${batch.batchNumber}`;
  reportWindow.document.title = title;
  reportWindow.document.write(`<!doctype html><html lang="lv"><head><meta charset="utf-8"><title>${escape(title)}</title><style>
    @page { size:A4; margin:13mm; } *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#14251e;font-size:10px;line-height:1.35;margin:0} h1{font-size:25px;margin:0;color:#102b20} h2{font-size:15px;margin:21px 0 8px;color:#102b20;border-bottom:1px solid #d8e5dc;padding-bottom:5px} h3{font-size:11px;margin:0}.head{border-bottom:4px solid #e9a916;padding-bottom:12px;display:flex;justify-content:space-between;gap:18px}.eyebrow{color:#9a6900;font-weight:bold;letter-spacing:1px;text-transform:uppercase;margin:0 0 4px}.meta{color:#557063;text-align:right}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:13px}.summary article,.kpis article{background:#f1f7f3;border:1px solid #d9e6dc;padding:8px;border-radius:5px}.summary small,.kpis small{display:block;color:#557063}.summary strong{display:block;font-size:14px}.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:7px}.kpis strong{display:block;margin-top:3px;font-size:11px}.chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:11px}.chart{break-inside:avoid;margin:0;border:1px solid #d9e6dc;border-radius:5px;padding:8px}.chart figcaption{display:flex;justify-content:space-between;gap:5px;margin-bottom:2px}.chart figcaption span{font-size:8px;color:#52695d}.line{display:inline-block;width:12px;border-top:2px solid;margin:0 3px}.line.white{border-color:#5c7668}.line.yellow{border-color:#e9a916}.axis{stroke:#8aa096;stroke-width:1}.grid{stroke:#dbe7df;stroke-width:1;stroke-dasharray:3 3}.avg{fill:none;stroke:#4c6c5b;stroke-width:2}.current{fill:none;stroke:#e9a916;stroke-width:2.5}.chart text{font-size:8px;fill:#61786c}.no-chart{height:105px;display:grid;place-items:center;color:#71877b;background:#f7faf8}.table{width:100%;border-collapse:collapse;font-size:9px}.table th{background:#102b20;color:white;text-align:left}.table th,.table td{padding:5px;border:1px solid #d9e6dc}.table tr:nth-child(even){background:#f6faf7}.conclusions{margin:0;padding-left:18px}.conclusions li{margin:5px 0}.foot{margin-top:20px;padding-top:7px;border-top:1px solid #d8e5dc;color:#647b6f;font-size:8px;display:flex;justify-content:space-between}@media print{.print-note{display:none}}@media screen{body{max-width:190mm;margin:12px auto}.print-note{position:fixed;right:18px;top:15px;background:#102b20;color:white;padding:9px 12px;border-radius:5px;font-size:12px}}
  </style></head><body><div class="print-note">Print dialogā izvēlies “Save as PDF” / “Saglabāt kā PDF”.</div><header class="head"><div><p class="eyebrow">Fermentācijas analīzes atskaite</p><h1>${escape(beer?.name || "Nezināms alus")}</h1><p>Partija #${escape(batch.batchNumber)} · Tvertne ${escape(batch.fermenterNumber)}</p></div><div class="meta">Izveidots: ${escape(reportDate(new Date().toISOString(), true))}<br>Vēsturiskais paraugs: ${historicalBatches.length} partijas</div></header><section class="summary"><article><small>Vārīšanas datums</small><strong>${escape(reportDate(batch.brewDate))}</strong></article><article><small>Tilpums</small><strong>${escape(batch.volumeTons)} t</strong></article><article><small>OG / FG mērķis</small><strong>${escape(batch.ogTarget)} / ${escape(batch.fgTarget)}</strong></article><article><small>CO2 mērķis</small><strong>${number(batch.co2Target)} vol</strong></article></section><h2>Vadības kopsavilkums</h2>${insightRows(batch, historicalBatches)}<h2>Rūgšanas līknes pret vēsturisko vidējo</h2><div class="chart-grid">${["gravity","ph","temperature","pressure","co2Vol"].map((metric) => chart(metric, batch, historicalBatches)).join("")}</div><h2>Secinājumi un plānošanas norādes</h2>${conclusions(batch, historicalBatches)}<h2>Mērījumu vēsture</h2><table class="table"><thead><tr><th>Laiks</th><th>Diena</th><th>Blīvums</th><th>pH</th><th>°C</th><th>bar</th><th>CO2</th><th>Darbība</th><th>Operators</th></tr></thead><tbody>${measurements.map((m) => `<tr><td>${escape(reportDate(m.measuredAt, true))}</td><td>${Math.max(0, Math.floor((new Date(m.measuredAt) - new Date(`${batch.brewDate}T00:00:00Z`)) / 86400000))}</td><td>${number(m.gravity,0)}</td><td>${number(m.ph,2)}</td><td>${number(m.temperature)}</td><td>${number(m.pressure,2)}</td><td>${number(m.co2Vol)}</td><td>${escape(m.actionType || "-")}</td><td>${escape(operatorName(m.operatorId))}</td></tr>`).join("") || `<tr><td colspan="9">Mērījumu nav.</td></tr>`}</tbody></table><h2>Procesa darbības</h2><table class="table"><thead><tr><th>Darbība</th><th>Laiks</th><th>Blīvums</th><th>pH</th><th>°C</th><th>bar</th><th>Operators</th></tr></thead><tbody>${actions.map((a) => `<tr><td>${escape(a.type)}</td><td>${escape(reportDate(a.performedAt, true))}</td><td>${number(a.gravity,0)}</td><td>${number(a.ph,2)}</td><td>${number(a.temperature)}</td><td>${number(a.pressure,2)}</td><td>${escape(operatorName(a.operatorId))}</td></tr>`).join("") || `<tr><td colspan="7">Procesa darbību nav.</td></tr>`}</tbody></table><h2>Filtrācijas un pildīšanas iznākums</h2><table class="table"><tbody><tr><th>Uz centrifūgu aizlaists</th><td>${number(ledger.sourceLiters,0)} l</td><th>Dzidrā saņemts</th><td>${number(ledger.briteLiters,0)} l</td></tr><tr><th>Centrifūgas bruto skaitītājs</th><td>${number(ledger.centrifugeGrossLiters,0)} l</td><th>Sapildīts</th><td>${number(ledger.packagedLiters,0)} l</td></tr><tr><th>Uz centrifūgu → Dzidra starpība</th><td>${number(ledger.sourceToBriteLossLiters,0)} l</td><th>Dzidra → pildīšana starpība</th><td>${number(ledger.briteToPackageLossLiters,0)} l</td></tr></tbody></table><footer class="foot"><span>BrewTracker Pro · vadības analīze</span><span>Šī atskaite rāda ievadītos datus; tā neveic iekārtu vadību.</span></footer><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),350));</script></body></html>`);
  reportWindow.document.close();
}
