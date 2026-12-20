// M2 Bed Finder and night rescue: live free beds, "someone sleeping out"
// reports, race-safe bed holds, hold expiry and hypothermia triage.
// A bed hold uses the same all-or-nothing transaction idea as a claim.
import { randomUUID } from 'node:crypto';
import { approxCoord, haversineKm } from '../../../shared/domain';
import { EMERGENCY_LINE, HOLD_MINUTES, REPORT_HOURS, TRIAGE_SIGNS, isTriageSign } from '../../../shared/rescue';
import { UserError, actor, beds, isAdmin, isOwner, meta, mustGet, now, people, placeName, requireInt, requireRole, result, signedIn } from './common';
import type { ChangeResult, Ctx, Deps, HandlerMap, Notifier } from './common';
import { TransactionFailed } from './store';
import type { Condition, Item, Store, WriteOp } from './store';

const ownerSub = (item: Item) => (typeof item.owner === 'string' ? item.owner.split('::')[0] : null);

function nearestWithBeds(shelters: Item[], at: { lat: number; lng: number }, need: number, excludeId?: string) {
  return shelters
    .filter((s) => s.approved && s.id !== excludeId && ((s.bedsFree as number) ?? 0) >= need)
    .map((s) => ({ s, km: haversineKm(at, { lat: s.lat as number, lng: s.lng as number }) }))
    .sort((a, b) => a.km - b.km);
}

// ------------------------------------------------------------- beds ---

export async function setBeds(
  store: Store,
  ctx: Ctx,
  args: { shelterId: string; bedsFree: number; bedsTotal?: number | null; warmWater?: boolean | null; toiletOk?: boolean | null },
): Promise<ChangeResult> {
  requireRole(ctx, 'SHELTER');
  const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
  if (!isAdmin(ctx) && !isOwner(shelter, ctx)) throw new UserError('Only this shelter’s coordinator can change its beds');
  const total = requireInt('bedsTotal', args.bedsTotal ?? (shelter.bedsTotal as number | undefined) ?? args.bedsFree, 0, 5000);
  const free = requireInt('bedsFree', args.bedsFree, 0, total);

  // Optimistic lock: a rescuer may be holding a bed at this very moment.
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = (await store.get('Shelter', args.shelterId))!;
    const v = cur.bedsVersion as number | undefined;
    const cond: Condition = v === undefined ? { attr: 'bedsVersion', op: 'notExists' } : { attr: 'bedsVersion', op: '=', value: v };
    try {
      await store.transact([
        {
          kind: 'update',
          table: 'Shelter',
          id: args.shelterId,
          set: {
            bedsTotal: total,
            bedsFree: free,
            bedsVersion: (v ?? 0) + 1,
            warmWater: args.warmWater ?? cur.warmWater ?? null,
            toiletOk: args.toiletOk ?? cur.toiletOk ?? null,
            updatedAt: now(),
          },
          conditions: [cond],
        },
      ]);
      return result('BEDS', true, `${shelter.name}: ${free} of ${total} beds free`, {
        refId: shelter.id,
        activity: `${actor(ctx)} updated ${shelter.name}: ${free} of ${total} beds free.`,
      });
    } catch (e) {
      if (!(e instanceof TransactionFailed)) throw e;
    }
  }
  return result('BEDS', false, 'Beds changed while you were saving — please try again.');
}

// ---------------------------------------------------------- reports ---

export async function reportStreet(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { lat: number; lng: number; headCount: number; note?: string | null },
): Promise<ChangeResult> {
  if (typeof args.lat !== 'number' || typeof args.lng !== 'number') throw new UserError('Pick the location on the map');
  const headCount = requireInt('headCount', args.headCount, 1, 50);
  const note = (args.note ?? '').slice(0, 200);
  const id = randomUUID();
  await store.transact([
    {
      kind: 'put',
      table: 'StreetReport',
      ifNotExists: true,
      item: {
        id,
        lat: args.lat,
        lng: args.lng,
        approxLat: approxCoord(args.lat),
        approxLng: approxCoord(args.lng),
        headCount,
        note,
        status: 'OPEN',
        medical: false,
        reporterId: ctx.userId,
        expiresAt: new Date(Date.now() + REPORT_HOURS * 3600_000).toISOString(),
        ...meta('StreetReport'),
      },
    },
  ]);

  const options = nearestWithBeds(await store.scan('Shelter'), args, headCount).slice(0, 3);
  const msg = `${headCount} ${headCount === 1 ? 'person is' : 'people are'} sleeping out${note ? ` (${note})` : ''}. Open Blanket Run → Rescue to help.`;
  await notifier.broadcast('ROLE_VOLUNTEER', 'Blanket Run: someone needs a bed tonight', msg);
  for (const o of options) {
    const sub = ownerSub(o.s);
    if (sub) await notifier.notify(sub, 'Blanket Run: people may be coming', `${headCount} people reported ${o.km.toFixed(1)} km from ${o.s.name}.`);
  }
  return result(
    'REPORT',
    true,
    options.length
      ? `Thank you. Rescuers are alerted; nearest shelter with space: ${options[0].s.name} (${options[0].km.toFixed(1)} km). If anyone is in danger, call 112.`
      : 'Thank you. Rescuers are alerted, but no nearby shelter shows free beds right now. If anyone is in danger, call 112.',
    { refId: id, activity: `${actor(ctx)} reported ${people(headCount)} sleeping out.` },
  );
}

