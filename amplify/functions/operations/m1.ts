// M1 Supply runs: stock, needs, race-safe claims, verified handover,
// mid-route reroute. Every write that changes counts is one transaction.
import { randomInt, randomUUID } from 'node:crypto';
import {
  approxCoord,
  categoryLabel,
  isCategory,
  isOldCategory,
  nearestOpenShelter,
  nearestStock,
  needId as makeNeedId,
  openQtyOf,
  stockId,
} from '../../../shared/domain';
import type { NeedRow, PointRow, ShelterRow, StockRow } from '../../../shared/domain';
import {
  ACTIVE,
  UserError,
  actor,
  ensureRow,
  fourDigitCode,
  isAdmin,
  isOwner,
  items,
  meta,
  mustGet,
  now,
  ownerString,
  people,
  placeName,
  requireInt,
  requireRole,
  result,
  signedIn,
} from './common';
import type { ChangeResult, Ctx, Deps, HandlerMap, Notifier } from './common';
import { TransactionFailed } from './store';
import type { Condition, Item, Store, WriteOp } from './store';

/** After this many wrong codes a run locks and needs an admin. */
export const MAX_CODE_TRIES = 5;

// ---------------------------------------------------------------- stock ---

export async function addStock(
  store: Store,
  ctx: Ctx,
  args: { pointId: string; category: string; quantity: number },
): Promise<ChangeResult> {
  requireRole(ctx, 'COLLECTOR');
  const q = requireInt('quantity', args.quantity, -10000, 10000);
  if (!isCategory(args.category) && !(isOldCategory(args.category) && q < 0)) throw new UserError('That item is not on the list');
  if (q === 0) throw new UserError('quantity cannot be 0');
  const point = await mustGet(store, 'CollectionPoint', args.pointId, 'Collection point');
  if (!isAdmin(ctx) && !isOwner(point, ctx)) {
    throw new UserError('Only the manager of this collection point can change its stock');
  }

  const id = stockId(args.pointId, args.category);
  await ensureRow(store, 'Stock', { id, pointId: args.pointId, category: args.category, quantity: 0, ...meta('Stock') });

  try {
    await store.transact([
      {
        kind: 'update',
        table: 'Stock',
        id,
        add: { quantity: q },
        set: { updatedAt: now() },
        // A correction can never push stock below zero, even if volunteers
        // claimed some of it a moment ago.
        conditions: q < 0 ? [{ attr: 'quantity', op: '>=', value: -q }] : [],
      },
    ]);
  } catch (e) {
    if (e instanceof TransactionFailed) {
      const cur = await store.get('Stock', id);
      return result('STOCK', false, `Can't remove ${-q}: only ${cur?.quantity ?? 0} left (some may have just been claimed).`, { refId: id });
    }
    throw e;
  }
  return result('STOCK', true, `${q > 0 ? 'Added' : 'Removed'} ${Math.abs(q)} ${categoryLabel(args.category)} at ${point.name}`, {
    refId: id,
    activity: `${actor(ctx)} ${q > 0 ? 'added' : 'removed'} ${items(Math.abs(q), args.category)} ${q > 0 ? 'at' : 'from'} ${point.name}.`,
  });
}

// ------------------------------------------------------------- shelters ---

/**
 * Register a shelter, or edit one. Its public row and its private row (exact
 * address) are always written together. A new address or pin has to be
 * verified again, so supplies never go to a place nobody has checked.
 */
export async function saveShelter(
  store: Store,
  ctx: Ctx,
  args: { shelterId?: string | null; name: string; area?: string | null; address: string; phone?: string | null; lat: number; lng: number },
): Promise<ChangeResult> {
  requireRole(ctx, 'SHELTER');
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const name = text(args.name, 80);
  const address = text(args.address, 200);
  if (!name || !address) throw new UserError('Add a name and the exact address');
  const { lat, lng } = args;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new UserError('Click the map to place the shelter');
  const t = now();
  const shown = { name, area: text(args.area, 80), lat: approxCoord(lat), lng: approxCoord(lng) };
  const exact = { address, phone: text(args.phone, 30) || null, lat, lng };

  if (!args.shelterId) {
    const id = randomUUID();
    const owner = ownerString(ctx);
    await store.transact([
      { kind: 'put', table: 'Shelter', ifNotExists: true, item: { id, ...shown, approved: false, closed: false, owner, ...meta('Shelter') } },
      { kind: 'put', table: 'ShelterPrivate', ifNotExists: true, item: { id, ...exact, owner, ...meta('ShelterPrivate') } },
    ]);
    return result('SHELTER', true, `${name} is registered and waiting for verification. You can add what it needs now.`, {
      refId: id,
      activity: `${actor(ctx)} registered ${name}. It is waiting for verification.`,
    });
  }

  const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
  if (!isAdmin(ctx) && !isOwner(shelter, ctx)) throw new UserError('Only this shelter’s coordinator can edit it');
  const before = await store.get('ShelterPrivate', shelter.id);
  const moved = !before || before.address !== address || before.lat !== lat || before.lng !== lng;
  const recheck = moved && !isAdmin(ctx); // coordinators are the ones who verify
  await store.transact([
    { kind: 'update', table: 'Shelter', id: shelter.id, set: { ...shown, ...(recheck ? { approved: false } : {}), updatedAt: t } },
    {
      kind: 'put',
      table: 'ShelterPrivate',
      item: { ...(before ?? { id: shelter.id, owner: shelter.owner, ...meta('ShelterPrivate') }), ...exact, updatedAt: t } as Item,
    },
  ]);
  const again = recheck && shelter.approved;
  return result('SHELTER', true, `${name} is updated.${again ? ' Its new location is waiting for verification.' : ''}`, {
    refId: shelter.id,
    activity: `${actor(ctx)} updated ${name}.${again ? ' Its new location has to be verified again.' : ''}`,
  });
}

