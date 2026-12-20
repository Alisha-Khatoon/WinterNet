import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { addStock, advancePickup, claimPickup, claimTrip, confirmReceipt, myHandoverCodes, reroutePickup, runDetails, saveShelter, setNeed, setShelterOpen, MAX_CODE_TRIES } from '../amplify/functions/operations/m1';
import { approveShelter, seedDemo } from '../amplify/functions/operations/core';
import { holdBed, setBeds } from '../amplify/functions/operations/m2';
import type { Ctx, Notifier } from '../amplify/functions/operations/common';
import { compileOps } from '../amplify/functions/operations/dynamoStore';

const admin: Ctx = { userId: 'admin-sub', username: 'admin', displayName: 'Test', groups: ['ADMIN'] };
const vol = (n: number): Ctx => ({ userId: `vol-${n}`, username: `vol${n}`, displayName: 'Test', groups: ['VOLUNTEER'] });
const sent: { userId: string; msg: string }[] = [];
const notifier: Notifier = {
  notify: async (userId, _s, msg) => void sent.push({ userId, msg }),
  broadcast: async (audience, _s, msg) => void sent.push({ userId: audience, msg }),
};

let store: MemoryStore;
const stock = async (pt: string, cat: string) => (await store.get('Stock', `${pt}#${cat}`))?.quantity;
const need = async (sh: string, cat: string) => store.get('Need', `${sh}#${cat}`);
const codes = async (pickupId: string) => (await store.get('RunCode', pickupId))!;
/** Pick up with the right code (what the collection point reads out). */
const pickUp = async (ctx: Ctx, pickupId: string) =>
  advancePickup(store, ctx, { pickupId, action: 'PICKED_UP', code: (await codes(pickupId)).pickupCode as string });

beforeEach(async () => {
  store = new MemoryStore();
  sent.length = 0;
  await seedDemo(store, admin);
});

describe('claim race', () => {
  it('two volunteers grabbing the same 20 blankets: exactly one wins', async () => {
    // CP van has 20 blankets; Kashmere Gate needs 50.
    const args = { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 20 };
    const [a, b] = await Promise.all([
      claimPickup(store, notifier, vol(1), args),
      claimPickup(store, notifier, vol(2), args),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    const loser = a.ok ? b : a;
    expect(loser.message).toMatch(/Someone just claimed these/);
    expect(loser.message).toMatch(/has \d+/); // suggests another point
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(0);
    const n = await need('demo-sh-kashmere', 'BLANKET');
    expect(n).toMatchObject({ pledged: 20, openQty: 30 });
    const runs = (await store.scan('Pickup')).filter((p) => p.status === 'CLAIMED');
    expect(runs).toHaveLength(1);
  });

  it('ten volunteers racing for 40 blankets in chunks of 10: no overselling', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        claimPickup(store, notifier, vol(i), { pointId: 'demo-pt-nsit', needId: 'demo-sh-kashmere#BLANKET', quantity: 10 }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(4);
    expect(await stock('demo-pt-nsit', 'BLANKET')).toBe(0);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ pledged: 40, openQty: 10 });
  });

  it('asking for more than the point has is a clear "not enough", not a race', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 21 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Not enough here: .* only 20/);
  });

  it('cannot pledge more than the shelter still needs', async () => {
    // AIIMS needs 25 blankets; Lajpat has 60.
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-aiims#BLANKET', quantity: 30 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/only needs 25 more/);
    expect(await stock('demo-pt-lajpat', 'BLANKET')).toBe(60); // nothing was taken
  });

  it('rejects claims to unverified shelters and from non-volunteers', async () => {
    await expect(
      claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-new#BLANKET', quantity: 5 }),
    ).rejects.toThrow(/not been verified/);
    await expect(
      claimPickup(store, notifier, { ...vol(1), groups: ['SHELTER'] }, { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 }),
    ).rejects.toThrow(/roles/);
  });

  it('never puts the shelter address in the (broadcast) result; only the volunteer email has it', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    expect(r.revealedAddress).toBeUndefined();
    expect(JSON.stringify(r)).not.toMatch(/ISBT Gate/);
    expect(sent[0]).toMatchObject({ userId: 'vol-1' });
    expect(sent[0].msg).toMatch(/ISBT Gate/);
  });
});