// --------------------------------------------------------- bed hold ---

export async function holdBed(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { reportId: string; shelterId: string; count?: number | null },
): Promise<ChangeResult> {
  requireRole(ctx, 'VOLUNTEER');
  const rep = await mustGet(store, 'StreetReport', args.reportId, 'Report');
  const shelter = await mustGet(store, 'Shelter', args.shelterId, 'Shelter');
  if (!shelter.approved) throw new UserError('This shelter has not been verified yet');
  const count = requireInt('count', args.count ?? (rep.headCount as number), 1, 50);
  const t = now();
  const until = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString();

  // One transaction, like a claim:
  //   op 0: take `count` free beds — only if that many are still free
  //   op 1: mark the report as held — only if nobody else took it
  try {
    await store.transact([
      {
        kind: 'update',
        table: 'Shelter',
        id: shelter.id,
        add: { bedsFree: -count, bedsVersion: 1 },
        set: { updatedAt: t },
        conditions: [{ attr: 'bedsFree', op: '>=', value: count }],
      },
      {
        kind: 'update',
        table: 'StreetReport',
        id: rep.id,
        set: { status: 'HELD', shelterId: shelter.id, bedsHeld: count, rescuerId: ctx.userId, rescuerName: ctx.displayName, holdExpiresAt: until, updatedAt: t },
        conditions: [{ attr: 'status', op: '=', value: 'OPEN' }],
      },
    ]);
  } catch (e) {
    if (!(e instanceof TransactionFailed)) throw e;
    if (e.failedOps.includes(1)) return result('RESCUE', false, 'Another rescuer has already taken this report.', { refId: rep.id });
    const alt = nearestWithBeds(await store.scan('Shelter'), { lat: rep.lat as number, lng: rep.lng as number }, count, shelter.id)[0];
    const fresh = await store.get('Shelter', shelter.id);
    return result(
      'RESCUE',
      false,
      `${shelter.name} has only ${(fresh?.bedsFree as number) ?? 0} free beds now.` +
        (alt ? ` ${alt.s.name} has ${alt.s.bedsFree} (${alt.km.toFixed(1)} km away).` : ' No other shelter nearby has enough.'),
      { refId: shelter.id },
    );
  }

  const sub = ownerSub(shelter);
  const hhmm = new Date(until).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  if (sub) await notifier.notify(sub, 'Blanket Run: beds held', `${count} people are being brought in by ${ctx.displayName}. Beds held until ${hhmm}.`);
  const priv = await store.get('ShelterPrivate', shelter.id);
  return result('RESCUE', true, `${count} bed${count === 1 ? '' : 's'} held at ${shelter.name} until ${hhmm}.`, {
    refId: rep.id,
    activity: `${actor(ctx)} held ${beds(count)} at ${shelter.name} until ${hhmm}.`,
    revealedAddress: (priv?.address as string | undefined) ?? null,
  });
}

