import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hereArea, readArea, readChoice, saveChoice } from '../src/modules/m3/areas';
import { findLocation, watchLocationPermission } from '../src/shell/location';

type Ok = (p: { coords: { latitude: number; longitude: number } }) => void;
let found: Ok;
let failed: (e: { code: number }) => void;
const clearWatch = vi.fn();
const ok = vi.fn();
const fail = vi.fn();
const here = { coords: { latitude: 28.7, longitude: 77.1 } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  const watchPosition = (a: Ok, b: typeof failed) => {
    found = a;
    failed = b;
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
    expect(ok).toHaveBeenCalledExactlyOnceWith({ lat: 28.7, lng: 77.1 });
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
