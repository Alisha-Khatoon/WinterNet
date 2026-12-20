// The coordinators' activity list: one third-person line per action.
import { beforeEach, describe, expect, it } from 'vitest';
import { actor } from '../amplify/functions/operations/common';
import type { ChangeResult, Ctx, Notifier } from '../amplify/functions/operations/common';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { HANDLERS, QUERY_OPERATIONS } from '../amplify/functions/operations/registry';

const login = (group: string): Ctx => ({ userId: `${group}-sub`, username: `${group}-login`, groups: [group] });
const admin = login('ADMIN');
const volunteer = login('VOLUNTEER');
const collector = login('COLLECTOR');
const shelter = login('SHELTER');
const notifier: Notifier = { notify: async () => {}, broadcast: async () => {} };

let store: MemoryStore;
let done: { op: string; r: ChangeResult }[];
const act = async (op: string, ctx: Ctx, args: object = {}) => {
  const r = (await HANDLERS[op]({ store, notifier }, ctx, args)) as ChangeResult;
  expect(r.ok, `${op}: ${r.message}`).toBe(true);
  done.push({ op, r });
  return r;
};

beforeEach(async () => {
  store = new MemoryStore();
  done = [];
});

/** A whole night, using every action that sends a live update. */
async function wholeNight() {
  await act('seedDemo', admin);
  await act('adoptDemo', collector, { kind: 'POINTS' });
  await act('adoptDemo', shelter, { kind: 'SHELTERS' });
  await act('approveShelter', admin, { shelterId: 'demo-sh-new', approved: true });
  await act('addStock', collector, { pointId: 'demo-pt-cp', category: 'SWEATER', quantity: 50 });
  await act('addStock', collector, { pointId: 'demo-pt-cp', category: 'SWEATER', quantity: -5 });
  const spot = { address: '12 Secret Lane', phone: '98100 00000', lat: 28.61234, lng: 77.21234 };
  const mine = (await act('saveShelter', shelter, { name: 'New Hope', area: 'Rohini', ...spot })).refId!;
  await act('approveShelter', admin, { shelterId: mine, approved: true });
  await act('saveShelter', shelter, { shelterId: mine, name: 'New Hope', area: 'Rohini', ...spot, address: '14 Secret Lane' });
  await act('setNeed', shelter, { shelterId: mine, category: 'BLANKET', addQty: 5 });
  await act('setShelterOpen', shelter, { shelterId: mine, open: false });
  await act('setShelterOpen', shelter, { shelterId: mine, open: true });
  for (const s of ['kashmere', 'nizam']) await act('setNeed', shelter, { shelterId: `demo-sh-${s}`, category: 'SWEATER', needed: 40 });

  const claim = async () => (await act('claimPickup', volunteer, { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#SWEATER', quantity: 10 })).refId!;
  const step = async (pickupId: string, action: string, more: object = {}) => act('advancePickup', volunteer, { pickupId, action, ...more });
  const codes = async (id: string) => (await store.get('RunCode', id)) as unknown as { pickupCode: string; dropCode: string };

  const a = await claim();
  await step(a, 'PICKED_UP', { code: (await codes(a)).pickupCode });
  await step(a, 'DELIVERED', { code: (await codes(a)).dropCode, acceptedQty: 7, rejectedQty: 2 });
  const b = await claim();
  await act('reroutePickup', volunteer, { pickupId: b, newNeedId: 'demo-sh-nizam#SWEATER' });
  await step(b, 'PICKED_UP', { code: (await codes(b)).pickupCode });
  await step(b, 'DELIVERED_UNCONFIRMED');
  await act('confirmReceipt', shelter, { pickupId: b, acceptedQty: 10 });
  await step(await claim(), 'CANCEL');
  await act('claimTrip', volunteer, { pointId: 'demo-pt-cp', needIds: ['demo-sh-kashmere#SWEATER'], quantities: [5] });

  await act('setBeds', shelter, { shelterId: 'demo-sh-kashmere', bedsFree: 12 });
  const rep = (await act('reportStreet', collector, { lat: 28.66, lng: 77.22, headCount: 3, note: 'By the blue gate' })).refId!;
  const rescue = async (action: string, more: object = {}) => act('updateRescue', volunteer, { reportId: rep, action, ...more });
  await act('holdBed', volunteer, { reportId: rep, shelterId: 'demo-sh-kashmere' });
  await rescue('TRIAGE', { signs: ['CONFUSION', 'NO_SHIVER', 'SLURRED'] });
  await rescue('TRIAGE', { signs: [] });
  await rescue('RELEASE');
  await act('holdBed', volunteer, { reportId: rep, shelterId: 'demo-sh-kashmere', count: 1 });
  await rescue('ARRIVED');
  const rep2 = (await act('reportStreet', volunteer, { lat: 28.66, lng: 77.22, headCount: 1 })).refId!;
  await act('updateRescue', admin, { reportId: rep2, action: 'RESOLVE' });
  await act('runColdCheck', admin, { simulateTemp: 4 });
}

describe('activity lines', () => {
  it('says what kind of person acted, and a coordinator is always "A coordinator"', () => {
    expect([volunteer, collector, shelter, admin].map(actor)).toEqual(['A volunteer', 'Collection point staff', 'Shelter staff', 'A coordinator']);
    expect(actor({ ...admin, groups: ['VOLUNTEER', 'ADMIN'] })).toBe('A coordinator');
    expect(actor({ ...admin, groups: [] })).toBe('Someone');
  });

  it('every action that sends a live update has one', async () => {
    await wholeNight();
    const actions = Object.keys(HANDLERS).filter((op) => !QUERY_OPERATIONS.has(op));
    expect([...new Set(done.map((d) => d.op))].sort()).toEqual(actions.sort());
    for (const { op, r } of done) {
      expect(r.activity, op).toMatch(/^(A volunteer|Collection point staff|Shelter staff|A coordinator) .*\.$/);
      expect(r.activity, op).not.toMatch(/\byou\b|\byour\b|thank you|undefined|null|NaN/i);
    }
  });

  it('never carries a login, an address, a handover code, a note or medical details', async () => {
    await wholeNight();
    const text = done.map((d) => d.r.activity).join('\n');
    expect(text).not.toMatch(/-sub|-login/);
    expect(text).not.toMatch(/\(demo\)|ISBT|blue gate|28\.6|Secret Lane|98100/);
    // Nor do the messages about a shelter: they go to everyone too.
    const about = done.filter((d) => d.r.kind === 'SHELTER').map((d) => d.r.message).join('\n');
    expect(about).not.toMatch(/Secret Lane|98100|28\.6/);
    for (const { pickupCode, dropCode } of (await store.scan('RunCode')) as unknown as { pickupCode: string; dropCode: string }[]) {
      expect(text).not.toContain(pickupCode);
      expect(text).not.toContain(dropCode);
    }
    expect(text).not.toMatch(/shiver|slur|confus/i);
  });

  it('reads as a sentence about the person who acted', async () => {
    await wholeNight();
    const lines = done.map((d) => d.r.activity);
    expect(lines).toContain('Shelter staff took over the demo shelters.');
    expect(lines).toContain('A volunteer claimed 10 sweaters: Connaught Place Collection Van → Kashmere Gate Night Shelter.');
    expect(lines).toContain('A volunteer delivered 10 sweaters to Kashmere Gate Night Shelter: 7 accepted, 2 rejected for quality, 1 back to the collection point.');
    expect(lines).toContain('Collection point staff reported 3 people sleeping out.');
    expect(lines).toContain('A volunteer brought 1 person to Kashmere Gate Night Shelter.');
    expect(lines).toContain('A coordinator closed a street report.');
  });
});
