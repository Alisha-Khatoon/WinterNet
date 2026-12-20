// The codes a collection point or shelter reads out, one per trip: runs
// claimed together share one code. Staff find the right one the way delivery
// apps do: by the name the volunteer gives and where the trip goes.
import { countOf } from '../../../shared/domain';
import type { Code } from './codes';

export interface CodeGroup {
  key: string;
  code: string;
  volunteerName: string;
  placeName: string;
  /** The other end: where a pickup goes, where a drop comes from. */
  otherName: string | null;
  /** "13 socks, 17 blankets". */
  items: string;
  total: number;
}

export function groupCodes(codes: Code[]): CodeGroup[] {
  const by = new Map<string, Code[]>();
  for (const c of codes) {
    const key = `${c.kind}|${c.tripId ?? c.pickupId}`;
    by.set(key, [...(by.get(key) ?? []), c]);
  }
  return [...by.entries()]
    .map(([key, list]) => ({
      key,
      code: list[0].code,
      volunteerName: list[0].volunteerName,
      placeName: list[0].placeName,
      otherName: list[0].otherName ?? null,
      items: list.map((c) => countOf(c.category, c.quantity)).join(', '),
      total: list.reduce((n, c) => n + c.quantity, 0),
    }))
    .sort((a, b) => a.volunteerName.localeCompare(b.volunteerName));
}