describe('run lifecycle', () => {
  it('cancel returns stock and reopens the need', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 15 });
    await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'CANCEL' });
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(20);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ pledged: 0, openQty: 50 });
  });

  it('partial delivery: received counts, the rest goes back to stock', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 20 });
    const drop = (await codes(r.refId!)).dropCode as string;
    expect((await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED', code: drop })).ok).toBe(false); // must pick up first
    await pickUp(vol(1), r.refId!);
    const d = await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED', code: drop, acceptedQty: 15 });
    expect(d.ok).toBe(true);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ pledged: 0, received: 15, openQty: 35 });
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(5);
  });

  it("other volunteers can't touch your run", async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    await expect(advancePickup(store, vol(2), { pickupId: r.refId!, action: 'CANCEL' })).rejects.toThrow(/not your run/);
  });
});

describe('shelter needs change mid-route', () => {
  it('lowering a need below what is pledged alerts the volunteer and suggests another shelter', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-aiims#BLANKET', quantity: 20 });
    await pickUp(vol(1), r.refId!);

    // AIIMS got 15 blankets from a walk-in donor; now needs only 5 in total.
    const res = await setNeed(store, notifier, admin, { shelterId: 'demo-sh-aiims', category: 'BLANKET', needed: 5 });
    expect(res.message).toMatch(/alerted to reroute 15/);
    const run = await store.get('Pickup', r.refId!);
    expect(run?.alert).toMatch(/no longer needs 15 of the 20/);
    expect(run?.alertNeedId).toBeTruthy();
    expect(sent.at(-1)?.userId).toBe('vol-1');

    // Volunteer delivers 5 to AIIMS and reroutes 15 to the suggested shelter.
    const rr = await reroutePickup(store, vol(1), { pickupId: r.refId!, newNeedId: run!.alertNeedId as string, quantity: 15 });
    expect(rr.ok).toBe(true);
    expect(await need('demo-sh-aiims', 'BLANKET')).toMatchObject({ pledged: 5, openQty: 0 });
    const runs = (await store.scan('Pickup')).filter((p) => p.status === 'PICKED_UP');
    expect(runs.map((p) => p.quantity).sort()).toEqual([15, 5]);
  });

  it('a need edit and a claim racing each other stay consistent (optimistic lock)', async () => {
    await Promise.all([
      setNeed(store, notifier, admin, { shelterId: 'demo-sh-kashmere', category: 'BLANKET', needed: 60 }),
      claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-kashmere#BLANKET', quantity: 30 }),
    ]);
    const n = await need('demo-sh-kashmere', 'BLANKET');
    expect(n!.openQty).toBe((n!.needed as number) - (n!.pledged as number) - (n!.received as number));
  });
});

describe('stock management', () => {
  it('a correction can never push stock negative, even after a claim', async () => {
    await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 15 });
    const r = await addStock(store, admin, { pointId: 'demo-pt-cp', category: 'BLANKET', quantity: -10 });
    expect(r.ok).toBe(false);
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(5);
  });

  it('takes only items on the list, in whole and sensible numbers', async () => {
    const add = (category: string, quantity: number) => addStock(store, admin, { pointId: 'demo-pt-cp', category, quantity });
    for (const no of ['LAPTOP', 'socks', 'SOCKS_CAPS']) await expect(add(no, 5)).rejects.toThrow(/not on the list/);
    for (const no of [1.5, 20000, 0]) await expect(add('SOCKS', no)).rejects.toThrow(/whole number|cannot be 0/);
    expect((await add('SOCKS', 5)).ok).toBe(true);
    expect(await stock('demo-pt-cp', 'SOCKS')).toBe(5);
    await expect(setNeed(store, notifier, admin, { shelterId: 'demo-sh-aiims', category: 'LAPTOP', needed: 5 })).rejects.toThrow(/not on the list/);
  });

  it('a demo reset clears items added to the demo places', async () => {
    await addStock(store, admin, { pointId: 'demo-pt-cp', category: 'SHOES', quantity: 12 });
    await setNeed(store, notifier, admin, { shelterId: 'demo-sh-aiims', category: 'SHOES', needed: 9 });
    await seedDemo(store, admin);
    expect(await stock('demo-pt-cp', 'SHOES')).toBe(0);
    expect(await need('demo-sh-aiims', 'SHOES')).toMatchObject({ needed: 0, openQty: 0 });
  });

  it('only the point manager (or an admin) can add stock', async () => {
    const other: Ctx = { userId: 'someone', username: 'x', displayName: 'Test', groups: ['COLLECTOR'] };
    await expect(addStock(store, other, { pointId: 'demo-pt-cp', category: 'BLANKET', quantity: 5 })).rejects.toThrow(/manager/);
  });
});