export async function updateRescue(
  store: Store,
  notifier: Notifier,
  ctx: Ctx,
  args: { reportId: string; action: string; signs?: string[] | null },
): Promise<ChangeResult> {
  const rep = await mustGet(store, 'StreetReport', args.reportId, 'Report');
  const t = now();
  const mine = isAdmin(ctx) || rep.rescuerId === ctx.userId;

  if (args.action === 'TRIAGE') {
    requireRole(ctx, 'VOLUNTEER');
    const signs = (args.signs ?? []).filter(isTriageSign);
    const medical = signs.length > 0;
    await store.transact([{ kind: 'update', table: 'StreetReport', id: rep.id, set: { medical, triageSigns: signs, updatedAt: t } }]);
    if (medical && rep.shelterId) {
      const shelter = await store.get('Shelter', rep.shelterId as string);
      const sub = shelter && ownerSub(shelter);
      if (sub) await notifier.notify(sub, 'Blanket Run: medical warning', `A person being brought in shows hypothermia warning signs. ${EMERGENCY_LINE}`);
    }
    const labels = TRIAGE_SIGNS.filter((s) => signs.includes(s.id)).map((s) => s.label.toLowerCase());
    // Which signs were ticked is medical detail, so the activity line leaves it out.
    const activity = `${actor(ctx)} checked someone for cold warning signs: ${medical ? 'signs found' : 'none found'}.`;
    return medical
      ? result('TRIAGE', true, `Hypothermia warning signs: ${labels.join(', ')}. ${EMERGENCY_LINE}`, { refId: rep.id, activity })
      : result('TRIAGE', true, 'No warning signs ticked. Keep them warm and watch for changes.', { refId: rep.id, activity });
  }

  if (!mine) throw new UserError('Only the rescuer who took this report can do that');
  const shelterName = await placeName(store, 'Shelter', rep.shelterId);
  const held = (rep.bedsHeld as number | null | undefined) ?? (rep.headCount as number);

  try {
    if (args.action === 'ARRIVED') {
      await store.transact([
        { kind: 'update', table: 'StreetReport', id: rep.id, set: { status: 'ARRIVED', arrivedAt: t, updatedAt: t }, conditions: [{ attr: 'status', op: '=', value: 'HELD' }] },
      ]);
      return result('RESCUE', true, 'Marked as arrived at the shelter. Thank you.', {
        refId: rep.id,
        activity: `${actor(ctx)} brought ${people(held)} to ${shelterName}.`,
      });
    }
    if (args.action === 'RELEASE') {
      await store.transact(releaseOps(rep, t));
      return result('RESCUE', true, 'Beds released and the report is open again.', {
        refId: rep.id,
        activity: `${actor(ctx)} released ${beds(held)} at ${shelterName}. The street report is open again.`,
      });
    }
    if (args.action === 'RESOLVE') {
      await store.transact([
        { kind: 'update', table: 'StreetReport', id: rep.id, set: { status: 'RESOLVED', updatedAt: t }, conditions: [{ attr: 'status', op: '=', value: 'OPEN' }] },
      ]);
      return result('RESCUE', true, 'Report closed.', { refId: rep.id, activity: `${actor(ctx)} closed a street report.` });
    }
  } catch (e) {
    if (e instanceof TransactionFailed) return result('RESCUE', false, `Can't do that now — the report is ${rep.status}.`, { refId: rep.id });
    throw e;
  }
  throw new UserError('Unknown action');
}

/** Give held beds back and re-open the report, only if nothing changed meanwhile. */
function releaseOps(rep: Item, t: string): WriteOp[] {
  return [
    {
      kind: 'update',
      table: 'StreetReport',
      id: rep.id,
      set: { status: 'OPEN', shelterId: null, bedsHeld: null, rescuerId: null, rescuerName: null, holdExpiresAt: null, updatedAt: t },
      conditions: [
        { attr: 'status', op: '=', value: 'HELD' },
        { attr: 'holdExpiresAt', op: '=', value: rep.holdExpiresAt as string },
      ],
    },
    { kind: 'update', table: 'Shelter', id: rep.shelterId as string, add: { bedsFree: rep.bedsHeld as number, bedsVersion: 1 }, set: { updatedAt: t } },
  ];
}

// ---------------------------------------------------------- sweeper ---

/**
 * Runs every 5 minutes (amplify/functions/sweeper): releases holds nobody
 * used within HOLD_MINUTES, and expires reports older than REPORT_HOURS.
 */
export async function sweep(store: Store, at = new Date()): Promise<{ released: number; expired: number }> {
  const iso = at.toISOString();
  let released = 0;
  let expired = 0;
  for (const r of await store.scan('StreetReport')) {
    try {
      if (r.status === 'HELD' && typeof r.holdExpiresAt === 'string' && r.holdExpiresAt < iso) {
        await store.transact(releaseOps(r, iso));
        released++;
      } else if (r.status === 'OPEN' && typeof r.expiresAt === 'string' && r.expiresAt < iso) {
        await store.transact([
          { kind: 'update', table: 'StreetReport', id: r.id, set: { status: 'EXPIRED', updatedAt: iso }, conditions: [{ attr: 'status', op: '=', value: 'OPEN' }] },
        ]);
        expired++;
      }
    } catch (e) {
      if (!(e instanceof TransactionFailed)) throw e; // someone acted on it meanwhile: fine
    }
  }
  return { released, expired };
}

export const m2Handlers: HandlerMap = {
  setBeds: ({ store }: Deps, ctx, a) => setBeds(store, signedIn(ctx), a),
  reportStreet: ({ store, notifier }: Deps, ctx, a) => reportStreet(store, notifier, signedIn(ctx), a),
  holdBed: ({ store, notifier }: Deps, ctx, a) => holdBed(store, notifier, signedIn(ctx), a),
  updateRescue: ({ store, notifier }: Deps, ctx, a) => updateRescue(store, notifier, signedIn(ctx), a),
};
