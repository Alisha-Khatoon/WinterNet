// Shared admin operations: verifying shelters, loading demo data, and
// letting the demo accounts take over the demo points and shelters.
import { approxCoord, needId as makeNeedId, stockId } from '../../../shared/domain';
import { UserError, actor, isAdmin, meta, mustGet, now, ownerString, requireRole, result, signedIn } from './common';
import type { ChangeResult, Ctx, Deps, HandlerMap } from './common';
import type { Item, Store, TableName, WriteOp } from './store';

/**
 * Coordinator decision on a shelter: verify it, reject it (not a real
 * shelter), or undo either (back to waiting). Only verified shelters can
 * receive runs or hold beds.
 */
export async function approveShelter(store: Store, ctx: Ctx, args: { shelterId: string; approved: boolean; rejected?: boolean | null }) {
  requireRole(ctx, 'ADMIN');
  const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
  if (args.approved && shelter.closed) throw new UserError('This shelter is closed. Its coordinator has to reopen it first.');
  const rejected = !args.approved && args.rejected === true;
  await store.transact([
    { kind: 'update', table: 'Shelter', id: args.shelterId, set: { approved: args.approved, rejected, updatedAt: now() } },
  ]);
  const msg = args.approved ? `${shelter.name} verified` : rejected ? `${shelter.name} rejected` : `${shelter.name} is back to waiting for verification`;
  const activity = args.approved
    ? `${actor(ctx)} verified ${shelter.name}.`
    : rejected
      ? `${actor(ctx)} rejected ${shelter.name}.`
      : `${actor(ctx)} put ${shelter.name} back to waiting for verification.`;
  return result('SHELTER', true, msg, { refId: args.shelterId, activity });
}

/** Demo rows have ids starting with demo- (a split demo report keeps its parent's id in splitFrom). */
export const isDemoId = (id: unknown) => typeof id === 'string' && id.startsWith('demo-');

export const DEMO_POINTS = [
  { id: 'demo-pt-nsit', name: 'NSUT Main Gate (NSS desk)', area: 'Dwarka', lat: 28.6096, lng: 77.0379 },
  { id: 'demo-pt-du', name: 'North Campus Arts Faculty', area: 'North Campus', lat: 28.6889, lng: 77.21 },
  { id: 'demo-pt-lajpat', name: 'Lajpat Nagar Gurudwara', area: 'Lajpat Nagar', lat: 28.5677, lng: 77.2433 },
  { id: 'demo-pt-rohini', name: 'Rohini Sec 7 RWA Hall', area: 'Rohini', lat: 28.7041, lng: 77.1025 },
  { id: 'demo-pt-cp', name: 'Connaught Place Collection Van', area: 'CP', lat: 28.6315, lng: 77.2167 },
];

export const DEMO_SHELTERS = [
  { id: 'demo-sh-kashmere', name: 'Kashmere Gate Night Shelter', area: 'Kashmere Gate', lat: 28.6675, lng: 77.228, address: 'Near ISBT Gate 2, Kashmere Gate (demo)', approved: true, beds: [60, 4] },
  { id: 'demo-sh-nizam', name: 'Nizamuddin Shelter Home', area: 'Nizamuddin', lat: 28.5893, lng: 77.2507, address: 'Behind the railway station, Platform 1 side (demo)', approved: true, beds: [40, 9] },
  { id: 'demo-sh-aiims', name: 'AIIMS Patient Attendant Shelter', area: 'AIIMS', lat: 28.5672, lng: 77.21, address: 'Ansari Nagar subway exit (demo)', approved: true, beds: [80, 1] },
  { id: 'demo-sh-yamuna', name: 'Yamuna Pushta Women’s Shelter', area: 'Yamuna Pushta', lat: 28.652, lng: 77.246, address: 'Pushta Road, near Geeta Colony bridge (demo)', approved: true, beds: [30, 0] },
  { id: 'demo-sh-new', name: 'Sarai Kale Khan Pop-up Tent', area: 'Sarai Kale Khan', lat: 28.589, lng: 77.258, address: 'Opposite the bus terminal (demo)', approved: false, beds: [25, 25] },
] as const;

