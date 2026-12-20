import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../amplify/functions/operations/memoryStore';
import { seedDemo } from '../amplify/functions/operations/core';
import { alertTexts, fetchLows, issueAlert, refreshTemperatures, scheduledColdCheck, summarise } from '../amplify/functions/operations/m3';
import type { Ctx, Notifier } from '../amplify/functions/operations/common';
import { alertIdsInForce, alertInForce, tonightLow } from '../shared/forecast';
import { priorityOf } from '../shared/priority';
import { voiceParts } from '../shared/voice';
import { suggestRuns } from '../shared/domain';
import type { NeedRow, ShelterRow } from '../shared/domain';

const admin: Ctx = { userId: 'admin-sub', username: 'admin', displayName: 'Test', groups: ['ADMIN'] };
const sent: { to: string; subject: string }[] = [];
const notifier: Notifier = {
  notify: async (to, subject) => void sent.push({ to, subject }),
  broadcast: async (to, subject) => void sent.push({ to, subject }),
};
let store: MemoryStore;

beforeEach(async () => {
  store = new MemoryStore();
  sent.length = 0;
  await seedDemo(store, admin);
});

describe('fair, cold-first priority', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  it('a colder shelter ranks above a warmer one with the same need, and says why', () => {
    const cold = priorityOf({ openQty: 20, minTempTonight: 4, lastDeliveredAt: '2026-12-19T12:00:00Z' }, now);
    const mild = priorityOf({ openQty: 20, minTempTonight: 14, lastDeliveredAt: '2026-12-19T12:00:00Z' }, now);
    expect(cold.score).toBeGreaterThan(mild.score);
    expect(cold.reasons).toContain('Cold night 4°C');
    expect(mild.reasons.join()).not.toMatch(/Cold night/);
  });
  it('waiting longer breaks a tie', () => {
    const waited = priorityOf({ openQty: 10, lastDeliveredAt: '2026-12-15T12:00:00Z' }, now);
    const recent = priorityOf({ openQty: 10, lastDeliveredAt: '2026-12-20T08:00:00Z' }, now);
    expect(waited.score).toBeGreaterThan(recent.score);
    expect(waited.reasons).toContain('No delivery in 5 days');
  });
  it('drives the run suggestions order', () => {
    const shelters: ShelterRow[] = [
      { id: 'warm', name: 'Warm', lat: 28.6, lng: 77.2, approved: true, minTempTonight: 15, lastDeliveredAt: '2026-12-20T08:00:00Z' },
      { id: 'cold', name: 'Cold', lat: 28.61, lng: 77.21, approved: true, minTempTonight: 3, lastDeliveredAt: '2026-12-20T08:00:00Z' },
    ];
    const needs: NeedRow[] = ['warm', 'cold'].map((s) => ({ id: `${s}#BLANKET`, shelterId: s, category: 'BLANKET', needed: 10, pledged: 0, received: 0, openQty: 10 }));
    const stock = [{ id: 'p#BLANKET', pointId: 'p', category: 'BLANKET', quantity: 100 }];
    const s = suggestRuns([{ id: 'p', name: 'P', lat: 28.6, lng: 77.2 }], shelters, stock, needs, undefined, 10, (n, sh) =>
      priorityOf({ openQty: n.openQty, minTempTonight: sh.minTempTonight, lastDeliveredAt: sh.lastDeliveredAt }, now),
    );
    expect(s.map((x) => x.shelterId)).toEqual(['cold', 'warm']);
    expect(s[0].reasons[0]).toBe('Cold night 3°C');
  });
});