/**
 * Close a shelter, or open it again. A closed shelter is also un-verified, so
 * every rule that only sends people and supplies to verified shelters already
 * leaves it out, and reopening goes through verification again.
 */
export async function setShelterOpen(store: Store, notifier: Notifier, ctx: Ctx, args: { shelterId: string; open: boolean }): Promise<ChangeResult> {
  requireRole(ctx, 'SHELTER');
  for (let attempt = 0; attempt < 5; attempt++) {
    const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
    if (!isAdmin(ctx) && !isOwner(shelter, ctx)) throw new UserError('Only this shelter’s coordinator can do that');
    const extra = { refId: shelter.id };
    if (args.open) {
      if (!shelter.closed) return result('SHELTER', false, 'This shelter is already open.', extra);
      await store.transact([{ kind: 'update', table: 'Shelter', id: shelter.id, set: { closed: false, approved: false, updatedAt: now() } }]);
      // A coordinator's rejection still stands: reopening must not get around it.
      const next = shelter.rejected ? 'not approved by the coordinator' : 'waiting for verification';
      return result('SHELTER', true, `${shelter.name} is open again and ${next}.`, {
        ...extra,
        activity: `${actor(ctx)} reopened ${shelter.name}. It is ${next}.`,
      });
    }
    if (shelter.closed) return result('SHELTER', false, 'This shelter is already closed.', extra);

    const held = (await store.scan('StreetReport')).filter((r) => r.status === 'HELD' && r.shelterId === shelter.id);
    if (held.length) {
      const n = held.reduce((sum, r) => sum + ((r.bedsHeld as number) ?? 0), 0);
      return result('SHELTER', false, `Rescuers are bringing ${people(n)} here right now. Close it once they have arrived.`, extra);
    }
    // No beds left means no new holds. If someone held a bed since we looked,
    // bedsVersion has moved on: look again.
    const v = shelter.bedsVersion as number | undefined | null;
    const same: Condition = v == null ? { attr: 'bedsVersion', op: 'notExists' } : { attr: 'bedsVersion', op: '=', value: v };
    try {
      await store.transact([
        { kind: 'update', table: 'Shelter', id: shelter.id, set: { closed: true, approved: false, bedsFree: 0, bedsVersion: (v ?? 0) + 1, updatedAt: now() }, conditions: [same] },
      ]);
    } catch (e) {
      if (e instanceof TransactionFailed) continue;
      throw e;
    }
    // Nothing more is needed here: anyone still on the way is told where to go instead.
    const onTheWay = (await store.scan('Pickup')).filter((p) => p.shelterId === shelter.id && ACTIVE.includes(p.status as string)).length;
    for (const need of await store.scan('Need')) {
      if (need.shelterId !== shelter.id || (need.openQty === 0 && need.pledged === 0)) continue;
      await setNeed(store, notifier, ctx, { shelterId: shelter.id, category: need.category as string, needed: need.received as number, noDeadline: true });
    }
    const told = onTheWay ? ` ${onTheWay} volunteer run(s) on the way were told to take their items elsewhere.` : '';
    return result('SHELTER', true, `${shelter.name} is closed.${told}`, { ...extra, activity: `${actor(ctx)} closed ${shelter.name}.${told}` });
  }
  return result('SHELTER', false, 'Beds are changing right now — please try again.');
}

// ---------------------------------------------------------------- needs ---

/** Set a need to a new total (`needed`), or add to it (`addQty`). */
export async function setNeed(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { shelterId: string; category: string; needed?: number | null; addQty?: number | null; urgentBy?: string | null; noDeadline?: boolean | null },
): Promise<ChangeResult> {
  requireRole(ctx, 'SHELTER');
  const add = args.addQty == null ? null : requireInt('addQty', args.addQty, 1, 10000);
  if (!isCategory(args.category) && !(isOldCategory(args.category) && add === null)) throw new UserError('That item is not on the list');
  if (add !== null && args.needed != null) throw new UserError('Give a new total or an amount to add, not both');
  const total = add === null ? requireInt('needed', args.needed, 0, 10000) : null;
  const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
  if (!isAdmin(ctx) && !isOwner(shelter, ctx)) {
    throw new UserError('Only this shelter’s coordinator can change its needs');
  }

  const id = makeNeedId(args.shelterId, args.category);
  await ensureRow(store, 'Need', {
    id,
    shelterId: args.shelterId,
    category: args.category,
    needed: 0,
    pledged: 0,
    received: 0,
    openQty: 0,
    version: 0,
    ...meta('Need'),
  });

  // Optimistic locking: volunteers may be claiming against this need right
  // now. Every write to a Need bumps `version`, and we only commit if nobody
  // changed it since we read it. On conflict we re-read and retry.
  for (let attempt = 0; attempt < 5; attempt++) {
    const need = (await store.get('Need', id))!;
    // Adding counts from the total as it is now, not as the sender's screen showed it.
    const needed = total ?? requireInt('The new total', (need.needed as number) + add!, 0);
    const open = openQtyOf(needed, need.pledged as number, need.received as number);
    if (shelter.closed && open > 0) throw new UserError('This shelter is closed. Reopen it first.');
    // Leaving the deadline empty keeps the old one; only noDeadline removes it.
    const urgentBy = args.noDeadline ? null : (args.urgentBy ?? (need.urgentBy as string | null | undefined) ?? null);
    try {
      await store.transact([
        {
          kind: 'update',
          table: 'Need',
          id,
          set: { needed, openQty: open, urgentBy, updatedAt: now() },
          add: { version: 1 },
          conditions: [{ attr: 'version', op: '=', value: need.version as number }],
        },
      ]);
    } catch (e) {
      if (e instanceof TransactionFailed) continue;
      throw e;
    }

    let note = '';
    // Only when this save made it worse: they already heard about the rest.
    if (open < 0 && open < (need.openQty as number)) note = await warnOverPledged(store, notifier, shelter, args.category, -open);
    return result(
      'NEED',
      true,
      `${shelter.name} now needs ${needed} ${categoryLabel(args.category)} (${Math.max(open, 0)} still open).${note}`,
      {
        refId: id,
        activity:
          (add === null
            ? `${actor(ctx)} set the need at ${shelter.name} to ${items(needed, args.category)}`
            : `${actor(ctx)} added ${items(add, args.category)} to the need at ${shelter.name}`) + ` (${Math.max(open, 0)} still open).${note}`,
      },
    );
  }
  return result('NEED', false, 'Too many people are updating this need right now — please try again.');
}