describe('compileOps (DynamoDB expression output)', () => {
  it('builds a conditional decrement', () => {
    const [tx] = compileOps(
      [{ kind: 'update', table: 'Stock', id: 'p#BLANKET', add: { quantity: -5 }, conditions: [{ attr: 'quantity', op: '>=', value: 5 }] }],
      { Stock: 'StockTable' } as never,
    );
    const u = tx.Update!;
    expect(u.TableName).toBe('StockTable');
    expect(u.UpdateExpression).toMatch(/^ADD #a\d+ :v\d+$/);
    expect(u.ConditionExpression).toMatch(/^attribute_exists\(#a\d+\) AND #a\d+ >= :v\d+$/);
    expect(Object.values(u.ExpressionAttributeNames!)).toEqual(['quantity', 'id', 'quantity']);
    expect(Object.values(u.ExpressionAttributeValues!)).toEqual([-5, 5]);
  });

  it('builds a put-if-absent', () => {
    const [tx] = compileOps([{ kind: 'put', table: 'Pickup', item: { id: 'x' }, ifNotExists: true }], { Pickup: 'P' } as never);
    expect(tx.Put!.ConditionExpression).toMatch(/^attribute_not_exists\(#a0\)$/);
  });
});

describe('verified handover (codes)', () => {
  it('pickup needs the collection point code; delivery needs the shelter code', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 10 });
    const c = await codes(r.refId!);
    expect(c.pickupCode).toMatch(/^\d{4}$/);
    const wrong = await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'PICKED_UP', code: '0000' === c.pickupCode ? '1111' : '0000' });
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toMatch(/Wrong code/);
    expect((await pickUp(vol(1), r.refId!)).ok).toBe(true);
    const done = await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED', code: c.dropCode as string, acceptedQty: 8, rejectedQty: 2 });
    expect(done.ok).toBe(true);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ received: 8, pledged: 0, openQty: 42 });
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(10); // rejected items do NOT go back into stock
    expect((await store.get('CollectionPoint', 'demo-pt-cp'))?.rejectedCount).toBe(2);
    expect((await store.get('Shelter', 'demo-sh-kashmere'))?.lastDeliveredAt).toBeTruthy();
  });

  it(`locks the run after ${MAX_CODE_TRIES} wrong codes`, async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    const right = (await codes(r.refId!)).pickupCode as string;
    const bad = right === '1234' ? '4321' : '1234';
    for (let i = 0; i < MAX_CODE_TRIES; i++) await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'PICKED_UP', code: bad });
    expect((await store.get('Pickup', r.refId!))?.status).toBe('LOCKED');
    expect((await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'PICKED_UP', code: right })).ok).toBe(false);
  });

  it('good items the shelter did not take go back to stock; rejects do not', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 10 });
    await pickUp(vol(1), r.refId!);
    const c = await codes(r.refId!);
    await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED', code: c.dropCode as string, acceptedQty: 6, rejectedQty: 1 });
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(10 + 3); // 3 good leftovers back, 1 reject kept out
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ received: 6, openQty: 44 });
  });

  it('pickup and drop codes each get their own tries', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    const c = await codes(r.refId!);
    const badFor = (right: string) => (right === '1234' ? '4321' : '1234');
    for (let i = 0; i < MAX_CODE_TRIES - 1; i++) await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'PICKED_UP', code: badFor(c.pickupCode as string) });
    expect((await pickUp(vol(1), r.refId!)).ok).toBe(true);
    const wrongDrop = await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED', code: badFor(c.dropCode as string) });
    expect(wrongDrop.message).toMatch(`${MAX_CODE_TRIES - 1} tries left`);
  });

  it('a coordinator can unlock a locked run with new codes, or return its items', async () => {
    const lock = async () => {
      const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
      const bad = (await codes(r.refId!)).pickupCode === '1234' ? '4321' : '1234';
      for (let i = 0; i < MAX_CODE_TRIES; i++) await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'PICKED_UP', code: bad });
      return r.refId!;
    };
    const a = await lock();
    const oldCode = (await codes(a)).pickupCode;
    await expect(advancePickup(store, vol(1), { pickupId: a, action: 'UNLOCK' })).rejects.toThrow(/coordinator/);
    expect((await advancePickup(store, admin, { pickupId: a, action: 'UNLOCK' }, () => 7777)).ok).toBe(true);
    expect((await store.get('Pickup', a))?.status).toBe('CLAIMED');
    expect((await codes(a)).pickupCode).not.toBe(oldCode);
    expect((await pickUp(vol(1), a)).ok).toBe(true);

    const b = await lock();
    const before = await stock('demo-pt-cp', 'BLANKET');
    expect((await advancePickup(store, admin, { pickupId: b, action: 'RETURN' })).ok).toBe(true);
    expect((await store.get('Pickup', b))?.status).toBe('CANCELLED');
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe((before as number) + 5);
  });

  it('an unconfirmed drop-off counts only after the shelter confirms it', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 10 });
    await pickUp(vol(1), r.refId!);
    await advancePickup(store, vol(1), { pickupId: r.refId!, action: 'DELIVERED_UNCONFIRMED' });
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ received: 0, pledged: 10 });
    const shelterUser: Ctx = { userId: 'someone', username: 's', displayName: 'Test', groups: ['SHELTER'] };
    await expect(confirmReceipt(store, shelterUser, { pickupId: r.refId! })).rejects.toThrow(/receiving shelter/);
    expect((await confirmReceipt(store, admin, { pickupId: r.refId!, acceptedQty: 10 })).ok).toBe(true);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ received: 10, pledged: 0 });
  });

  it('shows each giver and receiver only their own codes', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    const outsider: Ctx = { userId: 'nobody', username: 'x', displayName: 'Test', groups: ['COLLECTOR'] };
    expect(await myHandoverCodes(store, outsider)).toEqual([]);
    const mine = await myHandoverCodes(store, admin); // admin owns the demo items
    expect(mine.map((c) => c.kind).sort()).toEqual(['DROP', 'PICKUP']);
    expect(mine.every((c) => c.pickupId === r.refId)).toBe(true);
  });

  it('run details (exact address) only for the volunteer on the run', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    expect((await runDetails(store, vol(1), { pickupId: r.refId! })).shelterAddress).toMatch(/Kashmere Gate/);
    await expect(runDetails(store, vol(2), { pickupId: r.refId! })).rejects.toThrow(/not your run/);
  });
});