describe('cold check and alert', () => {
  it('reads tomorrow\'s daily minimum as tonight\'s low, for every shelter in one request', async () => {
    let calledUrl = '';
    const fake = async (url: string) => {
      calledUrl = url;
      return { ok: true, json: async () => [1, 2].map((i) => ({ daily: { temperature_2m_min: [9, 4 + i, 7] } })) };
    };
    const lows = await fetchLows([{ lat: 28.6, lng: 77.2 }, { lat: 28.7, lng: 77.1 }], fake);
    expect(calledUrl).toMatch(/latitude=28\.600,28\.700/);
    expect(lows).toEqual([{ tonight: 5, nextNight: 7 }, { tonight: 6, nextNight: 7 }]);
  });

  it('no alert on a mild night', async () => {
    await refreshTemperatures(store, undefined, 14);
    const r = await issueAlert(store, notifier);
    expect(r.message).toMatch(/no alert was sent/);
    expect(sent).toHaveLength(0);
  });

  it('a cold night sends one alert a day, in English and Hindi, with the angithi line', async () => {
    await refreshTemperatures(store, undefined, 4);
    const r = await issueAlert(store, notifier);
    expect(r.ok).toBe(true);
    const alerts = await store.scan('ColdAlert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textEn).toMatch(/4°C/);
    expect(alerts[0].textEn).toMatch(/angithi/);
    expect(alerts[0].textHi).toMatch(/अंगीठी/);
    expect(sent.map((s) => s.to).sort()).toEqual(['ROLE_SHELTER', 'ROLE_VOLUNTEER']);
    // A second run the same day does not resend.
    expect((await issueAlert(store, notifier)).message).toMatch(/already sent/);
    expect(sent).toHaveLength(2);
  });

  it('the hourly job only sends the alert on the 6 pm IST run', async () => {
    const fake = async () => ({ ok: true, json: async () => Array.from({ length: 5 }, () => ({ daily: { temperature_2m_min: [6, 5, 6] } })) });
    const at5pm = new Date('2026-12-20T11:45:00Z'); // 17:15 IST
    expect((await scheduledColdCheck(store, notifier, at5pm, fake)).alert).toBeNull();
    const at6pm = new Date('2026-12-20T12:45:00Z'); // 18:15 IST
    expect((await scheduledColdCheck(store, notifier, at6pm, fake)).alert).toMatch(/alert sent/);
  });

  it('summary counts only cold, verified shelters', () => {
    const s = summarise(
      [
        { id: 'a', name: 'A', area: 'X', approved: true, minTempTonight: 5, bedsFree: 3 },
        { id: 'b', name: 'B', area: 'Y', approved: true, minTempTonight: 12, bedsFree: 9 },
        { id: 'c', name: 'C', area: 'Z', approved: false, minTempTonight: 2, bedsFree: 9 },
      ],
      [{ id: 'n', shelterId: 'a', openQty: 30 }],
    )!;
    expect(s).toMatchObject({ coldest: 5, coldArea: 'X', sheltersShort: 1, itemsNeeded: 30, bedsFree: 3, coldShelters: 1 });
    expect(alertTexts(s).hi).toMatch(/30 कंबल/);
  });
});

describe('which night the banner means', () => {
  const ist = (s: string) => new Date(`${s}+05:30`);
  const alerts = ['2026-12-13', '2026-12-19', '2026-12-20'].map((id) => ({ id }));

  it('shows last night\'s alert until 9 am, then drops it', () => {
    const old = alerts.slice(0, 2);
    expect(alertInForce(old, ist('2026-12-20T08:59:00'))?.id).toBe('2026-12-19');
    expect(alertInForce(old, ist('2026-12-20T09:00:00'))).toBeNull();
  });
  it('prefers today\'s alert, also just after midnight', () => {
    expect(alertInForce(alerts, ist('2026-12-20T18:30:00'))?.id).toBe('2026-12-20');
    expect(alertInForce(alerts, ist('2026-12-20T01:00:00'))?.id).toBe('2026-12-20');
  });
  it('never shows an alert from an earlier week', () => {
    expect(alertInForce(alerts.slice(0, 1), ist('2026-12-20T20:00:00'))).toBeNull();
  });
  it('uses the India date, not the visitor\'s or the UTC date', () => {
    expect(alertIdsInForce(new Date('2026-12-19T20:00:00Z'))).toEqual(['2026-12-20', '2026-12-19']); // 01:30 IST
  });
  it('before 9 am tonight\'s low is this morning\'s; after that, the coming one', () => {
    expect(tonightLow([7, 9, 12], ist('2026-12-20T03:00:00'))).toBe(7);
    expect(tonightLow([7, 9, 12], ist('2026-12-20T18:00:00'))).toBe(9);
    expect(tonightLow([], ist('2026-12-20T18:00:00'))).toBeNull();
  });
});

describe('what the voice says', () => {
  const voiceText = (...args: Parameters<typeof voiceParts>) => voiceParts(...args).join(' ');
  const alert = { area: 'Kashmere Gate', temp: 5, itemsNeeded: 232, bedsFree: 1 };
  it('names the place and the temperature, in both languages', () => {
    const here = { place: 'Jamshedpur', temp: 8.4 };
    expect(voiceText('en', { here })).toMatch(/cold night in Jamshedpur.* 8\.4 degrees/);
    expect(voiceText('hi', { here })).toMatch(/Jamshedpur में .*8\.4 डिग्री/);
  });
  it('reads the alert out, with its area in Hindi', () => {
    expect(voiceText('en', { alert })).toMatch(/bitterly cold in Kashmere Gate.* 5 degrees.* 232 blankets.* 1 bed is free/);
    expect(voiceText('hi', { alert })).toMatch(/कश्मीरी गेट में .*5 डिग्री.*232 कंबल/);
  });
  it('starts with your place, then says where the alert is', () => {
    expect(voiceText('en', { here: { place: 'Jamshedpur', temp: 12.4 }, alert })).toMatch(/Jamshedpur tonight, around 12\.4 degrees.*no cold alert there.*cold alert in Kashmere Gate/);
  });
  it('gives the angithi warning on every cold night, and not on a mild one', () => {
    for (const lang of ['en', 'hi'] as const) {
      expect(voiceText(lang, { alert })).toMatch(/angithi|अंगीठी/);
      expect(voiceText(lang, { here: { place: 'Leh', temp: -11 } })).toMatch(/(minus|माइनस) 11.*(angithi|अंगीठी)/);
      expect(voiceText(lang, { here: { place: 'Chennai', temp: 22 } })).not.toMatch(/angithi|अंगीठी/);
    }
  });
});
