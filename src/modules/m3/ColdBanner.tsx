// M3 · Front page and every role: how cold tonight gets where you are (live
// from Open-Meteo), plus the evening alert while it is in force, in English
// and Hindi, with a Hindi voice version (Amazon Polly) to play or share.
import { useEffect, useRef, useState } from 'react';
import { alertIdsInForce, alertInForce, fetchDailyLows, tonightLow } from '../../../shared/forecast';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { client } from '../../shell/data';
import type { ColdAlert } from '../../shell/data';
import { ROUGH_M, findLocation, reversePlace, watchLocationPermission } from '../../shell/location';
import type { LocationErrorCode } from '../../shell/location';
import { Disc, Icon, SoundWave, WarmThings } from '../../shell/look';
import { PlaceSearch } from '../../shell/PlaceSearch';
import { Chip } from '../../shell/ui';
import { hereArea, matchAreas, pickedArea, readArea, readChoice, saveChoice } from './areas';
import type { Area } from './areas';

type AuthMode = 'apiKey' | 'userPool';

/** The time, refreshed every minute, so a page left open drops last night's alert. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const hourOf = (d: Date) => Math.floor(d.getTime() / 3600_000);

/** The alert in force, or null. Signed-out visitors use the public API key. */
function useAlertInForce(now: Date, authMode: AuthMode, fromSnapshot?: ColdAlert[]) {
  const [loaded, setLoaded] = useState<ColdAlert[]>([]);
  const ids = alertIdsInForce(now).join();
  const hour = hourOf(now);
  const own = !fromSnapshot;
  useEffect(() => {
    if (!own) return;
    let live = true;
    // Each night's real alert, and the coordinator's demo alert (sim-<date>) as a fallback.
    const wanted = ids.split(',').flatMap((id) => [id, `sim-${id}`]);
    Promise.all(wanted.map((id) => client.models.ColdAlert.get({ id }, { authMode })))
      .then((rs) => live && setLoaded(rs.flatMap((r) => (r.data ? [r.data] : []))))
      .catch((e) => console.warn('Could not load the cold alert', e));
    return () => {
      live = false;
    };
  }, [own, authMode, ids, hour]);
  return alertInForce(fromSnapshot ?? loaded, now);
}

type Forecast = { key: string; lows: (number | null)[] | null };

/** The daily lows at a place, refreshed every hour. `undefined` while loading, null if it failed. */
function useLows(area: Area, now: Date) {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<Forecast | null>(null);
  const { lat, lng } = area;
  const place = `${lat},${lng}`;
  const hour = hourOf(now);
  useEffect(() => {
    let live = true;
    fetchDailyLows([{ lat, lng }], (url) => fetch(url, { signal: AbortSignal.timeout(10_000) }))
      .then(([lows]) => live && setGot({ key: place, lows: lows ?? null }))
      .catch(() => live && setGot({ key: place, lows: null }));
    return () => {
      live = false;
    };
  }, [lat, lng, place, hour, tries]);
  return {
    lows: got?.key === place ? got.lows : undefined,
    retry: () => {
      setGot(null);
      setTries((n) => n + 1);
    },
  };
}

const LOCATION_ERRORS: Record<LocationErrorCode, { en: string; hi: string }> = {
  1: {
    en: 'Location is blocked for this site. Allow it from the icon beside the web address, or type your area.',
    hi: 'इस साइट के लिए लोकेशन बंद है। वेब पते के पास वाले आइकन से इसे चालू करें, या अपना इलाका लिखें।',
  },
  2: {
    en: 'Your device could not find your location. Check that Wi-Fi and location services are on, or type your area.',
    hi: 'आपका डिवाइस लोकेशन नहीं ढूंढ सका। देखें कि वाई-फ़ाई और लोकेशन चालू हैं, या अपना इलाका लिखें।',
  },
  3: {
    en: 'Finding your location took too long. Try again, or type your area.',
    hi: 'लोकेशन ढूंढने में बहुत समय लगा। फिर कोशिश करें, या अपना इलाका लिखें।',
  },
};

// The first words of the official advice in shared/safety.ts, which the alert and its voice give in full.
const SAFE = { en: 'Never burn coal in a closed room.', hi: 'बंद कमरे में कोयला न जलाएं।' };

/**
 * A card on the front page. `detailed`, for the coordinator, adds the alert as
 * it is sent. `compact`, above the other roles' pages: nothing on a normal
 * night, one line that opens on a cold one.
 */