/**
 * A shelter lowered its need below what volunteers are already bringing.
 * Flag the newest active runs (least likely to have arrived) and suggest
 * where the extra items could go instead.
 */
async function warnOverPledged(store: Store, notifier: Notifier, shelter: Item, category: string, extra: number) {
  const [pickups, shelters, needs] = await Promise.all([store.scan('Pickup'), store.scan('Shelter'), store.scan('Need')]);
  const active = pickups
    .filter((p) => p.shelterId === shelter.id && p.category === category && ACTIVE.includes(p.status as string))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const alt = nearestOpenShelter(
    category,
    { lat: shelter.lat as number, lng: shelter.lng as number },
    shelters as unknown as ShelterRow[],
    needs as unknown as NeedRow[],
    shelter.id,
  );
  const altText = alt
    ? ` Nearest shelter still needing ${categoryLabel(category)}: ${alt.shelter.name} (${alt.km.toFixed(1)} km, ${alt.need.openQty} open).`
    : '';

  let left = extra;
  let flagged = 0;
  for (const p of active) {
    if (left <= 0) break;
    const surplus = Math.min(left, p.quantity as number);
    left -= surplus;
    flagged++;
    const msg = `${shelter.name} no longer needs ${surplus} of the ${p.quantity} ${categoryLabel(category)} you're carrying.${altText}`;
    await store.transact([
      { kind: 'update', table: 'Pickup', id: p.id, set: { alert: msg, alertNeedId: alt?.need.id ?? null, updatedAt: now() } },
    ]);
    await notifier.notify(p.volunteerId as string, 'WinterNet: change of plan', msg);
  }
  return flagged ? ` ${flagged} volunteer run(s) were alerted to reroute ${extra} item(s).` : '';
}

// -------------------------------------------------------------- claiming ---

export async function claimPickup(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { pointId: string; needId: string; quantity: number },
  rand: (min: number, max: number) => number = randomInt,
): Promise<ChangeResult> {
  requireRole(ctx, 'VOLUNTEER');
  const q = requireInt('quantity', args.quantity, 1);
  const need = await mustGet(store, 'Need', args.needId, 'Shelter need');
  const point = await mustGet(store, 'CollectionPoint', args.pointId, 'Collection point');
  if (point.closed) throw new UserError('This collection point is closed');
  const shelter = await mustGet(store, 'Shelter', need.shelterId as string, 'Shelter');
  if (!shelter.approved) throw new UserError('This shelter has not been verified yet');

  const category = need.category as string;
  const sid = stockId(args.pointId, category);

  // Asking for more than the point ever had is not a race: say so plainly.
  const before = (await store.get('Stock', sid))?.quantity as number | undefined;
  if ((before ?? 0) < q) {
    return result('CLAIM', false, `Not enough here: ${point.name} has only ${before ?? 0} ${categoryLabel(category)}.`, { refId: sid });
  }

  const pickupId = randomUUID();
  // THE core of the app: one all-or-nothing transaction.
  //   op 0: take q items from the point  — only if at least q are left
  //   op 1: pledge q items to the need   — only if at least q are still open
  //   op 2: record the run
  //   op 3: create its pickup and drop codes (handover proof)
  // If two volunteers press Claim at the same moment, DynamoDB serialises
  // the two transactions: one commits, the other's condition fails and
  // nothing at all is written for it.
  const ops: WriteOp[] = [
    {
      kind: 'update',
      table: 'Stock',
      id: sid,
      add: { quantity: -q },
      set: { updatedAt: now() },
      conditions: [{ attr: 'quantity', op: '>=', value: q }],
    },
    {
      kind: 'update',
      table: 'Need',
      id: args.needId,
      add: { openQty: -q, pledged: q, version: 1 },
      set: { updatedAt: now() },
      conditions: [{ attr: 'openQty', op: '>=', value: q }],
    },
    {
      kind: 'put',
      table: 'Pickup',
      ifNotExists: true,
      item: {
        id: pickupId,
        volunteerId: ctx.userId,
        volunteerName: ctx.displayName,
        pointId: args.pointId,
        shelterId: shelter.id,
        needId: args.needId,
        category,
        quantity: q,
        status: 'CLAIMED',
        ...meta('Pickup'),
      },
    },
    {
      kind: 'put',
      table: 'RunCode',
      ifNotExists: true,
      item: { id: pickupId, pickupCode: fourDigitCode(rand), dropCode: fourDigitCode(rand), tries: 0, ...meta('RunCode') },
    },
  ];

  try {
    await store.transact(ops);
  } catch (e) {
    if (!(e instanceof TransactionFailed)) throw e;
    return explainFailedClaim(store, e, { point, shelter, needId: args.needId, sid, category });
  }

  const priv = await store.get('ShelterPrivate', shelter.id);
  const address = (priv?.address as string | undefined) ?? null;
  await notifier.notify(
    ctx.userId,
    'WinterNet: run confirmed',
    `Pick up ${q} ${categoryLabel(category)} at ${point.name}, deliver to ${shelter.name}${address ? ` — ${address}` : ''}. ` +
      'Ask the collection point for the pickup code and the shelter for the drop code.',
  );
  // No address in the result: results are broadcast to every open screen.
  // The volunteer's run card loads it privately through runDetails.
  return result('CLAIM', true, `Claimed ${q} ${categoryLabel(category)}: ${point.name} → ${shelter.name}`, {
    refId: pickupId,
    activity: `${actor(ctx)} claimed ${items(q, category)}: ${point.name} → ${shelter.name}.`,
  });
}

