// One way to ask where someone is, used by every "my location" button.
// Computers often report "unavailable" first and find the position a moment
// later (macOS: kCLErrorLocationUnknown), so wait for that instead of giving up.

/** Browser error codes: 1 = refused, 2 = unavailable, 3 = took too long. */
export type LocationErrorCode = 1 | 2 | 3;

/** Calls `ok` or `fail` once. Returns a function that cancels the request. */
export function findLocation(
  ok: (at: { lat: number; lng: number }) => void,
  fail: (code: LocationErrorCode) => void,
  { maxAgeMs = 0, waitMs = 10_000 } = {},
): () => void {
  const geo = navigator.geolocation;
  if (!geo) {
    fail(2);
    return () => {};
  }
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const stop = () => {
    done = true;
    clearTimeout(giveUp);
    geo.clearWatch(watch);
  };
  const end = (code: LocationErrorCode) => {
    if (done) return;
    stop();
    fail(code);
  };
  const watch = geo.watchPosition(
    (pos) => {
      if (done) return;
      stop();
      ok({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    },
    (e) => {
      if (done) return;
      if (e.code !== 2) return end(e.code === 1 ? 1 : 3);
      giveUp ??= setTimeout(() => end(2), waitMs);
    },
    // The browser starts this clock only after the person answers its prompt.
    { timeout: waitMs, maximumAge: maxAgeMs },
  );
  return stop;
}

/** Best-effort short place name for coordinates via OpenStreetMap Nominatim. */
export async function reversePlace(lat: number, lng: number, lang = 'en'): Promise<string | null> {
  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=14` +
      `&accept-language=${encodeURIComponent(lang)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const a = data.address;
    const local = a?.suburb || a?.neighbourhood || a?.village || a?.town || a?.city_district || data.name;
    const city = a?.city || a?.state_district || a?.state;
    if (local && city && local !== city) return `${local}, ${city}`;
    if (local || city) return local || city || null;
    return data.display_name?.split(',').slice(0, 2).join(',').trim() || null;
  } catch {
    return null;
  }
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
