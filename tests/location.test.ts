import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hereArea, readArea, readChoice, saveChoice } from '../src/modules/m3/areas';
import { findLocation, roughWarning, watchLocationPermission } from '../src/shell/location';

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
});