/**
 * One trip: several items from one collection point to one shelter, claimed
 * together. All or nothing, like a single claim. The runs share a tripId and
 * one pickup code and one drop code, so the volunteer gives one code at each
 * end, and staff find the trip by the volunteer's name and where it goes.
 */
export async function claimTrip(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { pointId: string; needIds: string[]; quantities: number[] },
  rand: (min: number, max: number) => number = randomInt,
): Promise<ChangeResult> {
  requireRole(ctx, 'VOLUNTEER');
  const ids = args.needIds ?? [];
  if (ids.length === 0 || ids.length !== (args.quantities ?? []).length) throw new UserError('Pick at least one item');
  if (ids.length > 20) throw new UserError('Too many items for one trip');
  if (new Set(ids).size !== ids.length) throw new UserError('An item is in the trip twice');
  const point = await mustGet(store, 'CollectionPoint', args.pointId, 'Collection point');
  if (point.closed) throw new UserError('This collection point is closed');
  const needs = await Promise.all(ids.map((id) => mustGet(store, 'Need', id, 'Shelter need')));
  const shelterId = needs[0].shelterId as string;
  if (needs.some((n) => n.shelterId !== shelterId)) throw new UserError('One trip goes to one shelter');
  const shelter = await mustGet(store, 'Shelter', shelterId, 'Shelter');
  if (!shelter.approved) throw new UserError('This shelter has not been verified yet');

  const lines = needs.map((need, i) => {
    const category = need.category as string;
    return { need, category, q: requireInt('quantity', args.quantities[i], 1), sid: stockId(args.pointId, category), pickupId: randomUUID() };
  });
  if (new Set(lines.map((l) => l.category)).size !== lines.length) throw new UserError('An item is in the trip twice');
  for (const l of lines) {
    const before = ((await store.get('Stock', l.sid))?.quantity as number | undefined) ?? 0;
    if (before < l.q) return result('CLAIM', false, `Not enough here: ${point.name} has only ${before} ${categoryLabel(l.category)}.`, { refId: l.sid });
  }

  const tripId = randomUUID();
  const pickupCode = fourDigitCode(rand);
  const dropCode = fourDigitCode(rand);
  const t = now();
  // Four ops per item, as in claimPickup: stock, need, run, codes.
  const ops: WriteOp[] = lines.flatMap((l): WriteOp[] => [
    { kind: 'update', table: 'Stock', id: l.sid, add: { quantity: -l.q }, set: { updatedAt: t }, conditions: [{ attr: 'quantity', op: '>=', value: l.q }] },
    { kind: 'update', table: 'Need', id: l.need.id, add: { openQty: -l.q, pledged: l.q, version: 1 }, set: { updatedAt: t }, conditions: [{ attr: 'openQty', op: '>=', value: l.q }] },
    {
      kind: 'put',
      table: 'Pickup',
      ifNotExists: true,
      item: {
        id: l.pickupId,
        tripId,
        volunteerId: ctx.userId,
        volunteerName: ctx.displayName,
        pointId: args.pointId,
        shelterId,
        needId: l.need.id,
        category: l.category,
        quantity: l.q,
        status: 'CLAIMED',
        ...meta('Pickup'),
      },
    },
    { kind: 'put', table: 'RunCode', ifNotExists: true, item: { id: l.pickupId, pickupCode, dropCode, tries: 0, ...meta('RunCode') } },
  ]);

  try {
    await store.transact(ops);
  } catch (e) {
    if (!(e instanceof TransactionFailed)) throw e;
    const first = Math.min(...e.failedOps);
    const l = lines[Math.floor(first / 4)];
    return explainFailedClaim(store, new TransactionFailed([first % 4]), { point, shelter, needId: l.need.id, sid: l.sid, category: l.category });
  }

  const list = lines.map((l) => items(l.q, l.category)).join(', ');
  const priv = await store.get('ShelterPrivate', shelter.id);
  const address = (priv?.address as string | undefined) ?? null;
  await notifier.notify(
    ctx.userId,
    'WinterNet: trip confirmed',
    `Pick up ${list} at ${point.name}, deliver to ${shelter.name}${address ? ` — ${address}` : ''}. ` +
      'Give your name at each end and ask for the code: one pickup code, one drop code for the whole trip.',
  );
  return result('CLAIM', true, `Claimed ${list}: ${point.name} → ${shelter.name}`, {
    refId: tripId,
    activity: `${actor(ctx)} claimed ${list}: ${point.name} → ${shelter.name}.`,
  });
}

