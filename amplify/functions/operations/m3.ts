// M3 Cold-night command: hourly temperatures for every shelter, the 6 pm
// cold-night alert (English + Hindi, with the angithi safety line), and the
// Hindi voice version read by Amazon Polly.
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { SAFETY_EN, SAFETY_HI } from '../../../shared/safety';
import { meta, now, requireRole, result, signedIn } from './common';
import type { ChangeResult, Deps, HandlerMap, Notifier } from './common';
import type { Item, Store } from './store';

/** Today's date in India, used as the id of the day's alert. */
export const istDate = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const istHour = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600_000).getUTCHours();

// ------------------------------------------------------- temperatures ---

export type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Ask Open-Meteo (free, no key) for daily minimum temperatures at every
 * shelter in one request. The coming night's low is tomorrow's daily
 * minimum (it happens around dawn); the night after is the day after's.
 */
export async function fetchLows(points: { lat: number; lng: number }[], fetcher: Fetcher = fetch) {
  if (!points.length) return [];
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${points.map((p) => p.lat.toFixed(3)).join(',')}` +
    `&longitude=${points.map((p) => p.lng.toFixed(3)).join(',')}` +
    '&daily=temperature_2m_min&timezone=Asia%2FKolkata&forecast_days=3';
  const res = await fetcher(url);
  if (!res.ok) throw new Error('Open-Meteo request failed');
  const body = await res.json();
  const list = (Array.isArray(body) ? body : [body]) as { daily?: { temperature_2m_min?: (number | null)[] } }[];
  return list.map((x) => {
    const mins = x.daily?.temperature_2m_min ?? [];
    return { tonight: mins.at(1) ?? null, nextNight: mins.at(2) ?? null };
  });
}

export async function refreshTemperatures(store: Store, fetcher?: Fetcher, simulateTemp?: number | null) {
  const shelters = await store.scan('Shelter');
  const lows =
    typeof simulateTemp === 'number'
      ? shelters.map(() => ({ tonight: simulateTemp, nextNight: simulateTemp }))
      : await fetchLows(shelters.map((s) => ({ lat: s.lat as number, lng: s.lng as number })), fetcher);
  const t = now();
  for (let i = 0; i < shelters.length; i += 25) {
    await store.transact(
      shelters.slice(i, i + 25).map((s, j) => ({
        kind: 'update' as const,
        table: 'Shelter' as const,
        id: s.id,
        set: {
          minTempTonight: lows.at(i + j)?.tonight ?? null,
          minTempNextNight: lows.at(i + j)?.nextNight ?? null,
          tempSimulated: typeof simulateTemp === 'number',
          tempUpdatedAt: t,
        },
      })),
    );
  }
  return shelters.length;
}

// -------------------------------------------------------------- alert ---

export interface AlertSummary {
  coldest: number;
  coldArea: string;
  sheltersShort: number;
  itemsNeeded: number;
  bedsFree: number;
  coldShelters: number;
}

/** Pure: what tonight's alert should say, from shelters and needs. Null = no cold night. */
export function summarise(shelters: Item[], needs: Item[]): AlertSummary | null {
  const cold = shelters.filter((s) => s.approved && typeof s.minTempTonight === 'number' && (s.minTempTonight as number) <= COLD_THRESHOLD_C);
  if (!cold.length) return null;
  const coldest = cold.reduce((a, b) => ((a.minTempTonight as number) <= (b.minTempTonight as number) ? a : b));
  const openBy = new Map<string, number>();
  for (const n of needs) {
    const open = Math.max(0, (n.openQty as number) ?? 0);
    if (open) openBy.set(n.shelterId as string, (openBy.get(n.shelterId as string) ?? 0) + open);
  }
  return {
    coldest: Math.round(coldest.minTempTonight as number),
    coldArea: (coldest.area as string) || (coldest.name as string),
    sheltersShort: cold.filter((s) => (openBy.get(s.id) ?? 0) > 0).length,
    itemsNeeded: cold.reduce((n, s) => n + (openBy.get(s.id) ?? 0), 0),
    bedsFree: cold.reduce((n, s) => n + ((s.bedsFree as number) ?? 0), 0),
    coldShelters: cold.length,
  };
}

/** Fixed templates written by the team; only the numbers change. */
export function alertTexts(a: AlertSummary) {
  const en =
    `Cold night alert: tonight it may drop to ${a.coldest}°C near ${a.coldArea}. ` +
    `${a.sheltersShort} of ${a.coldShelters} cold-hit shelters still need ${a.itemsNeeded} blankets and warm clothes, and ${a.bedsFree} beds are free. ` +
    `${SAFETY_EN} If you see someone sleeping out in the cold, report it in Blanket Run. In an emergency call 112.`;
  const hi =
    `ठंड की चेतावनी: आज रात ${a.coldArea} के पास तापमान ${a.coldest} डिग्री सेल्सियस तक गिर सकता है। ` +
    `${a.sheltersShort} शेल्टरों को अभी ${a.itemsNeeded} कंबल और गर्म कपड़े चाहिए, और ${a.bedsFree} बिस्तर खाली हैं। ` +
    `${SAFETY_HI} किसी को ठंड में बाहर सोते देखें तो ब्लैंकेट रन पर रिपोर्ट करें। आपात स्थिति में 112 पर कॉल करें।`;
  return { en, hi };
}

/**
 * Build today's alert if tonight is a cold night, save it (one per day) and
 * send it to volunteers and shelters. `force` rebuilds it (admin demo).
 */
export async function issueAlert(store: Store, notifier: Notifier, force = false): Promise<ChangeResult> {
  const id = istDate();
  if (!force && (await store.get('ColdAlert', id))) return result('ALERT', true, 'Today’s alert was already sent.', { refId: id });
  const [shelters, needs] = await Promise.all([store.scan('Shelter'), store.scan('Need')]);
  const s = summarise(shelters, needs);
  if (!s) return result('ALERT', true, `No shelter is expecting ${COLD_THRESHOLD_C}°C or below tonight, so no alert was sent.`);
  const { en, hi } = alertTexts(s);
  const simulated = shelters.some((x) => x.tempSimulated);
  await store.transact([
    {
      kind: 'put',
      table: 'ColdAlert',
      item: { id, day: id, textEn: en, textHi: hi, minTemp: s.coldest, area: s.coldArea, itemsNeeded: s.itemsNeeded, bedsFree: s.bedsFree, simulated, ...meta('ColdAlert') },
    },
  ]);
  await notifier.broadcast('ROLE_VOLUNTEER', `Blanket Run: cold night ${s.coldest}°C`, `${en}\n\n${hi}`);
  await notifier.broadcast('ROLE_SHELTER', `Blanket Run: cold night ${s.coldest}°C`, `${en}\n\n${hi}`);
  return result('ALERT', true, `Cold-night alert sent${simulated ? ' (simulated temperatures)' : ''}: ${s.coldest}°C near ${s.coldArea}.`, { refId: id });
}

/** The scheduled job (amplify/functions/cold-check): hourly temps, alert at 6 pm IST. */
export async function scheduledColdCheck(store: Store, notifier: Notifier, at = new Date(), fetcher?: Fetcher) {
  const count = await refreshTemperatures(store, fetcher);
  const alert = istHour(at) === 18 ? await issueAlert(store, notifier) : null;
  return { updated: count, alert: alert?.message ?? null };
}

// -------------------------------------------------------------- voice ---

const polly = new PollyClient({});

/**
 * Hindi voice version of an alert (Amazon Polly, neural voice Kajal).
 * Made once per alert and cached on the alert row; the audio is not part
 * of the GraphQL model, so listing alerts never ships it.
 */
export async function alertAudio(store: Store, args: { alertId: string }) {
  const a = await store.get('ColdAlert', args.alertId);
  if (!a) return null;
  if (typeof a.audioB64 === 'string') return { alertId: a.id, mp3Base64: a.audioB64 };
  const out = await polly.send(
    new SynthesizeSpeechCommand({ Engine: 'neural', VoiceId: 'Kajal', LanguageCode: 'hi-IN', OutputFormat: 'mp3', Text: a.textHi as string }),
  );
  const bytes = await out.AudioStream!.transformToByteArray();
  const b64 = Buffer.from(bytes).toString('base64');
  await store.transact([{ kind: 'update', table: 'ColdAlert', id: a.id, set: { audioB64: b64 } }]);
  return { alertId: a.id, mp3Base64: b64 };
}

export const m3Handlers: HandlerMap = {
  // Admin button for demos: refresh now (or simulate a temperature) and send the alert.
  runColdCheck: async ({ store, notifier }: Deps, ctx, a: { simulateTemp?: number | null }) => {
    requireRole(signedIn(ctx), 'ADMIN');
    const sim = typeof a.simulateTemp === 'number' ? a.simulateTemp : null;
    const n = await refreshTemperatures(store, undefined, sim);
    const r = await issueAlert(store, notifier, true);
    return { ...r, message: `Updated ${n} shelters${sim !== null ? ` (simulated ${sim}°C)` : ''}. ${r.message}` };
  },
  // Public: the front page plays it without sign-in.
  alertAudio: ({ store }: Deps, _ctx, a) => alertAudio(store, a),
};
