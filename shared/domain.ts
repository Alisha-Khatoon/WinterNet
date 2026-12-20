// Pure domain logic shared by the Lambda (backend) and the React app (frontend).
// Nothing in here talks to AWS, so it is easy to unit test.

export const CATEGORIES = [
  { id: 'BLANKET', label: 'Blankets' },
  { id: 'ADULT_JACKET', label: 'Adult jackets' },
  { id: 'KIDS_JACKET', label: 'Kids jackets' },
  { id: 'SWEATER', label: 'Sweaters' },
  { id: 'SOCKS_CAPS', label: 'Socks & caps' },
] as const;

export type Category = (typeof CATEGORIES)[number]['id'];

export const isCategory = (v: unknown): v is Category =>
  typeof v === 'string' && CATEGORIES.some((c) => c.id === v);

export const categoryLabel = (id: string) =>
  CATEGORIES.find((c) => c.id === id)?.label ?? id;

export type Role = 'ADMIN' | 'COLLECTOR' | 'SHELTER' | 'VOLUNTEER';
export const SELF_SERVICE_ROLES: Role[] = ['COLLECTOR', 'SHELTER', 'VOLUNTEER'];

// Stock rows are keyed by point + category so there is exactly one counter
// per (collection point, category). That single counter is what the claim
// transaction decrements atomically.
export const stockId = (pointId: string, category: string) => `${pointId}#${category}`;
export const needId = (shelterId: string, category: string) => `${shelterId}#${category}`;