/** Load a realistic Delhi demo dataset (idempotent: fixed ids, overwritten). */
export async function seedDemo(store: Store, ctx: Ctx): Promise<ChangeResult> {
  requireRole(ctx, 'ADMIN');
  const adminOwner = ownerString(ctx);
  // Keep whoever adopted a demo item (see adoptDemo) as its owner.
  const ownerOf = async (table: TableName, id: string) => ((await store.get(table, id))?.owner as string | undefined) ?? adminOwner;

  const stock: [string, string, number][] = [
    ['demo-pt-nsit', 'BLANKET', 40], ['demo-pt-nsit', 'ADULT_JACKET', 15],
    ['demo-pt-du', 'BLANKET', 25], ['demo-pt-du', 'KIDS_JACKET', 20], ['demo-pt-du', 'SWEATER', 30],
    ['demo-pt-lajpat', 'BLANKET', 60], ['demo-pt-lajpat', 'SOCKS', 50], ['demo-pt-lajpat', 'CAP', 30],
    ['demo-pt-rohini', 'ADULT_JACKET', 25], ['demo-pt-rohini', 'SWEATER', 10],
    ['demo-pt-cp', 'BLANKET', 20], ['demo-pt-cp', 'KIDS_JACKET', 8],
  ];
  const urgent = new Date(Date.now() + 6 * 3600_000).toISOString();
  const tomorrow = new Date(Date.now() + 30 * 3600_000).toISOString();
  const needs: [string, string, number, string | null][] = [
    ['demo-sh-kashmere', 'BLANKET', 50, urgent], ['demo-sh-kashmere', 'ADULT_JACKET', 20, urgent],
    ['demo-sh-nizam', 'BLANKET', 30, tomorrow], ['demo-sh-nizam', 'SOCKS', 25, tomorrow], ['demo-sh-nizam', 'CAP', 15, tomorrow],
    ['demo-sh-aiims', 'BLANKET', 25, urgent], ['demo-sh-aiims', 'SWEATER', 15, null],
    ['demo-sh-yamuna', 'KIDS_JACKET', 18, urgent], ['demo-sh-yamuna', 'BLANKET', 20, tomorrow],
    ['demo-sh-new', 'BLANKET', 15, urgent],
  ];
  const reports = [
    { id: 'demo-rep-flyover', lat: 28.6448, lng: 77.2167, headCount: 6, note: 'Under the flyover near the bus stop, no blankets (demo)' },
    { id: 'demo-rep-station', lat: 28.6427, lng: 77.2196, headCount: 3, note: 'Outside the station parking, one elderly man (demo)' },
  ];

  const ops: WriteOp[] = [];
  for (const p of DEMO_POINTS) {
    ops.push({ kind: 'put', table: 'CollectionPoint', item: { ...p, address: p.area, rejectedCount: 0, owner: await ownerOf('CollectionPoint', p.id), ...meta('CollectionPoint') } });
  }
  for (const s of DEMO_SHELTERS) {
    const owner = await ownerOf('Shelter', s.id);
    ops.push(
      {
        kind: 'put',
        table: 'Shelter',
        item: {
          id: s.id,
          name: s.name,
          area: s.area,
          lat: approxCoord(s.lat),
          lng: approxCoord(s.lng),
          approved: s.approved,
          rejected: false,
          bedsTotal: s.beds[0],
          bedsFree: s.beds[1],
          bedsVersion: 0,
          warmWater: s.id !== 'demo-sh-yamuna',
          toiletOk: true,
          owner,
          ...meta('Shelter'),
        },
      },
      { kind: 'put', table: 'ShelterPrivate', item: { id: s.id, address: s.address, lat: s.lat, lng: s.lng, phone: null, owner, ...meta('ShelterPrivate') } },
    );
  }
  for (const [pointId, category, quantity] of stock) {
    ops.push({ kind: 'put', table: 'Stock', item: { id: stockId(pointId, category), pointId, category, quantity, ...meta('Stock') } });
  }
  for (const [shelterId, category, needed, urgentBy] of needs) {
    ops.push({
      kind: 'put',
      table: 'Need',
      item: { id: makeNeedId(shelterId, category), shelterId, category, needed, pledged: 0, received: 0, openQty: needed, version: 0, urgentBy, ...meta('Need') },
    });
  }
  // Items added to the demo places since then go back to nothing.
  const seeded = new Set([...stock.map(([p, c]) => stockId(p, c)), ...needs.map(([s, c]) => makeNeedId(s, c))]);
  for (const x of await store.scan('Stock')) {
    if (isDemoId(x.pointId) && !seeded.has(x.id) && x.quantity) ops.push({ kind: 'update', table: 'Stock', id: x.id, set: { quantity: 0, updatedAt: now() } });
  }
  for (const x of await store.scan('Need')) {
    if (isDemoId(x.shelterId) && !seeded.has(x.id) && (x.needed || x.openQty)) ops.push({ kind: 'update', table: 'Need', id: x.id, set: { needed: 0, pledged: 0, received: 0, openQty: 0, urgentBy: null, updatedAt: now() } });
  }
  const sixHours = new Date(Date.now() + 6 * 3600_000).toISOString();
  for (const r of reports) {
    ops.push({
      kind: 'put',
      table: 'StreetReport',
      item: {
        ...r,
        approxLat: approxCoord(r.lat),
        approxLng: approxCoord(r.lng),
        status: 'OPEN',
        medical: false,
        reporterId: ctx.userId,
        expiresAt: sixHours,
        ...meta('StreetReport'),
      },
    });
  }
  // Archive old runs between demo places, and close leftover demo reports,
  // so a re-seed gives a clean slate. Real runs and real reports are never
  // touched.
  for (const p of await store.scan('Pickup')) {
    if (p.status !== 'ARCHIVED' && isDemoId(p.pointId) && isDemoId(p.shelterId)) {
      ops.push({ kind: 'update', table: 'Pickup', id: p.id, set: { status: 'ARCHIVED', alert: null, updatedAt: now() } });
    }
  }
  for (const r of await store.scan('StreetReport')) {
    if (!isDemoId(r.id) && isDemoId(r.splitFrom) && r.status !== 'EXPIRED') {
      ops.push({ kind: 'update', table: 'StreetReport', id: r.id, set: { status: 'EXPIRED', updatedAt: now() } });
    }
  }
  // DynamoDB allows at most 100 items per transaction; chunk well below that.
  for (let i = 0; i < ops.length; i += 25) await store.transact(ops.slice(i, i + 25));
  return result(
    'SEED',
    true,
    `Loaded demo data: ${DEMO_POINTS.length} collection points, ${DEMO_SHELTERS.length} shelters, ${stock.length} stock rows, ${needs.length} needs, ${reports.length} street reports.`,
    { activity: `${actor(ctx)} loaded the demo data.` },
  );
}

