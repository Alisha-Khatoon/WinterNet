import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hereArea, matchAreas, pickedArea, readArea, readChoice, saveChoice } from '../src/modules/m3/areas';
import { findLocation, roughWarning, suggestPlaces, watchLocationPermission } from '../src/shell/location';

type Ok = (p: { coords: { latitude: number; longitude: number; accuracy?: number } }) => void;
let found: Ok;
let failed: (e: { code: number }) => void;
let options: PositionOptions | undefined;
const clearWatch = vi.fn();
const ok = vi.fn();
const fail = vi.fn();
const here = { coords: { latitude: 28.7, longitude: 77.1 } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  const watchPosition = (a: Ok, b: typeof failed, o?: PositionOptions) => {
    found = a;
    failed = b;
    options = o;
    return 7;
  };
  vi.stubGlobal('navigator', { geolocation: { watchPosition, clearWatch } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('findLocation', () => {
  it('waits through "unavailable" and uses the position that follows', () => {
    findLocation(ok, fail);
    failed({ code: 2 });
    failed({ code: 2 });
    vi.advanceTimersByTime(5_000);
    found(here);
    vi.advanceTimersByTime(60_000);
    expect(ok).toHaveBeenCalledExactlyOnceWith({ lat: 28.7, lng: 77.1 }, null);
    expect(fail).not.toHaveBeenCalled();
    expect(clearWatch).toHaveBeenCalledWith(7);
  });
  it('gives up once if the device never finds it, however often it retries', () => {
    findLocation(ok, fail);
    for (let i = 0; i < 11; i++) {
      failed({ code: 2 });
      vi.advanceTimersByTime(1_000);
    }
    expect(fail).toHaveBeenCalledExactlyOnceWith(2);
    expect(clearWatch).toHaveBeenCalledOnce();
  });
  it('stops at once when the person refuses', () => {
    findLocation(ok, fail);
    failed({ code: 1 });
    expect(fail).toHaveBeenCalledExactlyOnceWith(1);
  });
  it('asks for the precise position, never a cached one', () => {
    findLocation(ok, fail);
    expect(options).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  });
  it('does not trust a rough first guess: waits for a better fix and uses that', () => {
    findLocation(ok, fail);
    found({ coords: { latitude: 26.9, longitude: 75.8, accuracy: 231_000 } }); // a city 231 km away, from the internet connection
    expect(ok).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    found({ coords: { latitude: 28.7, longitude: 77.1, accuracy: 25 } }); // then Wi-Fi/GPS
    expect(ok).toHaveBeenCalledExactlyOnceWith({ lat: 28.7, lng: 77.1 }, 25);
  });
  it('if only rough guesses come, uses the best one and says how rough', () => {
    findLocation(ok, fail);
    found({ coords: { latitude: 26.9, longitude: 75.8, accuracy: 231_000 } });
    found({ coords: { latitude: 28.5, longitude: 77.0, accuracy: 15_000 } });
    vi.advanceTimersByTime(6_000);
    expect(ok).toHaveBeenCalledExactlyOnceWith({ lat: 28.5, lng: 77.0 }, 15_000);
    expect(roughWarning(15_000)).toMatch(/about 15 km/);
    expect(roughWarning(40)).toBeNull();
  });
  it('says nothing after it is cancelled', () => {
    const cancel = findLocation(ok, fail);
    failed({ code: 2 });
    cancel();
    found(here);
    vi.advanceTimersByTime(60_000);
    expect(ok).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });
});

describe('watchLocationPermission', () => {
  it('reports the state now and on every change, until stopped', async () => {
    const status = Object.assign(new EventTarget(), { state: 'prompt' });
    vi.stubGlobal('navigator', { permissions: { query: async () => status } });
    const seen: string[] = [];
    const stop = watchLocationPermission((s) => seen.push(s));
    await vi.advanceTimersByTimeAsync(0);
    status.state = 'granted';
    status.dispatchEvent(new Event('change'));
    stop();
    status.state = 'denied';
    status.dispatchEvent(new Event('change'));
    expect(seen).toEqual(['prompt', 'granted']);
  });
  it('stays quiet in browsers without it', () => {
    vi.stubGlobal('navigator', {});
    expect(() => watchLocationPermission(() => {})()).not.toThrow();
  });
});

describe('what the banner remembers', () => {
  it('remembers that location was used, but never where', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    expect(readChoice()).toBeNull();
    saveChoice(hereArea(28.70413, 77.10249));
    expect([...stored.values()]).toEqual(['here']);
    expect(readArea().id).toBe('central');
    expect(hereArea(28.70413, 77.10249)).toMatchObject({ lat: 28.7, lng: 77.1 });
  });
  it('remembers a place picked from the search, and areas saved before', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    saveChoice(pickedArea({ name: 'Shimla', detail: 'Himachal Pradesh', lat: 31.10417, lng: 77.17097 }));
    expect(readArea()).toEqual({ id: 'place', en: 'Shimla', hi: 'Shimla', lat: 31.1, lng: 77.17 });
    stored.set('winternet.area', 'faridabad');
    expect(readArea().en).toBe('Faridabad');
    for (const bad of ['{', '{"en":"X"}', 'nowhere']) {
      stored.set('winternet.area', bad);
      expect(readArea().id).toBe('central');
    }
  });
});

describe('search suggestions', () => {
  const near = { lat: 28.6315, lng: 77.2167 };
  const place = (name: string, lat: number, lng: number, more: Record<string, string> = {}) => ({ geometry: { coordinates: [lng, lat] }, properties: { name, state: 'Delhi', type: 'house', ...more } });
  const answer = (features: unknown[], ok = true) => {
    const fetch = vi.fn(async (_url: string) => ({ ok, status: ok ? 200 : 503, json: async () => ({ features }) }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('puts areas first, lists a place once and leaves out shops', async () => {
    const fetch = answer([
      place('Karol Bagh', 28.644, 77.188, { osm_value: 'station', district: 'Karol Bagh' }),
      place('Karol Sweets', 28.65, 77.19, { osm_key: 'shop' }),
      place('Hotel Karol', 28.65, 77.19, { osm_value: 'hotel' }),
      place('Karol Bagh', 28.652, 77.19, { type: 'district', county: 'Central Delhi' }),
      { properties: { name: 'No position' } },
    ]);
    expect(await suggestPlaces(' karol ', near)).toEqual([
      { name: 'Karol Bagh', detail: 'Central Delhi, Delhi', lat: 28.652, lng: 77.19 },
      { name: 'Hotel Karol', detail: 'Delhi', lat: 28.65, lng: 77.19 },
    ]);
    const sent = new URL(fetch.mock.calls[0][0]).searchParams;
    expect([sent.get('q'), sent.get('countrycode'), sent.get('lat'), sent.get('lon')]).toEqual(['karol', 'IN', '28.6', '77.2']);
  });
  it('keeps places with the same name apart only when you can tell which is which', async () => {
    answer([place('Rampur', 28.8, 79.03, { type: 'city' }), place('Rampur', 28.1, 78.2, { type: 'city' })]);
    expect(await suggestPlaces('rampur', near)).toHaveLength(1); // both would read "Rampur, Delhi"
    answer([place('Rampur', 28.8, 79.03, { type: 'city' }), place('Rampur', 28.1, 78.2, { type: 'city', state: 'Uttar Pradesh' })]);
    expect((await suggestPlaces('rampur', near)).map((p) => p.detail)).toEqual(['Delhi', 'Uttar Pradesh']);
  });
  it('spells out short names and adds the town when little is found', async () => {
    const known: Record<string, unknown[]> = {
      'nit jamshedpur': [place('NIT Jamshedour', 22.78, 86.15, { osm_key: 'junction' })],
      'National Institute of Technology jamshedpur': [place('National Institute of Technology Jamshedpur', 22.78, 86.14)],
      jamshedpur: [place('Tatanagar', 22.77, 86.2), place('Jamshedpur', 22.8, 86.2, { type: 'city' })],
    };
    const fetch = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => ({ features: known[new URL(url).searchParams.get('q')!] }) }));
    vi.stubGlobal('fetch', fetch);
    expect((await suggestPlaces('nit jamshedpur', near)).map((p) => p.name)).toEqual(['National Institute of Technology Jamshedpur', 'Jamshedpur']);
  });
  it('looks for a building only around the place it is in', async () => {
    const campus = place('National Institute of Technology Jamshedpur', 22.777, 86.144);
    const known: Record<string, unknown[]> = {
      'National Institute of Technology jamshedpur': [campus],
      hostel: [place('Hostel K', 22.78, 86.14), place('Hostel 10', 22.779, 86.14), place('Hostel 2', 22.778, 86.14)],
      'hostel k': [place('Hostel K', 22.78, 86.14), place('Hostel K Canteen', 22.78, 86.14, { osm_value: 'food_court' })],
    };
    const fetch = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => ({ features: known[new URL(url).searchParams.get('q')!] ?? [] }) }));
    vi.stubGlobal('fetch', fetch);
    const names = async (q: string) => (await suggestPlaces(q, near)).map((p) => p.name);
    expect(await names('hostel k nit jamshedpur')).toEqual(['Hostel K', campus.properties.name, 'Hostel 2', 'Hostel 10']);
    expect(await names('hostel m, nit jamshedpur')).toEqual([campus.properties.name, 'Hostel 2', 'Hostel 10', 'Hostel K']);
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get('bbox')).toBe('86.114,22.747,86.174,22.807');
  });
  it('says when the service does not answer, instead of "nothing found"', async () => {
    answer([], false);
    await expect(suggestPlaces('karol', near)).rejects.toThrow('503');
  });
  it('finds the built-in areas by any word, in English and Hindi', () => {
    expect(matchAreas('gate', false).map((p) => p.name)).toEqual(['Kashmere Gate']);
    expect(matchAreas('नो', true).map((p) => p.name)).toEqual(['नोएडा']);
    expect(matchAreas('  ', false)).toEqual([]);
  });
});