describe('needs keep their deadline', () => {
  it('saving a need without a date keeps the old deadline', async () => {
    const before = (await need('demo-sh-kashmere', 'BLANKET'))!.urgentBy;
    await setNeed(store, notifier, admin, { shelterId: 'demo-sh-kashmere', category: 'BLANKET', needed: 55 });
    expect((await need('demo-sh-kashmere', 'BLANKET'))!.urgentBy).toBe(before);
  });
});

describe('adding to a need', () => {
  const K = { shelterId: 'demo-sh-kashmere', category: 'BLANKET' };

  it('50 open + 30 = 80, and the deadline stays', async () => {
    const before = (await need('demo-sh-kashmere', 'BLANKET'))!;
    expect(before.openQty).toBe(50);
    const r = await setNeed(store, notifier, admin, { ...K, addQty: 30 });
    expect(r.message).toMatch(/now needs 80 Blankets \(80 still open\)/);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ needed: 80, openQty: 80, urgentBy: before.urgentBy });
  });

  it('adds on top of what is already coming, even when two people add at once', async () => {
    await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-kashmere#BLANKET', quantity: 20 });
    await Promise.all([setNeed(store, notifier, admin, { ...K, addQty: 30 }), setNeed(store, notifier, admin, { ...K, addQty: 5 })]);
    expect(await need('demo-sh-kashmere', 'BLANKET')).toMatchObject({ needed: 85, pledged: 20, openQty: 65 });
  });

  it('takes a total or an amount, never both or neither', async () => {
    await expect(setNeed(store, notifier, admin, { ...K, needed: 5, addQty: 5 })).rejects.toThrow(/not both/);
    await expect(setNeed(store, notifier, admin, K)).rejects.toThrow(/whole number/);
    await expect(setNeed(store, notifier, admin, { ...K, addQty: 0 })).rejects.toThrow(/whole number/);
  });

  it('"No deadline" removes the deadline', async () => {
    await setNeed(store, notifier, admin, { ...K, needed: 50, noDeadline: true });
    expect((await need('demo-sh-kashmere', 'BLANKET'))!.urgentBy).toBeNull();
  });

  it('volunteers are told once, not again for every later change', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-kashmere#BLANKET', quantity: 20 });
    expect(r.ok).toBe(true);
    sent.length = 0;
    await setNeed(store, notifier, admin, { ...K, needed: 5 });
    expect(sent).toHaveLength(1);
    await setNeed(store, notifier, admin, { ...K, needed: 5, noDeadline: true });
    await setNeed(store, notifier, admin, { ...K, addQty: 2 });
    expect(sent).toHaveLength(1);
  });
});

