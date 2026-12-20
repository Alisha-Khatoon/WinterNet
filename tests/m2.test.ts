import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { seedDemo } from '../amplify/functions/operations/core';
import { holdBed, reportStreet, rescueDetails, setBeds, sweep, updateRescue } from '../amplify/functions/operations/m2';
import type { Ctx, Notifier } from '../amplify/functions/operations/common';

const admin: Ctx = { userId: 'admin-sub', username: 'admin', displayName: 'Test', groups: ['ADMIN'] };
const rescuer = (n: number): Ctx => ({ userId: `vol-${n}`, username: `vol${n}`, displayName: 'Test', groups: ['VOLUNTEER'] });
const sent: { to: string; msg: string }[] = [];
const notifier: Notifier = {
  notify: async (to, _s, msg) => void sent.push({ to, msg }),
  broadcast: async (to, _s, msg) => void sent.push({ to, msg }),
};

let store: MemoryStore;
const beds = async (id: string) => (await store.get('Shelter', id))?.bedsFree;
const report = async (id: string) => (await store.get('StreetReport', id))!;

beforeEach(async () => {
  store = new MemoryStore();
  sent.length = 0;
  await seedDemo(store, admin);
});

describe('bed hold race', () => {
  it('two rescuers holding the last bed: exactly one wins, the other is sent elsewhere', async () => {
    // AIIMS has 1 free bed. Two different reports, one bed each.
    const a = await reportStreet(store, notifier, rescuer(9), { lat: 28.567, lng: 77.21, headCount: 1 });
    const b = await reportStreet(store, notifier, rescuer(9), { lat: 28.568, lng: 77.211, headCount: 1 });
    const [r1, r2] = await Promise.all([
      holdBed(store, notifier, rescuer(1), { reportId: a.refId!, shelterId: 'demo-sh-aiims' }),
      holdBed(store, notifier, rescuer(2), { reportId: b.refId!, shelterId: 'demo-sh-aiims' }),
    ]);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
    expect((r1.ok ? r2 : r1).message).toMatch(/has only 0 free beds now\. .* has \d+/);
    expect(await beds('demo-sh-aiims')).toBe(0);
  });

  it('two rescuers taking the same report: only one gets it', async () => {
    const [r1, r2] = await Promise.all([
      holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' }),
      holdBed(store, notifier, rescuer(2), { reportId: 'demo-rep-station', shelterId: 'demo-sh-nizam' }),
    ]);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
    expect((r1.ok ? r2 : r1).message).toMatch(/already taken/);
    // Exactly 3 beds (the report's head count) were taken, at one shelter only.
    const total = ((await beds('demo-sh-kashmere')) as number) + ((await beds('demo-sh-nizam')) as number);
    expect(total).toBe(4 + 9 - 3);
  });
});

describe('part of a group', () => {
  it('holding beds for fewer people than reported keeps the rest open for others', async () => {
    // The flyover report has 6 people; Kashmere Gate has only 4 free beds.
    const r = await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', shelterId: 'demo-sh-kashmere', count: 4 });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/other 2 people stay on the list/);
    expect(await report('demo-rep-flyover')).toMatchObject({ status: 'HELD', headCount: 4, bedsHeld: 4 });
    const rest = (await store.scan('StreetReport')).filter((x) => x.splitFrom === 'demo-rep-flyover');
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ status: 'OPEN', headCount: 2 });
  });

  it('the shelter address goes only to the rescuer holding beds, never in the result', async () => {
    const r = await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-station', shelterId: 'demo-sh-kashmere' });
    expect(r.revealedAddress).toBeUndefined();
    expect((await rescueDetails(store, rescuer(1), { reportId: 'demo-rep-station' })).shelterAddress).toMatch(/Kashmere Gate/);
    await expect(rescueDetails(store, rescuer(2), { reportId: 'demo-rep-station' })).rejects.toThrow(/not your rescue/);
  });
});

describe('rescue lifecycle', () => {
  it('release gives the beds back; arrival keeps them', async () => {
    await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', shelterId: 'demo-sh-nizam' });
    expect(await beds('demo-sh-nizam')).toBe(3);
    await updateRescue(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', action: 'RELEASE' });
    expect(await beds('demo-sh-nizam')).toBe(9);
    expect((await report('demo-rep-flyover')).status).toBe('OPEN');
    await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', shelterId: 'demo-sh-nizam' });
    await updateRescue(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', action: 'ARRIVED' });
    expect((await report('demo-rep-flyover')).status).toBe('ARRIVED');
    expect(await beds('demo-sh-nizam')).toBe(3);
  });

  it('the sweeper releases holds nobody used and expires old reports', async () => {
    await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', shelterId: 'demo-sh-nizam' });
    const later = new Date(Date.now() + 31 * 60_000);
    expect(await sweep(store, later)).toMatchObject({ released: 1, expired: 0 });
    expect(await beds('demo-sh-nizam')).toBe(9);
    const muchLater = new Date(Date.now() + 7 * 3600_000);
    expect((await sweep(store, muchLater)).expired).toBe(2);
  });

  it('triage with any warning sign says to call 108 / 112', async () => {
    const r = await updateRescue(store, notifier, rescuer(1), { reportId: 'demo-rep-station', action: 'TRIAGE', signs: ['CONFUSION', 'bogus'] });
    expect(r.message).toMatch(/108.*112/);
    expect((await report('demo-rep-station')).triageSigns).toEqual(['CONFUSION']);
    const calm = await updateRescue(store, notifier, rescuer(1), { reportId: 'demo-rep-station', action: 'TRIAGE', signs: [] });
    expect(calm.message).toMatch(/No warning signs/);
  });

  it('only the rescuer on the report can release it', async () => {
    await holdBed(store, notifier, rescuer(1), { reportId: 'demo-rep-flyover', shelterId: 'demo-sh-nizam' });
    await expect(updateRescue(store, notifier, rescuer(2), { reportId: 'demo-rep-flyover', action: 'RELEASE' })).rejects.toThrow(/Only the rescuer/);
  });
});

describe('beds and reports', () => {
  it('a report alerts rescuers and the nearest shelters with space', async () => {
    const r = await reportStreet(store, notifier, rescuer(5), { lat: 28.66, lng: 77.23, headCount: 2, note: 'bus stop' });
    expect(r.ok).toBe(true);
    expect(sent.some((m) => m.to === 'ROLE_VOLUNTEER')).toBe(true);
    expect(r.message).toMatch(/nearest shelter with space/);
  });

  it('shelters set beds; free cannot exceed total', async () => {
    expect((await setBeds(store, admin, { shelterId: 'demo-sh-yamuna', bedsFree: 5 })).ok).toBe(true);
    expect(await beds('demo-sh-yamuna')).toBe(5);
    await expect(setBeds(store, admin, { shelterId: 'demo-sh-yamuna', bedsFree: 99 })).rejects.toThrow(/between 0 and 30/);
  });
});
