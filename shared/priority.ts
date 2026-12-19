// M3 fair, cold-first priority. Used by the run suggestions (frontend) and
// the cold-night alert (backend). The ONLY inputs are cold, waiting time,
// deadline and quantity still needed. No names, religion, caste or
// identity exist anywhere in the data, so they cannot affect the order.

/** IMD treats a minimum of 10°C or below in the plains as cold-wave territory. */
export const COLD_THRESHOLD_C = 10;

export interface PriorityInput {
  openQty: number;
  urgentBy?: string | null;
  minTempTonight?: number | null;
  lastDeliveredAt?: string | null;
}

export interface Priority {
  score: number;
  reasons: string[];
}

const hoursBetween = (a: number, b: number) => (b - a) / 3_600_000;

export function priorityOf(i: PriorityInput, now = Date.now()): Priority {
  let score = 0;
  const reasons: string[] = [];

  const t = i.minTempTonight;
  if (typeof t === 'number' && t <= COLD_THRESHOLD_C) {
    score += 5 + (COLD_THRESHOLD_C - t) * 3; // colder nights count more
    reasons.push(`Cold night ${Math.round(t)}°C`);
  }

  if (i.lastDeliveredAt) {
    const days = Math.floor(hoursBetween(Date.parse(i.lastDeliveredAt), now) / 24);
    if (days >= 2) {
      score += Math.min(days, 7) * 2; // waiting counts, capped at a week
      reasons.push(`No delivery in ${days} days`);
    }
  } else {
    score += 6;
    reasons.push('No delivery yet');
  }

  if (i.urgentBy) {
    const h = hoursBetween(now, Date.parse(i.urgentBy));
    if (h <= 12) {
      score += 8;
      reasons.push(h <= 0 ? 'Deadline passed' : `Needed within ${Math.max(1, Math.round(h))} h`);
    }
  }

  if (i.openQty > 0) {
    score += Math.min(i.openQty / 5, 10);
    reasons.push(`${i.openQty} still needed`);
  }
  return { score: Math.round(score * 10) / 10, reasons };
}