export interface LatLng {
  lat: number;
  lng: number;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Shelters are shown on the public map at ~1 km precision. The exact address
// is only revealed to a volunteer after a successful claim.
export const approxCoord = (x: number) => Math.round(x * 100) / 100;

export interface PointRow { id: string; name: string; lat: number; lng: number }
export interface ShelterRow {
  id: string;
  name: string;
  lat: number;
  lng: number;
  approved?: boolean | null;
  minTempTonight?: number | null;
  lastDeliveredAt?: string | null;
}
export interface StockRow { id: string; pointId: string; category: string; quantity: number }
export interface NeedRow {
  id: string;
  shelterId: string;
  category: string;
  needed: number;
  pledged: number;
  received: number;
  openQty: number;
  urgentBy?: string | null;
}

// openQty = what is still uncovered. It is stored (not computed on read)
// because DynamoDB condition expressions cannot do arithmetic across
// attributes: the claim transaction needs a single number to check
// "openQty >= quantity".
export const openQtyOf = (needed: number, pledged: number, received: number) =>
  needed - pledged - received;

export interface RunSuggestion {
  needId: string;
  shelterId: string;
  shelterName: string;
  pointId: string;
  pointName: string;
  category: string;
  quantity: number;
  tripKm: number;
  urgentBy?: string | null;
  /** Why this run is where it is in the list (from the ranking function). */
  reasons: string[];
  /** The ranking score (higher goes first), so screens can re-sort. */
  score: number;
}

/** Ranks open needs; higher score goes first. See shared/priority.ts. */
export type RankFn = (need: NeedRow, shelter: ShelterRow) => { score: number; reasons: string[] };

/** Default ranking: earliest deadline first, then the largest need. */
const byDeadline: RankFn = (need) => {
  const due = need.urgentBy ? Date.parse(need.urgentBy) : Infinity;
  return { score: (Number.isFinite(due) ? -due / 1e9 : -1e9) + need.openQty / 1e7, reasons: [] };
};

/**
 * Greedy matcher: most urgent open needs first. Each is served from a
 * collection point that can cover it in one trip if possible, choosing the
 * shortest trip (volunteer -> point -> shelter, or point -> shelter if we
 * don't know where the volunteer is); otherwise the point with the most stock.
 * Stock is "spent" as we go so two suggestions never promise the same items.
 * The order of needs comes from `rank` (M3 passes its fair, cold-first score).
 *
 * Greedy is deliberately simple: with tens of points and shelters it gives
 * sensible answers instantly and is easy to explain in a demo. A full
 * vehicle-routing optimiser would be overkill for a volunteer drive.
 */
export function suggestRuns(
  points: PointRow[],
  shelters: ShelterRow[],
  stock: StockRow[],
  needs: NeedRow[],
  from?: LatLng,
  maxSuggestions = 10,
  rank: RankFn = byDeadline,
): RunSuggestion[] {
  const pointById = new Map(points.map((p) => [p.id, p]));
  const shelterById = new Map(shelters.map((s) => [s.id, s]));
  const remaining = new Map(stock.map((s) => [s.id, s.quantity]));

  const open = needs
    .filter((n) => n.openQty > 0 && shelterById.get(n.shelterId)?.approved)
    .map((n) => ({ n, r: rank(n, shelterById.get(n.shelterId)!) }))
    .sort((a, b) => b.r.score - a.r.score);

  const out: RunSuggestion[] = [];
  for (const { n: need, r } of open) {
    const shelter = shelterById.get(need.shelterId)!;
    let best: { point: PointRow; qty: number; km: number; sid: string } | undefined;
    for (const s of stock) {
      if (s.category !== need.category) continue;
      const left = remaining.get(s.id) ?? 0;
      if (left <= 0) continue;
      const point = pointById.get(s.pointId);
      if (!point) continue;
      const km = (from ? haversineKm(from, point) : 0) + haversineKm(point, shelter);
      const qty = Math.min(left, need.openQty);
      // Prefer a point that can cover the whole need (one trip instead of
      // several); among those, the shortest trip. Otherwise the biggest batch.
      const better =
        !best ||
        (qty === need.openQty && best.qty < need.openQty) ||
        (qty === best.qty && km < best.km) ||
        (best.qty < need.openQty && qty > best.qty);
      if (better) best = { point, qty, km, sid: s.id };
    }
    if (!best) continue;
    remaining.set(best.sid, (remaining.get(best.sid) ?? 0) - best.qty);
    out.push({
      needId: need.id,
      shelterId: shelter.id,
      shelterName: shelter.name,
      pointId: best.point.id,
      pointName: best.point.name,
      category: need.category,
      quantity: best.qty,
      tripKm: Math.round(best.km * 10) / 10,
      urgentBy: need.urgentBy,
      reasons: r.reasons,
      score: r.score,
    });
    if (out.length >= maxSuggestions) break;
  }
  return out;
}

/** Nearest other approved shelter that still needs this category (for reroutes). */
export function nearestOpenShelter(
  category: string,
  near: LatLng,
  shelters: ShelterRow[],
  needs: NeedRow[],
  excludeShelterId?: string,
): { shelter: ShelterRow; need: NeedRow; km: number } | undefined {
  const byId = new Map(shelters.map((s) => [s.id, s]));
  let best: { shelter: ShelterRow; need: NeedRow; km: number } | undefined;
  for (const n of needs) {
    if (n.category !== category || n.openQty <= 0 || n.shelterId === excludeShelterId) continue;
    const s = byId.get(n.shelterId);
    if (!s?.approved) continue;
    const km = haversineKm(near, s);
    if (!best || km < best.km) best = { shelter: s, need: n, km };
  }
  return best;
}

/** Nearest collection point with at least 1 unit of this category (for "already claimed"). */
export function nearestStock(
  category: string,
  near: LatLng,
  points: PointRow[],
  stock: StockRow[],
  excludePointId?: string,
): { point: PointRow; quantity: number; km: number } | undefined {
  const byId = new Map(points.map((p) => [p.id, p]));
  let best: { point: PointRow; quantity: number; km: number } | undefined;
  for (const s of stock) {
    if (s.category !== category || s.quantity <= 0 || s.pointId === excludePointId) continue;
    const p = byId.get(s.pointId);
    if (!p) continue;
    const km = haversineKm(near, p);
    if (!best || km < best.km) best = { point: p, quantity: s.quantity, km };
  }
  return best;
}
