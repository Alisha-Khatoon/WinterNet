// Coordinator (admin) actions: verify/reject/undo shelters, demo reset that
// leaves real work alone, closing reports, the morning clean-up, and the
// cold-check buttons that must never email by accident.
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { approveShelter, seedDemo } from '../amplify/functions/operations/core';
import { claimPickup } from '../amplify/functions/operations/m1';
import { holdBed, reportStreet, sweep, updateRescue } from '../amplify/functions/operations/m2';
import { m3Handlers } from '../amplify/functions/operations/m3';
import { istDate } from '../shared/forecast';
import type { Ctx, Notifier } from '../amplify/functions/operations/common';

const admin: Ctx = { userId: 'admin-sub', username: 'admin', displayName: 'Admin', groups: ['ADMIN'] };
const vol: Ctx = { userId: 'vol-1', username: 'vol1', displayName: 'Riya', groups: ['VOLUNTEER'] };
const sent: string[] = [];
const notifier: Notifier = {
  notify: async (to) => void sent.push(to),
  broadcast: async (to) => void sent.push(to),
};
let store: MemoryStore;

beforeEach(async () => {
  store = new MemoryStore();
  sent.length = 0;
  await seedDemo(store, admin);
});

describe('verifying shelters', () => {
  it('verify, reject and undo', async () => {
    await approveShelter(store, admin, { shelterId: 'demo-sh-new', approved: true });
    expect(await store.get('Shelter', 'demo-sh-new')).toMatchObject({ approved: true, rejected: false });
    await approveShelter(store, admin, { shelterId: 'demo-sh-new', approved: false, rejected: true });
    expect(await store.get('Shelter', 'demo-sh-new')).toMatchObject({ approved: false, rejected: true });
    const undo = await approveShelter(store, admin, { shelterId: 'demo-sh-new', approved: false });
    expect(undo.message).toMatch(/back to waiting/);
    expect(await store.get('Shelter', 'demo-sh-new')).toMatchObject({ approved: false, rejected: false });
    await expect(approveShelter(store, vol, { shelterId: 'demo-sh-new', approved: true })).rejects.toThrow();
  });
});

describe('demo reset', () => {
  it('archives demo runs but never touches real runs or real reports', async () => {
    // A real shelter and point, with a real run between them.
    await store.transact([
      { kind: 'put', table: 'Shelter', item: { id: 'real-sh', name: 'Real', lat: 28.6, lng: 77.2, approved: true, bedsFree: 5 } },
      { kind: 'put', table: 'Pickup', item: { id: 'real-run', pointId: 'real-pt', shelterId: 'real-sh', status: 'CLAIMED', quantity: 2 } },
    ]);
    const demoRun = await claimPickup(store, notifier, vol, { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 5 });
    const real = await reportStreet(store, notifier, vol, { lat: 28.61, lng: 77.21, headCount: 2 });
    await seedDemo(store, admin);
    expect((await store.get('Pickup', 'real-run'))?.status).toBe('CLAIMED');
    expect((await store.get('Pickup', demoRun.refId!))?.status).toBe('ARCHIVED');
    expect((await store.get('StreetReport', real.refId!))?.status).toBe('OPEN');
  });
});

describe('street reports', () => {
  it('a coordinator can close a false report, giving held beds back', async () => {
    await holdBed(store, notifier, vol, { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' });
    expect((await store.get('Shelter', 'demo-sh-kashmere'))?.bedsFree).toBe(1);
    const r = await updateRescue(store, notifier, admin, { reportId: 'demo-rep-station', action: 'RESOLVE' });
    expect(r.ok).toBe(true);
    expect((await store.get('StreetReport', 'demo-rep-station'))?.status).toBe('RESOLVED');
    expect((await store.get('Shelter', 'demo-sh-kashmere'))?.bedsFree).toBe(4);
    expect((await updateRescue(store, notifier, admin, { reportId: 'demo-rep-flyover', action: 'RESOLVE' })).ok).toBe(true);
  });

  it('arrived reports close the next morning, and finished reports lose their exact spot', async () => {
    await holdBed(store, notifier, vol, { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' });
    await updateRescue(store, notifier, vol, { reportId: 'demo-rep-station', action: 'ARRIVED' });
    // Pretend they arrived at 11 pm India time yesterday.
    await store.transact([{ kind: 'update', table: 'StreetReport', id: 'demo-rep-station', set: { arrivedAt: '2026-12-19T17:30:00Z' } }]);
    expect((await sweep(store, new Date('2026-12-20T02:00:00Z'))).closed).toBe(0); // 7:30 am: not yet
    expect((await sweep(store, new Date('2026-12-20T04:00:00Z'))).closed).toBe(1); // 9:30 am
    const before = (await store.get('StreetReport', 'demo-rep-station'))!;
    expect(before.status).toBe('RESOLVED');
    await sweep(store, new Date('2026-12-20T04:05:00Z'));
    const after = (await store.get('StreetReport', 'demo-rep-station'))!;
    expect(after).toMatchObject({ locationCleared: true, note: '', lat: before.approxLat, lng: before.approxLng });
  });
});

describe('cold-check buttons', () => {
  const deps = () => ({ store, notifier });
  it('a simulated cold night emails nobody and leaves the real alert alone', async () => {
    const r = await m3Handlers.runColdCheck(deps(), admin, { simulateTemp: 5 });
    expect(r.message).toMatch(/No email was sent/);
    expect(sent).toEqual([]);
    expect(await store.get('ColdAlert', istDate())).toBeUndefined();
    expect(await store.get('ColdAlert', `sim-${istDate()}`)).toMatchObject({ simulated: true });
    expect((await store.get('Shelter', 'demo-sh-kashmere'))?.minTempTonight).toBe(5);
  });

  it('only SEND emails', async () => {
    const fake = async () => ({ ok: true, json: async () => [] });
    const orig = globalThis.fetch;
    globalThis.fetch = fake as never;
    try {
      const r = await m3Handlers.runColdCheck(deps(), admin, { mode: 'REFRESH' });
      expect(r.message).toMatch(/No alert was sent/);
      expect(sent).toEqual([]);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
