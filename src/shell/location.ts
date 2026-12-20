// One way to ask where someone is, used by every "my location" button.
// Computers often report "unavailable" first and find the position a moment
// later (macOS: kCLErrorLocationUnknown), so wait for that instead of giving up.
//
// Accuracy: a laptop without GPS often answers first with a rough guess from
// its internet connection, which can be a whole city (or 200+ km) off. So we
// ask for the precise position, keep listening for a few seconds, and use the
// best fix we got. Each answer says how far off it may be, so screens can
// warn and ask for a map click instead of trusting a rough guess.

import { haversineKm } from '../../shared/domain';

/** Browser error codes: 1 = refused, 2 = unavailable, 3 = took too long. */
export type LocationErrorCode = 1 | 2 | 3;

/** A fix this close is good enough to use at once (metres). */
export const GOOD_ENOUGH_M = 100;
/** Beyond this the position is only a rough guess: ask for a map click (metres). */
export const ROUGH_M = 2_000;

/** "about 230 km" / "about 800 m": how far off a fix may be. */
export function howFarOff(accuracyM: number): string {
  return accuracyM >= 1_000 ? `about ${Math.round(accuracyM / 1_000)} km` : `about ${Math.round(accuracyM / 10) * 10} m`;
}

/** A warning for a rough fix, or null when it is fine. */
export function roughWarning(accuracyM: number | null | undefined): string | null {
  if (accuracyM == null || accuracyM <= ROUGH_M) return null;
  return `This device only knows roughly where you are (up to ${howFarOff(accuracyM)} off). Click the map to set the exact spot.`;
}

/**
 * Calls `ok` (with the best position and how far off it may be, in metres)
 * or `fail`, once. Returns a function that cancels the request.
 */
export function findLocation(
  ok: (at: { lat: number; lng: number }, accuracyM: number | null) => void,
  fail: (code: LocationErrorCode) => void,
  { maxAgeMs = 0, waitMs = 10_000, settleMs = 6_000 } = {},
): () => void {
  const geo = navigator.geolocation;
  if (!geo) {
    fail(2);
    return () => {};
  }
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let best: { lat: number; lng: number; acc: number | null } | null = null;
  let done = false;
  const stop = () => {
    done = true;
    clearTimeout(giveUp);
    clearTimeout(settle);
    geo.clearWatch(watch);
  };
  const finish = () => {
    if (done || !best) return;
    stop();
    ok({ lat: best.lat, lng: best.lng }, best.acc);
  };
  const end = (code: LocationErrorCode) => {
    if (done) return;
    // Something was found before the error: use it rather than nothing.
    if (best) return finish();
    stop();
    fail(code);
  };
  const watch = geo.watchPosition(
    (pos) => {
      if (done) return;
      const acc = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
      if (!best || (acc !== null && (best.acc === null || acc < best.acc))) {
        best = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc };
      }
      // Precise enough (or the browser doesn't say): done.
      if (acc === null || acc <= GOOD_ENOUGH_M) return finish();
      // A rough first guess: listen a little longer for a better one.
      settle ??= setTimeout(finish, settleMs);
    },
    (e) => {
      if (done) return;
      if (e.code !== 2) return end(e.code === 1 ? 1 : 3);
      giveUp ??= setTimeout(() => end(2), waitMs);
    },
    // Ask for GPS / Wi-Fi positioning, never an old cached fix. The browser
    // starts the timeout only after the person answers its prompt.
    { enableHighAccuracy: true, timeout: waitMs + settleMs, maximumAge: maxAgeMs },
  );
  return stop;
}

/** Best-effort short place name for coordinates via BigDataCloud (CORS-enabled, no key). */
export async function reversePlace(lat: number, lng: number, lang = 'en'): Promise<string | null> {
  try {
    const url =
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}` +
      `&localityLanguage=${encodeURIComponent(lang)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      locality?: string;
      city?: string;
      principalSubdivision?: string;
    };
    const local = data.locality?.trim();
    const city = data.city?.trim() || data.principalSubdivision?.trim();
    if (local && city && local !== city) return `${local}, ${city}`;
    return local || city || null;
  } catch {
    return null;
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Partial<Record<'name' | 'street' | 'district' | 'city' | 'county' | 'state' | 'country' | 'osm_key' | 'osm_value' | 'type', string>>;
}

