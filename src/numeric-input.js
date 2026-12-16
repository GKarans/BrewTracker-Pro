/** Normalize a Latvian or international decimal field without inventing values. */
export function normalizeDecimalInput(value) {
  if (value == null) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  const normalized = raw.replace(",", ".");
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    throw new Error("Izmanto skaitli ar decimālo komatu vai punktu.");
  }
  return normalized;
}

export function parseDecimalInput(value, required = false) {
  const normalized = normalizeDecimalInput(value);
  if (!normalized) {
    if (required) throw new Error("Aizpildi obligāto skaitlisko lauku.");
    return null;
  }
  return Number(normalized);
}