describe('registering, editing and closing a shelter', () => {
  const keeper: Ctx = { userId: 'keeper-sub', username: 'keeper', groups: ['SHELTER'] };
  const form = { name: ' Rohini Rain Basera ', area: 'Rohini', address: '12 Secret Lane', phone: '98100 00000', lat: 28.71234, lng: 77.11234 };
  const register = async () => (await saveShelter(store, keeper, form)).refId!;

  it('a new shelter waits for verification, shows about 1 km and keeps its address private', async () => {
    const id = await register();
    const pub = (await store.get('Shelter', id))!;
    expect(pub).toMatchObject({ name: 'Rohini Rain Basera', approved: false, lat: 28.71, lng: 77.11, owner: 'keeper-sub::keeper' });
    expect(JSON.stringify(pub)).not.toMatch(/Secret|98100/);
    expect(await store.get('ShelterPrivate', id)).toMatchObject({ address: '12 Secret Lane', lat: 28.71234, owner: 'keeper-sub::keeper' });
  });

  it('needs a name, an address and a place on the map', async () => {
    await expect(saveShelter(store, keeper, { ...form, name: '  ' })).rejects.toThrow(/name/);
    await expect(saveShelter(store, keeper, { ...form, address: '' })).rejects.toThrow(/address/);
    await expect(saveShelter(store, keeper, { ...form, lat: NaN })).rejects.toThrow(/map/);
  });

  it('a new phone or name keeps it verified; a new address has to be verified again', async () => {
    const id = await register();
    await approveShelter(store, admin, { shelterId: id, approved: true });
    await saveShelter(store, keeper, { ...form, shelterId: id, name: 'Rohini Shelter', phone: '99999 99999' });
    expect(await store.get('Shelter', id)).toMatchObject({ approved: true, name: 'Rohini Shelter' });
    const r = await saveShelter(store, keeper, { ...form, shelterId: id, address: '99 Elsewhere' });
    expect(r.message).toMatch(/waiting for verification/);
    expect((await store.get('Shelter', id))!.approved).toBe(false);
    const row = (await store.get('ShelterPrivate', id))!;
    expect(row).toMatchObject({ address: '99 Elsewhere', owner: 'keeper-sub::keeper', __typename: 'ShelterPrivate' });
  });

  it('nobody else can edit or close it', async () => {
    const id = await register();
    const other: Ctx = { userId: 'other', username: 'o', groups: ['SHELTER'] };
    await expect(saveShelter(store, other, { ...form, shelterId: id })).rejects.toThrow(/coordinator/);
    await expect(setShelterOpen(store, notifier, other, { shelterId: id, open: false })).rejects.toThrow(/coordinator/);
    await expect(saveShelter(store, vol(1), form)).rejects.toThrow(/roles/);
  });

  it('closing tells volunteers on the way, clears the open need and stops new claims and holds', async () => {
    const r = await claimPickup(store, notifier, vol(1), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-kashmere#BLANKET', quantity: 20 });
    sent.length = 0;
    const c = await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: false });
    expect(c.message).toMatch(/is closed\. 1 volunteer run\(s\)/);
    expect(sent.map((s) => s.userId)).toEqual(['vol-1']);
    expect((await store.get('Pickup', r.refId!))!.alertNeedId).toBeTruthy(); // somewhere else to take them
    expect((await need('demo-sh-kashmere', 'BLANKET'))!.openQty).toBe(-20);
    expect((await need('demo-sh-kashmere', 'ADULT_JACKET'))!.openQty).toBe(0);
    expect(await store.get('Shelter', 'demo-sh-kashmere')).toMatchObject({ closed: true, approved: false, bedsFree: 0 });
    await expect(claimPickup(store, notifier, vol(2), { pointId: 'demo-pt-lajpat', needId: 'demo-sh-kashmere#BLANKET', quantity: 1 })).rejects.toThrow(/verified/);
    await expect(holdBed(store, notifier, vol(2), { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' })).rejects.toThrow(/verified/);
    await expect(setNeed(store, notifier, admin, { shelterId: 'demo-sh-kashmere', category: 'BLANKET', addQty: 50 })).rejects.toThrow(/closed/);
    await expect(setBeds(store, admin, { shelterId: 'demo-sh-kashmere', bedsFree: 3 })).rejects.toThrow(/closed/);
    await expect(approveShelter(store, admin, { shelterId: 'demo-sh-kashmere', approved: true })).rejects.toThrow(/closed/);
  });

  it('cannot close while rescuers are bringing people', async () => {
    await holdBed(store, notifier, vol(1), { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' });
    const r = await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: false });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/bringing 3 people/) });
    expect((await store.get('Shelter', 'demo-sh-kashmere'))!.approved).toBe(true);
  });

  it('reopening goes back to waiting for verification', async () => {
    await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: false });
    const r = await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: true });
    expect(r.message).toMatch(/waiting for verification/);
    expect(await store.get('Shelter', 'demo-sh-kashmere')).toMatchObject({ closed: false, approved: false });
    expect((await approveShelter(store, admin, { shelterId: 'demo-sh-kashmere', approved: true })).ok).toBe(true);
  });

  it('reopening does not undo a rejection', async () => {
    await approveShelter(store, admin, { shelterId: 'demo-sh-kashmere', approved: false, rejected: true });
    await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: false });
    const r = await setShelterOpen(store, notifier, admin, { shelterId: 'demo-sh-kashmere', open: true });
    expect(r.message).toMatch(/not approved by the coordinator/);
    expect(await store.get('Shelter', 'demo-sh-kashmere')).toMatchObject({ closed: false, approved: false, rejected: true });
  });
});