async function explainFailedClaim(
  store: Store,
  e: TransactionFailed,
  c: { point: Item; shelter: Item; needId: string; sid: string; category: string },
): Promise<ChangeResult> {
  const label = categoryLabel(c.category);
  if (e.failedOps.includes(0)) {
    const [stockRow, points, stock] = await Promise.all([store.get('Stock', c.sid), store.scan('CollectionPoint'), store.scan('Stock')]);
    const left = (stockRow?.quantity as number | undefined) ?? 0;
    const alt = nearestStock(
      c.category,
      { lat: c.shelter.lat as number, lng: c.shelter.lng as number },
      points as unknown as PointRow[],
      stock as unknown as StockRow[],
      c.point.id,
    );
    return result(
      'CLAIM',
      false,
      `Someone just claimed these — only ${left} ${label} left at ${c.point.name}.` +
        (alt ? ` ${alt.point.name} has ${alt.quantity} (${alt.km.toFixed(1)} km from the shelter).` : ''),
      { refId: c.sid },
    );
  }
  const [needRow, shelters, needs] = await Promise.all([store.get('Need', c.needId), store.scan('Shelter'), store.scan('Need')]);
  const open = Math.max(0, (needRow?.openQty as number | undefined) ?? 0);
  const alt = nearestOpenShelter(
    c.category,
    { lat: c.shelter.lat as number, lng: c.shelter.lng as number },
    shelters as unknown as ShelterRow[],
    needs as unknown as NeedRow[],
    c.shelter.id,
  );
  return result(
    'CLAIM',
    false,
    `${c.shelter.name} only needs ${open} more ${label} now — other volunteers covered the rest.` +
      (alt ? ` ${alt.shelter.name} still needs ${alt.need.openQty} (${alt.km.toFixed(1)} km away).` : ''),
    { refId: c.needId },
  );
}

// ------------------------------------------------------ handover codes ---

/**
 * Check a 4-digit handover code. A wrong code counts against the run; after
 * MAX_CODE_TRIES wrong codes the run is locked so codes can't be guessed.
 */
async function checkCode(store: Store, p: Item, which: 'pickupCode' | 'dropCode', code: unknown): Promise<string | null> {
  const rc = await store.get('RunCode', p.id);
  if (!rc) return null; // runs created before codes existed
  // Each code has its own count of wrong tries.
  const field = which === 'pickupCode' ? 'pickupTries' : 'dropTries';
  const tries = (rc[field] as number | undefined) ?? 0;
  if (p.status === 'LOCKED' || tries >= MAX_CODE_TRIES) return 'This run is locked after too many wrong codes. A coordinator has to check it.';
  if (typeof code === 'string' && code.trim() === rc[which]) return null;

  const t = now();
  const ops: WriteOp[] = [{ kind: 'update', table: 'RunCode', id: p.id, add: { [field]: 1, tries: 1 }, set: { updatedAt: t } }];
  const lockNow = tries + 1 >= MAX_CODE_TRIES;
  if (lockNow) {
    ops.push({
      kind: 'update',
      table: 'Pickup',
      id: p.id,
      set: { status: 'LOCKED', lockedFrom: p.status, alert: 'Locked after too many wrong handover codes. A coordinator will check it.', updatedAt: t },
    });
  }
  await store.transact(ops);
  return lockNow
    ? 'Wrong code. The run is now locked after too many wrong codes.'
    : `Wrong code. ${MAX_CODE_TRIES - tries - 1} tries left.`;
}

/**
 * Bookkeeping for a confirmed delivery. Only accepted items count as
 * received. Good items the shelter didn't take go back to the collection
 * point's stock; rejected items (torn, wet, too thin) do NOT, so they are
 * never offered to the next shelter. Rejects count against the point.
 * The shelter's need re-opens for everything it didn't accept.
 */
function deliveryOps(p: Item, accepted: number, rejected: number, fromStatus: string): WriteOp[] {
  const q = p.quantity as number;
  const notAccepted = q - accepted;
  const back = q - accepted - rejected;
  const t = now();
  const ops: WriteOp[] = [
    {
      kind: 'update',
      table: 'Pickup',
      id: p.id,
      set: { status: 'DELIVERED', deliveredQty: accepted, rejectedQty: rejected, alert: null, deliveredAt: t, updatedAt: t },
      conditions: [{ attr: 'status', op: '=', value: fromStatus }],
    },
    {
      kind: 'update',
      table: 'Need',
      id: p.needId as string,
      add: { pledged: -q, received: accepted, openQty: notAccepted, version: 1 },
      set: { updatedAt: t },
    },
  ];
  if (back > 0) {
    ops.push({ kind: 'update', table: 'Stock', id: stockId(p.pointId as string, p.category as string), add: { quantity: back }, set: { updatedAt: t } });
  }
  if (rejected > 0) {
    ops.push({ kind: 'update', table: 'CollectionPoint', id: p.pointId as string, add: { rejectedCount: rejected }, set: { updatedAt: t } });
  }
  if (accepted > 0) {
    ops.push({ kind: 'update', table: 'Shelter', id: p.shelterId as string, set: { lastDeliveredAt: t, updatedAt: t } });
  }
  return ops;
}

function quantities(p: Item, acceptedQty: unknown, rejectedQty: unknown) {
  const q = p.quantity as number;
  const accepted = requireInt('acceptedQty', acceptedQty ?? q, 0, q);
  const rejected = requireInt('rejectedQty', rejectedQty ?? 0, 0, q);
  if (accepted + rejected > q) throw new UserError(`Accepted plus rejected can't be more than ${q}`);
  return { accepted, rejected };
}

// ------------------------------------------------------- run lifecycle ---