/**
 * Lets the demo "Collection point" or "Shelter" account manage the demo
 * items (only ids starting with demo-), so "Try a role" works without the
 * admin handing anything over by hand.
 */
export async function adoptDemo(store: Store, ctx: Ctx, args: { kind: string }): Promise<ChangeResult> {
  const owner = ownerString(ctx);
  const t = now();
  const ops: WriteOp[] = [];
  const take = (table: TableName, items: Item[]) => {
    for (const it of items) if (it.id.startsWith('demo-')) ops.push({ kind: 'update', table, id: it.id, set: { owner, updatedAt: t } });
  };
  if (args.kind === 'POINTS') {
    requireRole(ctx, 'COLLECTOR');
    take('CollectionPoint', await store.scan('CollectionPoint'));
  } else if (args.kind === 'SHELTERS') {
    requireRole(ctx, 'SHELTER');
    take('Shelter', await store.scan('Shelter'));
    take('ShelterPrivate', await store.scan('ShelterPrivate'));
  } else {
    throw new UserError('kind must be POINTS or SHELTERS');
  }
  if (!ops.length) return result('ADOPT', false, 'No demo data yet. An admin has to load it first.');
  for (let i = 0; i < ops.length; i += 25) await store.transact(ops.slice(i, i + 25));
  return result('ADOPT', true, isAdmin(ctx) ? 'Demo items now owned by you' : 'You now manage the demo items', {
    activity: `${actor(ctx)} took over the demo ${args.kind === 'POINTS' ? 'collection points' : 'shelters'}.`,
  });
}

export const coreHandlers: HandlerMap = {
  approveShelter: ({ store }: Deps, ctx, a) => approveShelter(store, signedIn(ctx), a),
  seedDemo: ({ store }: Deps, ctx) => seedDemo(store, signedIn(ctx)),
  adoptDemo: ({ store }: Deps, ctx, a) => adoptDemo(store, signedIn(ctx), a),
};