describe('one trip, one code', () => {
  const setup = async () => {
    await addStock(store, admin, { pointId: 'demo-pt-cp', category: 'SOCKS', quantity: 10 });
    await setNeed(store, notifier, admin, { shelterId: 'demo-sh-kashmere', category: 'SOCKS', needed: 6 });
  };
  const trip = (ctx: Ctx, blankets: number, socks: number) =>
    claimTrip(store, notifier, ctx, { pointId: 'demo-pt-cp', needIds: ['demo-sh-kashmere#BLANKET', 'demo-sh-kashmere#SOCKS'], quantities: [blankets, socks] });

  it('claims every item together, with one pickup code and one drop code', async () => {
    await setup();
    const blanketsBefore = await stock('demo-pt-cp', 'BLANKET');
    const r = await trip(vol(1), 5, 6);
    expect(r.ok).toBe(true);
    const runs = (await store.scan('Pickup')).filter((p) => p.tripId === r.refId);
    expect(runs.map((p) => p.category).sort()).toEqual(['BLANKET', 'SOCKS']);
    const [a, b] = await Promise.all(runs.map((p) => codes(p.id)));
    expect(a.pickupCode).toBe(b.pickupCode);
    expect(a.dropCode).toBe(b.dropCode);
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe((blanketsBefore as number) - 5);
    expect(await stock('demo-pt-cp', 'SOCKS')).toBe(4);
    expect((await need('demo-sh-kashmere', 'SOCKS'))?.openQty).toBe(0);
    // The one code picks up each run of the trip.
    for (const p of runs) expect((await pickUp(vol(1), p.id)).ok).toBe(true);
    // Staff see one code per trip, with the trip to group by and where it goes.
    const shown = (await myHandoverCodes(store, admin)).filter((c) => c.tripId === r.refId);
    expect(new Set(shown.map((c) => c.code)).size).toBe(1);
    expect(shown.every((c) => c.otherName)).toBe(true);
  });

  it('is all or nothing: if one item is gone, nothing is claimed', async () => {
    await setup();
    expect((await claimPickup(store, notifier, vol(2), { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#SOCKS', quantity: 6 })).ok).toBe(true);
    const blanketsBefore = await stock('demo-pt-cp', 'BLANKET');
    const r = await trip(vol(1), 5, 1);
    expect(r.ok).toBe(false);
    expect(await stock('demo-pt-cp', 'BLANKET')).toBe(blanketsBefore);
    expect((await store.scan('Pickup')).filter((p) => p.volunteerId === 'vol-1')).toHaveLength(0);
  });

  it('goes to one shelter only', async () => {
    await expect(
      claimTrip(store, notifier, vol(1), { pointId: 'demo-pt-cp', needIds: ['demo-sh-kashmere#BLANKET', 'demo-sh-aiims#BLANKET'], quantities: [1, 1] }),
    ).rejects.toThrow(/one shelter/);
  });
});