export async function advancePickup(
  store: Store,
  ctx: Ctx,
  args: { pickupId: string; action: string; code?: string | null; acceptedQty?: number | null; rejectedQty?: number | null },
  rand: (min: number, max: number) => number = randomInt,
): Promise<ChangeResult> {
  const p = await mustGet(store, 'Pickup', args.pickupId, 'Run');
  if (!isAdmin(ctx) && p.volunteerId !== ctx.userId) throw new UserError('This is not your run');
  const q = p.quantity as number;
  const t = now();
  const [pointName, shelterName] = await Promise.all([
    placeName(store, 'CollectionPoint', p.pointId),
    placeName(store, 'Shelter', p.shelterId),
  ]);
  const load = items(q, p.category);

  try {
    if (args.action === 'PICKED_UP') {
      if (p.status !== 'CLAIMED') return result('PICKUP', false, `This run is ${p.status}, not waiting for pickup.`, { refId: p.id });
      const bad = await checkCode(store, p, 'pickupCode', args.code);
      if (bad) return result('PICKUP', false, bad, { refId: p.id });
      await store.transact([
        {
          kind: 'update',
          table: 'Pickup',
          id: p.id,
          set: { status: 'PICKED_UP', pickedUpAt: t, updatedAt: t },
          conditions: [{ attr: 'status', op: '=', value: 'CLAIMED' }],
        },
      ]);
      return result('PICKUP', true, 'Pickup confirmed with the collection point’s code', {
        refId: p.id,
        activity: `${actor(ctx)} picked up ${load} from ${pointName}.`,
      });
    }

    if (args.action === 'CANCEL') {
      // Give the items back to the point and re-open the shelter's need.
      await store.transact([
        {
          kind: 'update',
          table: 'Pickup',
          id: p.id,
          set: { status: 'CANCELLED', updatedAt: t },
          conditions: [{ attr: 'status', op: '=', value: 'CLAIMED' }],
        },
        { kind: 'update', table: 'Stock', id: stockId(p.pointId as string, p.category as string), add: { quantity: q }, set: { updatedAt: t } },
        { kind: 'update', table: 'Need', id: p.needId as string, add: { pledged: -q, openQty: q, version: 1 }, set: { updatedAt: t } },
      ]);
      return result('PICKUP', true, 'Run given back. The items are available again.', {
        refId: p.id,
        activity: `${actor(ctx)} gave back a run of ${load}: ${pointName} → ${shelterName}.`,
      });
    }

    if (args.action === 'DELIVERED') {
      if (p.status !== 'PICKED_UP') return result('PICKUP', false, 'Mark the pickup first.', { refId: p.id });
      const { accepted, rejected } = quantities(p, args.acceptedQty, args.rejectedQty);
      const bad = await checkCode(store, p, 'dropCode', args.code);
      if (bad) return result('PICKUP', false, bad, { refId: p.id });
      await store.transact(deliveryOps(p, accepted, rejected, 'PICKED_UP'));
      const outcome =
        `${accepted} accepted` +
        (rejected ? `, ${rejected} rejected for quality` : '') +
        (q - accepted - rejected ? `, ${q - accepted - rejected} back to the collection point` : '');
      return result('PICKUP', true, `Delivered and confirmed by the shelter: ${outcome}`, {
        refId: p.id,
        activity: `${actor(ctx)} delivered ${load} to ${shelterName}: ${outcome}.`,
      });
    }

    if (args.action === 'UNLOCK' || args.action === 'RETURN') {
      return await resolveLocked(store, ctx, p, args.action, rand);
    }

    if (args.action === 'DELIVERED_UNCONFIRMED') {
      // Nobody with the app at the shelter gate: counts only once the
      // shelter confirms it later.
      await store.transact([
        {
          kind: 'update',
          table: 'Pickup',
          id: p.id,
          set: { status: 'DELIVERED_UNCONFIRMED', updatedAt: t },
          conditions: [{ attr: 'status', op: '=', value: 'PICKED_UP' }],
        },
      ]);
      return result('PICKUP', true, 'Marked as dropped off. It counts once the shelter confirms it.', {
        refId: p.id,
        activity: `${actor(ctx)} dropped off ${load} at ${shelterName}. The shelter still has to confirm it.`,
      });
    }
  } catch (e) {
    if (e instanceof TransactionFailed) {
      return result('PICKUP', false, `Can't do that — the run is no longer in the right state (it is ${p.status}).`, { refId: p.id });
    }
    throw e;
  }
  throw new UserError('Unknown action');
}

/**
 * A coordinator deals with a locked run (too many wrong codes):
 *   UNLOCK: new pickup and drop codes, fresh tries, back to where it was.
 *   RETURN: cancel it; the items go back to the point and the need re-opens.
 */
async function resolveLocked(
  store: Store,
  ctx: Ctx,
  p: Item,
  action: 'UNLOCK' | 'RETURN',
  rand: (min: number, max: number) => number,
): Promise<ChangeResult> {
  if (!isAdmin(ctx)) throw new UserError('Only a coordinator can unlock or return a locked run');
  if (p.status !== 'LOCKED') return result('PICKUP', false, 'This run is not locked.', { refId: p.id });
  const q = p.quantity as number;
  const t = now();
  const locked = { attr: 'status', op: '=' as const, value: 'LOCKED' };
  if (action === 'UNLOCK') {
    const back = (p.lockedFrom as string) ?? (p.pickedUpAt ? 'PICKED_UP' : 'CLAIMED');
    await store.transact([
      { kind: 'update', table: 'Pickup', id: p.id, set: { status: back, alert: null, updatedAt: t }, conditions: [locked] },
      {
        kind: 'put',
        table: 'RunCode',
        item: { id: p.id, pickupCode: fourDigitCode(rand), dropCode: fourDigitCode(rand), tries: 0, pickupTries: 0, dropTries: 0, ...meta('RunCode') },
      },
    ]);
    return result('PICKUP', true, 'Run unlocked with new pickup and drop codes.', { refId: p.id, activity: `${actor(ctx)} unlocked a run of ${items(q, p.category)} with new codes.` });
  }
  await store.transact([
    { kind: 'update', table: 'Pickup', id: p.id, set: { status: 'CANCELLED', alert: null, updatedAt: t }, conditions: [locked] },
    { kind: 'update', table: 'Stock', id: stockId(p.pointId as string, p.category as string), add: { quantity: q }, set: { updatedAt: t } },
    { kind: 'update', table: 'Need', id: p.needId as string, add: { pledged: -q, openQty: q, version: 1 }, set: { updatedAt: t } },
  ]);
  return result('PICKUP', true, `Locked run cancelled: ${q} ${categoryLabel(p.category as string)} back in stock.`, {
    refId: p.id,
    activity: `${actor(ctx)} cancelled a locked run; ${items(q, p.category)} went back in stock.`,
  });
}

