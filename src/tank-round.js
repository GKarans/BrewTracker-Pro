const roundKey = (key) => `brewtracker:tank-round:${key}`;

function uniqueTankNumbers(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(Number).filter((value) => Number.isInteger(value) && value > 0))];
}

export function createTankRound(storage, scope, tankNumbers, startedAt = new Date().toISOString()) {
  const tanks = uniqueTankNumbers(tankNumbers);
  if (!tanks.length) return null;
  const round = { tanks, index: 0, visited: [], skipped: [], startedAt, completedAt: null };
  storage.setItem(roundKey(scope), JSON.stringify(round));
  return round;
}

export function readTankRound(storage, scope) {
  try {
    const raw = storage.getItem(roundKey(scope));
    if (!raw) return null;
    const value = JSON.parse(raw);
    const tanks = uniqueTankNumbers(value?.tanks);
    if (!tanks.length) return null;
    return {
      tanks,
      index: Math.max(0, Math.min(tanks.length, Number.isInteger(value.index) ? value.index : 0)),
      visited: uniqueTankNumbers(value.visited).filter((number) => tanks.includes(number)),
      skipped: uniqueTankNumbers(value.skipped).filter((number) => tanks.includes(number)),
      startedAt: typeof value.startedAt === "string" ? value.startedAt : "",
      completedAt: typeof value.completedAt === "string" ? value.completedAt : null,
    };
  } catch {
    return null;
  }
}

export function advanceTankRound(storage, scope, round, outcome = "visited", at = new Date().toISOString()) {
  if (!round || round.index >= round.tanks.length) return round;
  const number = round.tanks[round.index];
  const bucket = outcome === "skipped" ? "skipped" : "visited";
  if (!round[bucket].includes(number)) round[bucket].push(number);
  const next = { ...round, index: round.index + 1 };
  if (next.index >= next.tanks.length) next.completedAt = at;
  storage.setItem(roundKey(scope), JSON.stringify(next));
  return next;
}

export function clearTankRound(storage, scope) {
  storage.removeItem(roundKey(scope));
}

export function finishTankRound(storage, scope, round, at = new Date().toISOString()) {
  if (!round) return null;
  const finished = { ...round, index: round.tanks.length, completedAt: at };
  storage.setItem(roundKey(scope), JSON.stringify(finished));
  return finished;
}
