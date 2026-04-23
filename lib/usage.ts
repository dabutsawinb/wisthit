/**
 * In-process daily request counter per model, keyed by UTC date.
 * Counters reset automatically when the UTC date rolls over.
 * Good enough for a single-server dev / MVP; swap for a KV store in prod.
 */

type Entry = { date: string; count: number };
const counters = new Map<string, Entry>();

function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Called after a successful /api/chat completion. */
export function bumpUsage(modelId: string): void {
  if (!modelId) return;
  const d = todayUTC();
  const e = counters.get(modelId);
  if (!e || e.date !== d) {
    counters.set(modelId, { date: d, count: 1 });
  } else {
    e.count += 1;
  }
}

/** Snapshot of today's counters. */
export function getUsageSnapshot(): {
  date: string;
  perModel: Record<string, number>;
  total: number;
} {
  const d = todayUTC();
  const perModel: Record<string, number> = {};
  let total = 0;
  for (const [id, e] of counters) {
    if (e.date !== d) continue;
    perModel[id] = e.count;
    total += e.count;
  }
  return { date: d, perModel, total };
}