/** The shelter confirms a drop-off that happened without a code. */
export async function confirmReceipt(
  store: Store,
  ctx: Ctx,
  args: { pickupId: string; acceptedQty?: number | null; rejectedQty?: number | null },
): Promise<ChangeResult> {
  requireRole(ctx, 'SHELTER');
  const p = await mustGet(store, 'Pickup', args.pickupId, 'Run');
  const shelter = await mustGet(store, 'Shelter', p.shelterId as string, 'Shelter');
  if (!isAdmin(ctx) && !isOwner(shelter, ctx)) throw new UserError('Only the receiving shelter can confirm this');
  const { accepted, rejected } = quantities(p, args.acceptedQty, args.rejectedQty);
  try {
    await store.transact(deliveryOps(p, accepted, rejected, 'DELIVERED_UNCONFIRMED'));
  } catch (e) {
    if (e instanceof TransactionFailed) return result('PICKUP', false, 'This drop-off is not waiting for confirmation.', { refId: p.id });
    throw e;
  }
  const outcome = `${accepted} accepted${rejected ? `, ${rejected} rejected` : ''}`;
  return result('PICKUP', true, `Receipt confirmed: ${outcome}`, {
    refId: p.id,
    activity: `${actor(ctx)} confirmed a delivery of ${items(p.quantity as number, p.category)} at ${shelter.name}: ${outcome}.`,
  });
}

/**
 * Move some (or all) of a run to another shelter. Used when a shelter's need
 * dropped while the volunteer was on the way.
 */
export async function reroutePickup(
  store: Store,
  ctx: Ctx,
  args: { pickupId: string; newNeedId: string; quantity?: number | null },
  rand: (min: number, max: number) => number = randomInt,
): Promise<ChangeResult> {
  const p = await mustGet(store, 'Pickup', args.pickupId, 'Run');
  if (!isAdmin(ctx) && p.volunteerId !== ctx.userId) throw new UserError('This is not your run');
  if (!ACTIVE.includes(p.status as string)) throw new UserError('Only active runs can be rerouted (this one is ' + String(p.status).toLowerCase() + ')');
  const q = p.quantity as number;
  const k = requireInt('quantity', args.quantity ?? q, 1, q);
  if (args.newNeedId === p.needId) throw new UserError('That is the same shelter');

  const newNeed = await mustGet(store, 'Need', args.newNeedId, 'Shelter need');
  if (newNeed.category !== p.category) throw new UserError('That shelter need is for a different item');
  const newShelter = await mustGet(store, 'Shelter', newNeed.shelterId as string, 'Shelter');
  if (!newShelter.approved) throw new UserError('That shelter has not been verified yet');
  const t = now();

  const ops: WriteOp[] = [
    // Release k from the old shelter (its openQty may be negative — that's
    // exactly the over-pledge we are fixing).
    { kind: 'update', table: 'Need', id: p.needId as string, add: { pledged: -k, openQty: k, version: 1 }, set: { updatedAt: t } },
    // Pledge k to the new shelter, only if it still needs that many.
    {
      kind: 'update',
      table: 'Need',
      id: args.newNeedId,
      add: { pledged: k, openQty: -k, version: 1 },
      set: { updatedAt: t },
      conditions: [{ attr: 'openQty', op: '>=', value: k }],
    },
  ];
  let newPickupId = p.id;
  if (k === q) {
    const rc0 = await store.get('RunCode', p.id);
    ops.push(
      {
        kind: 'update',
        table: 'Pickup',
        id: p.id,
        set: { needId: args.newNeedId, shelterId: newShelter.id, alert: null, alertNeedId: null, updatedAt: t },
        conditions: [{ attr: 'status', op: '=', value: p.status as string }, { attr: 'quantity', op: '=', value: q }],
      },
    );
    // The new shelter gets its own drop code.
    if (rc0) ops.push({ kind: 'update', table: 'RunCode', id: p.id, set: { dropCode: fourDigitCode(rand), updatedAt: t } });
  } else {
    // Split: the original run keeps q-k, a new run carries k elsewhere.
    newPickupId = randomUUID();
    const rc = await store.get('RunCode', p.id);
    ops.push(
      {
        kind: 'update',
        table: 'Pickup',
        id: p.id,
        add: { quantity: -k },
        set: { alert: null, alertNeedId: null, updatedAt: t },
        conditions: [{ attr: 'status', op: '=', value: p.status as string }, { attr: 'quantity', op: '=', value: q }],
      },
      {
        kind: 'put',
        table: 'Pickup',
        ifNotExists: true,
        item: {
          ...p,
          id: newPickupId,
          needId: args.newNeedId,
          shelterId: newShelter.id,
          quantity: k,
          alert: null,
          alertNeedId: null,
          splitFrom: p.id,
          ...meta('Pickup'),
        },
      },
      {
        kind: 'put',
        table: 'RunCode',
        ifNotExists: true,
        item: {
          id: newPickupId,
          pickupCode: (rc?.pickupCode as string) ?? fourDigitCode(rand),
          dropCode: fourDigitCode(rand),
          tries: 0,
          ...meta('RunCode'),
        },
      },
    );
  }

  try {
    await store.transact(ops);
  } catch (e) {
    if (e instanceof TransactionFailed) {
      return result('REROUTE', false, `${newShelter.name} no longer needs ${k} — pick another shelter.`, { refId: args.newNeedId });
    }
    throw e;
  }
  return result('REROUTE', true, `${k} ${categoryLabel(p.category as string)} rerouted to ${newShelter.name}`, {
    refId: newPickupId,
    activity: `${actor(ctx)} rerouted ${items(k, p.category)} to ${newShelter.name}.`,
  });
}