/** Asks Photon (OSM, CORS-enabled, no key). Throws when it does not answer. */
async function photon(query: Record<string, string>): Promise<PhotonFeature[]> {
  const res = await fetch(`https://photon.komoot.io/api/?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error(`Place search: ${res.status}`);
  return ((await res.json()) as { features?: PhotonFeature[] }).features ?? [];
}

/** Forward geocode (place/address -> coordinates). */
export async function searchPlaces(query: string): Promise<{ label: string; lat: number; lng: number }[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    return (await photon({ q, limit: '5' }))
      .map((f) => {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) return null;
        const p = f.properties ?? {};
        const label = [p.name, p.street, p.city, p.state, p.country].filter(Boolean).join(', ');
        if (!label) return null;
        return { label, lat: coords[1], lng: coords[0] };
      })
      .filter((x): x is { label: string; lat: number; lng: number } => !!x);
  } catch {
    return [];
  }
}

export interface Place { name: string; detail: string; lat: number; lng: number }

/** Towns, suburbs and villages, as opposed to one building or street. */
const AREA_TYPES = ['city', 'district', 'locality', 'county'];
/** Nobody searches for their area by these, and they crowd out real places. */
const SKIP = ['shop', 'craft', 'office', 'restaurant', 'fast_food', 'food_court', 'cafe', 'bus_stop', 'platform', 'stop'];

/** One place listed twice (the city and its station), or two that would read the same. */
export const samePlace = (a: Place, b: Place) =>
  a.name.toLowerCase() === b.name.toLowerCase() && (a.detail === b.detail || haversineKm(a, b) < 25);

/** What the service sent, without the things nobody looks for here. `area`: a town or suburb, not one building. */
function toPlaces(features: PhotonFeature[]): (Place & { area: boolean })[] {
  return features.flatMap(({ geometry, properties: p = {} }) => {
    const [lng, lat] = geometry?.coordinates ?? [];
    if (!p.name || typeof lat !== 'number' || typeof lng !== 'number') return [];
    if (SKIP.includes(p.osm_key ?? '') || SKIP.includes(p.osm_value ?? '')) return [];
    const detail = [...new Set([p.district, p.city ?? p.county, p.state])].filter((x) => x && !x.startsWith(p.name!)).join(', ');
    return [{ name: p.name, detail, lat, lng, area: AREA_TYPES.includes(p.type ?? '') }];
  });
}

/** The map data has these under their full names, so a search for the short one finds next to nothing. */
const SHORT_NAMES: Record<string, string> = {
  nit: 'National Institute of Technology',
  iit: 'Indian Institute of Technology',
  iiit: 'Indian Institute of Information Technology',
  iim: 'Indian Institute of Management',
  aiims: 'All India Institute of Medical Sciences',
};
const inFull = (q: string) => q.replace(/[a-z]+/gi, (word) => SHORT_NAMES[word.toLowerCase()] ?? word);

/** "hostel k nit jamshedpur", "gate 2, karol bagh", "school in rohini" → the thing, and the place it is in. */
function thingInPlace(q: string): [thing: string, place: string] | null {
  const said = /^(.{2,}?)(?:\s*,\s*|\s+(?:in|at|near)\s+)(.{3,})$/i.exec(q);
  if (said) return [said[1], said[2]];
  const words = q.split(/\s+/);
  const at = words.findIndex((w) => w.toLowerCase() in SHORT_NAMES);
  return at > 0 ? [words.slice(0, at).join(' '), words.slice(at).join(' ')] : null;
}
/** How far around the place to look, in degrees: about 3 km. */
const AROUND = 0.03;

/** With fewer answers than this, also look for the town in what they typed. */
const FEW = 3;

/**
 * Places in India for a half-typed name, best match first and near `near`
 * when several fit. Throws when the service does not answer. It is free and
 * refuses quick bursts, so wait for a pause in typing before calling it.
 */
export async function suggestPlaces(text: string, near: { lat: number; lng: number }): Promise<Place[]> {
  const q = text.trim();
  // `near` is only a hint of where to look first, so about 10 km precision is plenty.
  const ask = (name: string, more: Record<string, string> = {}) =>
    photon({ q: name, limit: '15', lang: 'en', countrycode: 'IN', lat: near.lat.toFixed(1), lon: near.lng.toFixed(1), ...more });

  // Something in a place: find the place, then look only around it.
  const inside = thingInPlace(q);
  if (inside) {
    const [thing, where] = inside;
    const place = toPlaces(await ask(inFull(where)))[0];
    if (place) {
      const box = [place.lng - AROUND, place.lat - AROUND, place.lng + AROUND, place.lat + AROUND].map((n) => n.toFixed(3)).join();
      const around = (name: string) => ask(name, { bbox: box, lat: place.lat.toFixed(3), lon: place.lng.toFixed(3) }).then(toPlaces).catch(() => []);
      // Not every building is on the map, so for "hostel m" also get the other hostels.
      const kind = thing.split(/\s+/).slice(0, -1).join(' ');
      const things = (await Promise.all([around(thing), kind.length > 2 ? around(kind) : []])).flat().filter((x, i, all) => all.findIndex((y) => samePlace(x, y)) === i);
      const exact = things.filter((x) => x.name.toLowerCase().startsWith(thing.toLowerCase()));
      const others = things.filter((x) => !exact.includes(x)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      // The place itself comes before the near misses: pick it and move the pin.
      return [...exact, place, ...others].slice(0, 14).map(({ name, detail, lat, lng }) => ({ name, detail, lat, lng }));
    }
  }

  const found: (Place & { rank: number })[] = [];
  const add = (features: PhotonFeature[], asked: string, townOnly = false) => {
    for (const { area, ...p } of toPlaces(features)) {
      const [name, typed] = [p.name.toLowerCase(), asked.toLowerCase()];
      if (townOnly && !name.startsWith(typed)) continue;
      // "sakchi jamshedpur" is Sakchi, with its town added.
      const starts = name.startsWith(typed) || typed.startsWith(`${name} `);
      found.push({ ...p, rank: (townOnly ? 4 : starts ? 0 : 2) + (area ? 0 : 1) });
    }
  };
  const best = () =>
    [...found]
      .sort((a, b) => a.rank - b.rank)
      .filter((x, i, all) => all.findIndex((y) => samePlace(x, y)) === i)
      .slice(0, 6)
      .map(({ name, detail, lat, lng }) => ({ name, detail, lat, lng }));

  const full = inFull(q);
  const [asTyped, spelledOut] = await Promise.all([ask(q), full === q ? [] : ask(full).catch(() => [])]);
  // The college itself first, then the roads and gates named after it.
  add(spelledOut, full);
  add(spelledOut.length ? asTyped.filter((f) => f.properties?.osm_key !== 'junction') : asTyped, q);

  // "nit jamshedpur" → also Jamshedpur itself, so they can pick the town and move the pin.
  const town = q.split(/\s+/).slice(1).join(' ');
  if (best().length < FEW && town.length >= 4) add(await ask(town).catch(() => []), town, true);
  return best();
}

/**
 * Tells `onState` whether this site may use location, now and whenever it
 * changes, without asking the person. Older browsers: never called.
 */
export function watchLocationPermission(onState: (state: PermissionState) => void): () => void {
  let status: PermissionStatus | undefined;
  let live = true;
  const tell = () => {
    if (live && status) onState(status.state);
  };
  navigator.permissions
    ?.query({ name: 'geolocation' })
    .then((s) => {
      status = s;
      s.addEventListener('change', tell);
      tell();
    })
    .catch(() => {
      /* not supported: the button still works */
    });
  return () => {
    live = false;
    status?.removeEventListener('change', tell);
  };
}
