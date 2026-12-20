// M3 Cold-night command: hourly temperatures for every shelter, the 6 pm
// cold-night alert (English + Hindi, with the angithi safety line), and the
// voice on the cold card (Amazon Polly), in both languages.
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import type { Engine, VoiceId } from '@aws-sdk/client-polly';
import { areaInHindi } from '../../../shared/areas';
import { fetchDailyLows, istDate, istHour } from '../../../shared/forecast';
import type { Fetcher } from '../../../shared/forecast';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { SAFETY_EN, SAFETY_HI } from '../../../shared/safety';
import { voiceParts } from '../../../shared/voice';
import type { Lang } from '../../../shared/voice';
import { UserError, actor, meta, now, requireRole, result, signedIn } from './common';
import type { ChangeResult, Deps, HandlerMap, Notifier } from './common';
import type { Item, Store } from './store';

// ------------------------------------------------------- temperatures ---

/**
 * Every shelter's lows in one request. The coming night's low is tomorrow's
 * daily minimum (it happens around dawn); the night after is the day after's.
 */
export async function fetchLows(points: { lat: number; lng: number }[], fetcher?: Fetcher) {
  return (await fetchDailyLows(points, fetcher)).map((mins) => ({ tonight: mins.at(1) ?? null, nextNight: mins.at(2) ?? null }));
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
    `${SAFETY_EN} If you see someone sleeping out in the cold, report it in WinterNet. In an emergency call 112.`;
  const hi =
    `ठंड की चेतावनी: आज रात ${areaInHindi(a.coldArea)} के पास तापमान ${a.coldest} डिग्री सेल्सियस तक गिर सकता है। ` +
    `${a.sheltersShort} शेल्टरों को अभी ${a.itemsNeeded} कंबल और गर्म कपड़े चाहिए, और ${a.bedsFree} बिस्तर खाली हैं। ` +
    `${SAFETY_HI} किसी को ठंड में बाहर सोते देखें तो विंटरनेट पर रिपोर्ट करें। आपात स्थिति में 112 पर कॉल करें।`;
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
  await notifier.broadcast('ROLE_VOLUNTEER', `WinterNet: cold night ${s.coldest}°C`, `${en}\n\n${hi}`);
  await notifier.broadcast('ROLE_SHELTER', `WinterNet: cold night ${s.coldest}°C`, `${en}\n\n${hi}`);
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
/** The most human (generative) voices are not in Mumbai yet; Singapore is the closest region that has them. */
const natural = new PollyClient({ region: 'ap-southeast-1' });

async function speak(text: string, lang: Lang): Promise<Uint8Array> {
  const say = (client: PollyClient, Engine: Engine, VoiceId: VoiceId, ms: number) =>
    client
      .send(new SynthesizeSpeechCommand({ Engine, VoiceId, LanguageCode: lang === 'hi' ? 'hi-IN' : 'en-IN', OutputFormat: 'mp3', Text: text }), { abortSignal: AbortSignal.timeout(ms) })
      .then((out) => out.AudioStream!.transformToByteArray());
  // Both voices speak Hindi and Indian English. Kajal (neural) steps in if Kiara cannot.
  return say(natural, 'generative', 'Kiara', 9_000).catch((e) => {
    console.warn('Generative voice failed, using the neural one', e);
    return say(polly, 'neural', 'Kajal', 4_500);
  });
}

/** Recordings made lately, so a second listener hears it at once and for free. */
const recordings = new Map<string, Promise<Uint8Array>>();
const KEEP = 40;
/** Anyone can ask without signing in, so cap what one minute can cost. */
const PER_MINUTE = 30;
let made: number[] = [];

function record(text: string, lang: Lang): Promise<Uint8Array> {
  const known = recordings.get(text);
  if (known) return known;
  made = made.filter((t) => t > Date.now() - 60_000);
  if (made.length >= PER_MINUTE) throw new UserError('Many people are listening. Try again in a minute.');
  made.push(Date.now());
  const recording = speak(text, lang);
  recordings.set(text, recording);
  recording.catch(() => recordings.delete(text));
  if (recordings.size > KEEP) recordings.delete(recordings.keys().next().value!);
  return recording;
}

/**
 * The voice on the cold card, in Hindi or English: the place and temperature
 * the listener sees, the alert in force, or both. The words are put together
 * here (shared/voice.ts), so the public API cannot be made to say anything else.
 */
export async function alertAudio(store: Store, args: { lang?: string | null; alertId?: string | null; place?: string | null; temp?: number | null }) {
  const lang: Lang = args.lang === 'en' ? 'en' : 'hi';
  const place = (args.place ?? '').replace(/[^\p{L}\p{M}\p{N} ,.'’()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const here = place && typeof args.temp === 'number' && Math.abs(args.temp) < 60 ? { place, temp: args.temp } : null;
  const a = args.alertId ? await store.get('ColdAlert', args.alertId) : null;
  const alert = a && typeof a.minTemp === 'number' && a.area ? { area: a.area as string, temp: a.minTemp, itemsNeeded: (a.itemsNeeded as number) ?? 0, bedsFree: (a.bedsFree as number) ?? 0 } : null;
  if (!here && !alert) throw new UserError('Pick your area first');

  // Both parts at the same time, so it starts sooner. MP3s can simply be put one after the other.
  const parts = await Promise.all(voiceParts(lang, { here, alert }).map((text) => record(text, lang)));
  return { mp3Base64: Buffer.concat(parts).toString('base64') };
}

/**
 * A demo cold night: every shelter gets the made-up low (marked simulated)
 * so the run order and chips change, and a marked demo alert is saved for
 * the banner and voice. It emails nobody, and it does not touch the day's
 * real alert, so the 6 pm alert still goes out. The next hourly check puts
 * the real forecast back.
 */
export async function simulateColdNight(store: Store, temp: number): Promise<ChangeResult> {
  const n = await refreshTemperatures(store, undefined, temp);
  const [shelters, needs] = await Promise.all([store.scan('Shelter'), store.scan('Need')]);
  const s = summarise(shelters, needs);
  if (!s) return result('ALERT', true, `Simulated ${temp}°C at ${n} shelters. That is above ${COLD_THRESHOLD_C}°C, so there is no alert to preview. Nothing was sent.`);
  const { en, hi } = alertTexts(s);
  const day = istDate();
  const id = `sim-${day}`;
  await store.transact([
    {
      kind: 'put',
      table: 'ColdAlert',
      item: { id, day, textEn: en, textHi: hi, minTemp: s.coldest, area: s.coldArea, itemsNeeded: s.itemsNeeded, bedsFree: s.bedsFree, simulated: true, ...meta('ColdAlert') },
    },
  ]);
  return result(
    'ALERT',
    true,
    `Demo cold night: ${temp}°C at ${n} shelters. The banner and run order now show it, marked as a demo. No email was sent, and tonight's real alert is unchanged. The next hourly check restores the real forecast.`,
    { refId: id },
  );
}

export const m3Handlers: HandlerMap = {
  // Coordinator buttons. mode:
  //   REFRESH  — fetch the real forecast now; sends nothing (the default)
  //   SIMULATE — demo cold night with simulateTemp; sends nothing
  //   SEND     — fetch the real forecast and send tonight's alert by email now
  runColdCheck: async ({ store, notifier }: Deps, ctx, a: { simulateTemp?: number | null; mode?: string | null }) => {
    const me = signedIn(ctx);
    requireRole(me, 'ADMIN');
    const mode = a.mode ?? (typeof a.simulateTemp === 'number' ? 'SIMULATE' : 'REFRESH');
    if (mode === 'SIMULATE') {
      if (typeof a.simulateTemp !== 'number') throw new UserError('Type a temperature to simulate');
      const r = await simulateColdNight(store, a.simulateTemp);
      return { ...r, activity: `${actor(me)} simulated a ${a.simulateTemp}°C night for the demo. Nothing was sent.` };
    }
    const n = await refreshTemperatures(store);
    if (mode === 'SEND') {
      const r = await issueAlert(store, notifier, true);
      return { ...r, message: `Forecast updated for ${n} shelters. ${r.message}`, activity: `${actor(me)} sent tonight’s alert. ${r.message}` };
    }
    return result('ALERT', true, `Forecast updated for ${n} shelters. No alert was sent.`, { activity: `${actor(me)} refreshed the forecast.` });
  },
  // Public: the front page plays it without sign-in.
  alertAudio: ({ store }: Deps, _ctx, a) => alertAudio(store, a),
};
