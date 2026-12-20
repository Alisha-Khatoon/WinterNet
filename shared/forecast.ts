// M3: the forecast and "which night is it" rules, shared by the hourly job
// (backend) and the cold banner (frontend) so both ask the same service.

export type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Ask Open-Meteo (free, no key) for each place's daily minimum temperatures:
 * today, tomorrow, the day after (India dates). One request for all places.
 */
export async function fetchDailyLows(points: { lat: number; lng: number }[], fetcher: Fetcher = fetch): Promise<(number | null)[][]> {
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
  return list.map((x) => x.daily?.temperature_2m_min ?? []);
}

const inIndia = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000);

/** Today's date in India, used as the id of the day's alert. */
export const istDate = (d = new Date()) => inIndia(d).toISOString().slice(0, 10);
export const istHour = (d = new Date()) => inIndia(d).getUTCHours();

/** Until this hour (India time) we are still in last night: its low comes around dawn. */
export const NIGHT_ENDS_HOUR = 9;
const stillLastNight = (at: Date) => istHour(at) < NIGHT_ENDS_HOUR;

/** The low of the night someone means by "tonight". Null if the forecast has no value. */
export const tonightLow = (dailyLows: (number | null)[], at = new Date()) => dailyLows.at(stillLastNight(at) ? 0 : 1) ?? null;

/** Ids of the alerts that can still be in force, best first. An alert's id is its India date. */
export function alertIdsInForce(at = new Date()): string[] {
  const today = istDate(at);
  return stillLastNight(at) ? [today, istDate(new Date(at.getTime() - 86_400_000))] : [today];
}

/**
 * The alert in force now, never an old one. A coordinator's demo alert
 * (id `sim-<date>`, saved by "Simulate a cold night") counts too, but a real
 * alert for the same night always wins.
 */
export function alertInForce<T extends { id: string }>(alerts: T[], at = new Date()): T | null {
  for (const id of alertIdsInForce(at)) {
    const a = alerts.find((x) => x.id === id) ?? alerts.find((x) => x.id === `sim-${id}`);
    if (a) return a;
  }
  return null;
}