export function ColdBanner({
  authMode,
  alerts,
  compact = false,
  detailed = false,
  onLocate,
}: {
  authMode: AuthMode;
  alerts?: ColdAlert[];
  compact?: boolean;
  detailed?: boolean;
  onLocate?: (at: { lat: number; lng: number } | null) => void;
}) {
  const now = useNow();
  const alert = useAlertInForce(now, authMode, alerts);
  const [area, setArea] = useState(readArea);
  const { lows, retry } = useLows(area, now);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<LocationErrorCode | null>(null);
  // How far off "my location" may be, when the device only had a rough guess (km).
  const [roughKm, setRoughKm] = useState<number | null>(null);
  const [permission, setPermission] = useState<PermissionState | null>(null);
  const cancelLocate = useRef<(() => void) | null>(null);
  const [hindi, setHindi] = useState(detailed); // the alert is meant to be heard in Hindi
  const [open, setOpen] = useState(false);
  const [audio, setAudio] = useState<{ key: string; src: string } | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');

  useEffect(() => () => cancelLocate.current?.(), []);

  /** `at` is the exact spot for the map; the forecast only needs the area. */
  function choose(a: Area, at: { lat: number; lng: number } = a) {
    cancelLocate.current?.(); // a location answer still on its way must not undo this choice
    setLocating(false);
    setLocationError(null);
    setArea(a);
    saveChoice(a);
    if (a.id !== 'here') onLocate?.({ lat: at.lat, lng: at.lng });
  }

  function locate() {
    cancelLocate.current?.();
    setLocating(true);
    setLocationError(null);
    cancelLocate.current = findLocation(
      (at, accuracyM) => {
        setRoughKm(accuracyM != null && accuracyM > ROUGH_M ? Math.round(accuracyM / 1000) : null);
        onLocate?.(at);
        const rounded = hereArea(at.lat, at.lng);
        choose(rounded);
        void reversePlace(at.lat, at.lng, hindi ? 'hi' : 'en').then((name) => {
          if (!name) return;
          setArea((cur) => (cur.id === 'here' && cur.lat === rounded.lat && cur.lng === rounded.lng ? { ...cur, en: name, hi: name } : cur));
        });
      },
      (code) => {
        setLocating(false);
        setLocationError(code);
      },
    );
  }

  // The browser's question appears only after a tap: a "no" to a surprise popup
  // would also block location for reporting someone. Once it is allowed and
  // they chose it before, find them again without a tap.
  useEffect(
    () =>
      watchLocationPermission((state) => {
        setPermission(state);
        if (state !== 'granted') return;
        setLocationError(null);
        if (readChoice() === 'here') locate();
      }),
    [],
  );

  const audioKey = alert ? `${alert.id} ${alert.updatedAt}` : '';
  const audioSrc = audio?.key === audioKey ? audio.src : null;
  async function play() {
    if (!alert) return;
    setLoadingAudio(true);
    setAudioError('');
    const r = await client.queries.alertAudio({ alertId: alert.id }, { authMode });
    setLoadingAudio(false);
    if (r.data?.mp3Base64) setAudio({ key: audioKey, src: `data:audio/mpeg;base64,${r.data.mp3Base64}` });
    else setAudioError(r.errors?.[0]?.message ?? 'Voice not available');
  }

  function audioFile() {
    if (!alert || !audioSrc) return null;
    const base64 = audioSrc.split(',')[1] ?? '';
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return new File([bytes], `cold-alert-${alert.day}.mp3`, { type: 'audio/mpeg' });
  }

  const canShareFile = (() => {
    if (typeof navigator === 'undefined' || !navigator.share || !navigator.canShare) return false;
    const file = audioFile();
    return !!file && navigator.canShare({ files: [file] });
  })();

  async function shareAudio() {
    const file = audioFile();
    if (!file || !navigator.share) return;
    try {
      await navigator.share({ files: [file], title: hindi ? 'शीतलहर चेतावनी' : 'Cold-night alert' });
    } catch {
      /* user cancelled share sheet */
    }
  }

  const low = lows ? tonightLow(lows, now) : null;
  const cold = low !== null && low <= COLD_THRESHOLD_C;
  const say = (en: string, hi: string) => (hindi ? hi : en);
  const mine = area.id === 'here' && area.en === 'your area' ? say('your area', 'आपका इलाका') : say(area.en, area.hi);
  // The alert leads while it is in force, unless it is even colder where you are.
  const lead = alert?.minTemp != null && (low === null || alert.minTemp <= low) ? alert : null;
  const temp = lead ? lead.minTemp : low;
  const where = lead ? (lead.area ?? mine) : mine;
  const headline = lead || cold ? say(`Cold night in ${where}`, `${where} में ठंडी रात`) : say(`Tonight in ${where}`, `आज रात, ${where}`);
  const line =
    lows === undefined && !lead
      ? say('Checking the forecast…', 'पूर्वानुमान देखा जा रहा है…')
      : temp === null
        ? say('Could not get the forecast.', 'पूर्वानुमान नहीं मिल सका।')
        : lead || cold
          ? say(SAFE.en, SAFE.hi)
          : say('No cold alert tonight.', 'आज रात ठंड की चेतावनी नहीं है।');

  const card = (
    <section className={`cold-card${detailed ? ' detailed' : ''}`} lang={hindi ? 'hi' : 'en'} aria-label={say('Cold alert', 'ठंड की चेतावनी')}>
      <div className="cold-top">
        <span key={temp} className="cold-temp pop">{temp === null ? '–' : `${temp}°C`}</span>
        <span className="cold-say" aria-live="polite">
          <b>{headline}</b>
          {/* The full alert, below, says the same and more. */}
          {!(detailed && alert) && line}
          {lead && low !== null && where !== mine && <span className="muted"> {mine}: {low}°C</span>}
          {alert?.simulated && <> <Chip>{say('Demo', 'डेमो')}</Chip></>}
        </span>
        {detailed && <WarmThings />}
      </div>

      {detailed && alert && <p className="cold-text">{hindi ? alert.textHi : alert.textEn}</p>}

      {audioSrc && (
        <div className="row">
          <audio controls autoPlay src={audioSrc} />
          {canShareFile ? (
            <button className="soft" onClick={shareAudio}>{say('Share', 'भेजें')}</button>
          ) : (
            <a className="button soft" href={audioSrc} download={`cold-alert-${alert?.day}.mp3`}>{say('Download', 'डाउनलोड')}</a>
          )}
        </div>
      )}
      {audioError && <div className="small" role="alert">{audioError}</div>}

      <div className="pick-tools">
        {alert && !audioSrc && (
          <button className="listen" disabled={loadingAudio} onClick={play}>
            <Disc tone="blue"><Icon name="speaker" /></Disc>
            <span lang="hi">{loadingAudio ? 'रुकिए…' : 'सुनें'}</span>
            <span className={loadingAudio ? 'playing' : ''}><SoundWave /></span>
          </button>
        )}
        <PlaceSearch
          value={readChoice() === null ? '' : area.id === 'here' && area.en === 'your area' ? say('My location', 'मेरी लोकेशन') : mine}
          label={say('Search for your area', 'अपना इलाका खोजें')}
          placeholder={say('Type your area', 'इलाके का नाम लिखें')}
          words={
            hindi
              ? { searching: 'ढूंढ रहे हैं…', none: 'कोई जगह नहीं मिली। अंग्रेज़ी में लिखकर देखें।', failed: 'और जगहें अभी नहीं मिल सकीं। थोड़ी देर में फिर कोशिश करें।' }
              : { searching: 'Searching…', none: 'No place found. Check the spelling or try a bigger area.', failed: 'Could not search more places just now. Try again in a moment.' }
          }
          instant={(text) => matchAreas(text, hindi)}
          near={area}
          onPick={(p) => choose('area' in p ? p.area : pickedArea(p), p)}
        />
        <button className="round blue" disabled={locating} title={say('Use my location', 'मेरी लोकेशन लें')} aria-label={locating ? say('Finding you…', 'लोकेशन ढूंढी जा रही है…') : say('Use my location', 'मेरी लोकेशन लें')} onClick={locate}>
          <Icon name="target" size={22} />
        </button>
      </div>

      {lows === null && <button className="soft" onClick={retry}>{say('Try again', 'फिर कोशिश करें')}</button>}
      {locating && permission === 'prompt' && <div className="small">{say('Choose “Allow” when your browser asks.', 'ब्राउज़र पूछे तो “Allow” चुनें।')}</div>}
      {locationError && <div className="small" role="alert">{LOCATION_ERRORS[locationError][hindi ? 'hi' : 'en']}</div>}
      {roughKm !== null && area.id === 'here' && (
        <div className="small" role="alert">
          {say(
            `This device only knows roughly where you are (up to about ${roughKm} km off). Type your area instead.`,
            `यह डिवाइस आपकी जगह का सिर्फ़ अंदाज़ा दे पाया (लगभग ${roughKm} किमी तक का फ़र्क)। अपना इलाका लिखें।`,
          )}
        </div>
      )}
      <div className="credit">
        <span>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        {area.id === 'here' && say('. Your location is rounded to about 1 km and not saved.', '। लोकेशन लगभग 1 किमी तक गोल की गई है और सेव नहीं होती।')}
        </span>
        <button className="text" lang={hindi ? 'en' : 'hi'} onClick={() => setHindi(!hindi)}>{hindi ? 'English' : 'हिंदी'}</button>
      </div>
    </section>
  );

  if (!compact) return card;
  // While it is open, keep it there even if they pick an area that is not cold.
  if (!cold && !alert && !open) return null;
  return (
    <details className="cold-line" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary lang={hindi ? 'hi' : 'en'}>
        <span className="fill">{headline}{temp !== null && `: ${temp}°C`}</span>
        {alert?.simulated && <Chip>{say('Demo', 'डेमो')}</Chip>}
        <Icon name="down" size={16} />
      </summary>
      {card}
    </details>
  );
}
