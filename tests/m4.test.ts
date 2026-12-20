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
      { category: 'CAP', quantity: 15 },
    ]);
    expect(r.neededBy).toBe('2026-12-21T16:30:00.000Z'); // 10 pm IST tomorrow
  });

  it('keeps socks and caps apart, and knows the other winter items', () => {
    const read = (text: string) => Object.fromEntries(keywordParse(text, now).items.map((i) => [i.category, i.quantity]));
    expect(read('20 moze, 10 topi aur 5 dastane')).toEqual({ SOCKS: 20, CAP: 10, GLOVES: 5 });
    expect(read('12 shawls, 6 sleeping bags, 3 mufflers, 8 joote')).toEqual({ SHAWL: 12, SLEEPING_BAG: 6, SCARF: 3, SHOES: 8 });
    expect(read('30 kambal, itna hi, 5 aur mat bhejna')).toEqual({ BLANKET: 30 });
  });

  it('understands spoken Hindi: no commas, Hindi letters, numbers as words', () => {
    const read = (text: string) => Object.fromEntries(keywordParse(text, now).items.map((i) => [i.category, i.quantity]));
    expect(read('भैया 30 कंबल और 15 स्वेटर चाहिए आज रात 10 बजे तक')).toEqual({ BLANKET: 30, SWEATER: 15 });
    expect(read('हमें तीस कम्बल बीस मोज़े और दस टोपी दे दो')).toEqual({ BLANKET: 30, SOCKS: 20, CAP: 10 });
    expect(read('आज रात १० बजे तक ५० कंबल भेज दो')).toEqual({ BLANKET: 50 });
    expect(read('बच्चों के लिए जैकेट 12 और दो सौ कंबल')).toEqual({ KIDS_JACKET: 12, BLANKET: 200 });
    expect(read('दो शॉल चाहिए')).toEqual({ SHAWL: 2 });
  });

  it('understands spoken English', () => {
    const read = (text: string) => Object.fromEntries(keywordParse(text, now).items.map((i) => [i.category, i.quantity]));
    expect(read('We need twenty five blankets and ten kids jackets by 9 pm tonight')).toEqual({ BLANKET: 25, KIDS_JACKET: 10 });
    expect(read('Please send blankets 30 sweaters 15 and two hundred socks')).toEqual({ BLANKET: 30, SWEATER: 15, SOCKS: 200 });
    expect(read('No items here, just 5 minutes')).toEqual({});
  });

  it('reads the hour that was said', () => {
    expect(timeWords('aaj raat 8 baje tak', now)).toBe('2026-12-20T14:30:00.000Z');
    expect(timeWords('कल सुबह 9 बजे', now)).toBe('2026-12-21T03:30:00.000Z');
    expect(timeWords('by 9:30 pm', now)).toBe('2026-12-20T16:00:00.000Z');
    expect(timeWords('subah 7 baje', now)).toBe('2026-12-21T01:30:00.000Z'); // 7 am has passed, so tomorrow
    expect(timeWords('by tomorrow morning', now)).toBe('2026-12-21T03:30:00.000Z'); // 9 am
    expect(timeWords('कल सुबह तक चाहिए', now)).toBe('2026-12-21T03:30:00.000Z');
    expect(timeWords('subah tak', now)).toBe('2026-12-21T03:30:00.000Z'); // 9 am has passed, so tomorrow
    expect(timeWords('aaj shaam tak', now)).toBe('2026-12-20T12:30:00.000Z'); // 6 pm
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
