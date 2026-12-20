import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { seedDemo } from '../amplify/functions/operations/core';
import { advancePickup, claimPickup } from '../amplify/functions/operations/m1';
import { parseNeeds, publicImpact } from '../amplify/functions/operations/m4';
import type { Ctx, Notifier } from '../amplify/functions/operations/common';
import { keywordParse, timeWords } from '../shared/intake';

const now = new Date('2026-12-20T06:00:00Z'); // 11:30 am IST

describe('WhatsApp message to needs', () => {
  it('keyword fallback reads a typical Hinglish message', () => {
    const r = keywordParse('Bhaiya kal raat tak 40 kambal aur 10 bacchon ki jacket chahiye, 15 topi bhi', now);
    expect(r.items).toEqual([
      { category: 'BLANKET', quantity: 40 },
      { category: 'KIDS_JACKET', quantity: 10 },
      { category: 'SOCKS_CAPS', quantity: 15 },
    ]);
    expect(r.neededBy).toBe('2026-12-21T16:30:00.000Z'); // 10 pm IST tomorrow
  });

  it('"aaj raat" means 10 pm today; no time words means no deadline', () => {
    expect(timeWords('aaj raat 5 sweater', now)).toBe('2026-12-20T16:30:00.000Z');
    expect(timeWords('5 sweater', now)).toBeNull();
  });

  it('uses the AI answer when it is valid, and drops unknown items', async () => {
    const ai = async () => 'Sure! {"items":[{"category":"BLANKET","quantity":40},{"category":"TENT","quantity":2}],"neededBy":"2026-12-21T16:30:00Z","note":"urgent"}';
    const r = await parseNeeds({ text: 'kal 40 kambal, 2 tent' }, ai, now);
    expect(r).toMatchObject({ source: 'AI', items: [{ category: 'BLANKET', quantity: 40 }], note: 'urgent' });
  });

  it('adds up an item the AI listed twice', async () => {
    const ai = async () => '{"items":[{"category":"BLANKET","quantity":10},{"category":"SWEATER","quantity":5},{"category":"BLANKET","quantity":20}]}';
    expect((await parseNeeds({ text: 'x' }, ai, now)).items).toEqual([{ category: 'BLANKET', quantity: 30 }, { category: 'SWEATER', quantity: 5 }]);
  });

  it('falls back to keywords when the AI fails or returns nonsense', async () => {
    const broken = async () => {
      throw new Error('AccessDenied');
    };
    expect((await parseNeeds({ text: '20 blankets tonight' }, broken, now)).source).toBe('KEYWORDS');
    const nonsense = async () => 'I cannot help with that';
    expect((await parseNeeds({ text: '20 blankets tonight' }, nonsense, now)).items).toEqual([{ category: 'BLANKET', quantity: 20 }]);
  });
});

describe('public ledger', () => {
  it('counts only code-confirmed deliveries, with no personal data', async () => {
    const store = new MemoryStore();
    const admin: Ctx = { userId: 'admin-sub', username: 'admin', displayName: 'Test', groups: ['ADMIN'] };
    const vol: Ctx = { userId: 'v', username: 'v', displayName: 'Test', groups: ['VOLUNTEER'] };
    const n: Notifier = { notify: async () => {}, broadcast: async () => {} };
    await seedDemo(store, admin);
    const a = await claimPickup(store, n, vol, { pointId: 'demo-pt-cp', needId: 'demo-sh-kashmere#BLANKET', quantity: 10 });
    await claimPickup(store, n, vol, { pointId: 'demo-pt-lajpat', needId: 'demo-sh-aiims#BLANKET', quantity: 5 }); // never delivered
    const c = (await store.get('RunCode', a.refId!))!;
    await advancePickup(store, vol, { pickupId: a.refId!, action: 'PICKED_UP', code: c.pickupCode as string });
    await advancePickup(store, vol, { pickupId: a.refId!, action: 'DELIVERED', code: c.dropCode as string, acceptedQty: 9, rejectedQty: 1 });

    const impact = await publicImpact(store);
    expect(impact).toMatchObject({ confirmedItems: 9, confirmedRuns: 1, rejectedItems: 1 });
    expect(impact.byArea).toEqual([{ label: 'Kashmere Gate', count: 9 }]);
    expect(JSON.stringify(impact)).not.toMatch(/volunteer|address|demo \)/i);
  });
});