// ------------------------------------------------------------- queries ---

export interface HandoverCode {
  pickupId: string;
  tripId: string | null;
  otherName: string | null;
  kind: 'PICKUP' | 'DROP';
  code: string;
  placeName: string;
  volunteerName: string;
  category: string;
  quantity: number;
  status: string;
}

/**
 * The codes this person hands out: pickup codes for runs leaving their
 * collection points, drop codes for runs coming to their shelters.
 */
export async function myHandoverCodes(store: Store, ctx: Ctx): Promise<HandoverCode[]> {
  const [pickups, points, shelters] = await Promise.all([store.scan('Pickup'), store.scan('CollectionPoint'), store.scan('Shelter')]);
  const myPoints = new Map(points.filter((x) => isAdmin(ctx) || isOwner(x, ctx)).map((x) => [x.id, x]));
  const myShelters = new Map(shelters.filter((x) => isAdmin(ctx) || isOwner(x, ctx)).map((x) => [x.id, x]));
  const out: HandoverCode[] = [];
  for (const p of pickups) {
    const status = p.status as string;
    if (!ACTIVE.includes(status)) continue;
    const point = myPoints.get(p.pointId as string);
    const shelter = myShelters.get(p.shelterId as string);
    if (!point && !shelter) continue;
    const rc = await store.get('RunCode', p.id);
    if (!rc) continue;
    const base = {
      pickupId: p.id,
      tripId: (p.tripId as string | undefined) ?? null,
      volunteerName: (p.volunteerName as string) ?? 'Volunteer',
      category: p.category as string,
      quantity: p.quantity as number,
      status,
    };
    const pointName = ((point ?? points.find((x) => x.id === p.pointId))?.name as string | undefined) ?? null;
    const shelterName = ((shelter ?? shelters.find((x) => x.id === p.shelterId))?.name as string | undefined) ?? null;
    if (point && status === 'CLAIMED') out.push({ ...base, kind: 'PICKUP', code: rc.pickupCode as string, placeName: point.name as string, otherName: shelterName });
    if (shelter) out.push({ ...base, kind: 'DROP', code: rc.dropCode as string, placeName: shelter.name as string, otherName: pointName });
  }
  return out;
}

/** Exact addresses for one run, only for the volunteer doing it (or an admin). */
export async function runDetails(store: Store, ctx: Ctx, args: { pickupId: string }) {
  const p = await mustGet(store, 'Pickup', args.pickupId, 'Run');
  if (!isAdmin(ctx) && p.volunteerId !== ctx.userId) throw new UserError('This is not your run');
  const [point, shelter, priv] = await Promise.all([
    store.get('CollectionPoint', p.pointId as string),
    store.get('Shelter', p.shelterId as string),
    store.get('ShelterPrivate', p.shelterId as string),
  ]);
  return {
    pickupId: p.id,
    pointName: (point?.name as string) ?? '',
    pointAddress: (point?.address as string) ?? null,
    pointLat: (point?.lat as number) ?? null,
    pointLng: (point?.lng as number) ?? null,
    shelterName: (shelter?.name as string) ?? '',
    shelterAddress: (priv?.address as string) ?? null,
    shelterLat: (priv?.lat as number) ?? (shelter?.lat as number) ?? null,
    shelterLng: (priv?.lng as number) ?? (shelter?.lng as number) ?? null,
    shelterPhone: (priv?.phone as string) ?? null,
  };
}

// --------------------------------------------------------- registry ---

export const m1Handlers: HandlerMap = {
  addStock: ({ store }: Deps, ctx, a) => addStock(store, signedIn(ctx), a),
  saveShelter: ({ store }: Deps, ctx, a) => saveShelter(store, signedIn(ctx), a),
  setShelterOpen: ({ store, notifier }: Deps, ctx, a) => setShelterOpen(store, notifier, signedIn(ctx), a),
  setNeed: ({ store, notifier }: Deps, ctx, a) => setNeed(store, notifier, signedIn(ctx), a),
  claimPickup: ({ store, notifier }: Deps, ctx, a) => claimPickup(store, notifier, signedIn(ctx), a),
  claimTrip: ({ store, notifier }: Deps, ctx, a) => claimTrip(store, notifier, signedIn(ctx), a),
  advancePickup: ({ store }: Deps, ctx, a) => advancePickup(store, signedIn(ctx), a),
  confirmReceipt: ({ store }: Deps, ctx, a) => confirmReceipt(store, signedIn(ctx), a),
  reroutePickup: ({ store }: Deps, ctx, a) => reroutePickup(store, signedIn(ctx), a),
  myHandoverCodes: ({ store }: Deps, ctx) => myHandoverCodes(store, signedIn(ctx)),
  runDetails: ({ store }: Deps, ctx, a) => runDetails(store, signedIn(ctx), a),
};
