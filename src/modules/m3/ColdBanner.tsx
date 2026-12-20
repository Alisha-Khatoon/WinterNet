// M3 · Front page and every role: how cold tonight gets where you are (live
// from Open-Meteo), plus the evening alert while it is in force, in English
// and Hindi, with a Hindi voice version (Amazon Polly) to play or share.
import { useEffect, useRef, useState } from 'react';
import { alertIdsInForce, alertInForce, fetchDailyLows, tonightLow } from '../../../shared/forecast';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { SAFETY_EN, SAFETY_HI } from '../../../shared/safety';
import { client } from '../../shell/data';
import type { ColdAlert } from '../../shell/data';
import { ROUGH_M, findLocation, reversePlace, watchLocationPermission } from '../../shell/location';
import type { LocationErrorCode } from '../../shell/location';
import { AREAS, hereArea, readArea, readChoice, saveChoice } from './areas';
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
    en: 'Location is blocked for this site. Allow it from the icon beside the web address, or pick an area from the list.',
    hi: 'इस साइट के लिए लोकेशन बंद है। वेब पते के पास वाले आइकन से इसे चालू करें, या सूची से इलाका चुनें।',
  },
  2: {
    en: 'Your device could not find your location. Check that Wi-Fi and location services are on, or pick an area from the list.',
    hi: 'आपका डिवाइस लोकेशन नहीं ढूंढ सका। देखें कि वाई-फ़ाई और लोकेशन चालू हैं, या सूची से इलाका चुनें।',
  },
  3: {
    en: 'Finding your location took too long. Try again, or pick an area from the list.',
    hi: 'लोकेशन ढूंढने में बहुत समय लगा। फिर कोशिश करें, या सूची से इलाका चुनें।',
  },
};

/**
 * Full on the front page and the coordinator's Alerts tab. `compact`, above
 * every other tab: nothing on a normal night, one line that opens on a cold one.
 */
export function ColdBanner({
  authMode,
  alerts,
  compact = false,
  onLocate,
}: {
  authMode: AuthMode;
  alerts?: ColdAlert[];
  compact?: boolean;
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
  const [firstVisit, setFirstVisit] = useState(() => readChoice() === null);
  const cancelLocate = useRef<(() => void) | null>(null);
  const [hindi, setHindi] = useState(false);
  const [open, setOpen] = useState(false);
  const [audio, setAudio] = useState<{ key: string; src: string } | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');

  useEffect(() => () => cancelLocate.current?.(), []);

  function choose(a: Area) {
    cancelLocate.current?.(); // a location answer still on its way must not undo this choice
    setLocating(false);
    setLocationError(null);
    setFirstVisit(false);
    setArea(a);
    saveChoice(a);
    if (a.id !== 'here') onLocate?.({ lat: a.lat, lng: a.lng });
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
  const place = hindi ? area.hi : area.en;
  const local =
    lows === undefined
      ? hindi ? 'आज रात का पूर्वानुमान देखा जा रहा है…' : 'Checking tonight’s forecast…'
      : low === null
        ? hindi ? `${place} में आज रात का पूर्वानुमान नहीं मिल सका।` : `Could not get tonight’s forecast for ${place}.`
        : cold
          ? hindi ? `${place} में ठंडी रात: ${low}°C तक` : `Cold night in ${place}: down to ${low}°C`
          : hindi ? `${place} में आज रात न्यूनतम ${low}°C` : `Tonight in ${place}: low of ${low}°C`;
  const alertDate = alert && new Date(`${alert.day}T12:00:00+05:30`).toLocaleDateString(hindi ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
  const safety = hindi ? SAFETY_HI : SAFETY_EN;
  const help = hindi
    ? 'किसी को ठंड में बाहर सोते देखें तो विंटरनेट पर रिपोर्ट करें। आपात स्थिति में 112 पर कॉल करें।'
    : 'If you see someone sleeping out in the cold, report it in WinterNet. In an emergency call 112.';

  const look = `cold-banner ${cold || alert ? '' : 'calm'} ${Math.min(low ?? 99, alert?.minTemp ?? 99) <= 6 ? 'severe' : ''}`;
  const lang = hindi ? 'hi' : 'en';
  const language = <button className="ghost small" lang={hindi ? 'en' : 'hi'} onClick={() => setHindi(!hindi)}>{hindi ? 'English' : 'हिंदी'}</button>;
  const details = (
    <>
      {alert ? (
        <>
          <p className="alert-text">{hindi ? alert.textHi : alert.textEn}</p>
          <div className="small">
            {hindi ? `${alertDate} की चेतावनी` : `Alert for ${alertDate}`}
            {alert.simulated ? (hindi ? ' (डेमो तापमान)' : ' (demo temperature)') : ''}
          </div>
          <div className="row">
            {audioSrc ? (
              <>
                <audio controls autoPlay src={audioSrc} />
                {canShareFile ? (
                  <button className="ghost small" onClick={shareAudio}>Share on WhatsApp</button>
                ) : (
                  <a className="small" href={audioSrc} download={`cold-alert-${alert.day}.mp3`}>Download to share on WhatsApp</a>
                )}
              </>
            ) : (
              <button className="small" disabled={loadingAudio} onClick={play}>{loadingAudio ? 'Loading voice…' : '🔊 सुनें (Listen in Hindi)'}</button>
            )}
            {audioError && <span className="small">{audioError}</span>}
          </div>
        </>
      ) : (
        <p className="alert-text small">{cold ? `${safety} ${help}` : safety}</p>
      )}

      {firstVisit && (
        <div className="ask">
          <strong>{hindi ? 'आप कहां हैं?' : 'Where are you?'}</strong>
          <div className="small">
            {hindi
              ? 'अपने इलाके की ठंड की चेतावनी पाएं। लोकेशन लगभग 1 किमी तक गोल की जाती है और सेव नहीं होती।'
              : 'Get tonight’s cold alert for your own area. Your location is rounded to about 1 km and not saved.'}
          </div>
        </div>
      )}
      <div className="row">
        <button className={firstVisit ? '' : 'ghost small'} disabled={locating} onClick={locate}>
          {locating
            ? (hindi ? 'लोकेशन ढूंढी जा रही है…' : 'Finding you…')
            : area.id === 'here'
              ? (hindi ? 'लोकेशन अपडेट करें' : 'Update location')
              : (hindi ? 'मेरी लोकेशन लें' : 'Use my location')}
        </button>
        <select
          className={firstVisit ? '' : 'small'}
          aria-label={hindi ? 'इलाका चुनें' : 'Choose your area'}
          value={firstVisit ? '' : area.id}
          onChange={(e) => {
            const a = AREAS.find((x) => x.id === e.target.value);
            if (a) choose(a);
          }}
        >
          {firstVisit && <option value="" disabled>{hindi ? 'या इलाका चुनें' : 'Or choose your area'}</option>}
          {area.id === 'here' && (
            <option value="here">
              {area.en !== 'your area' ? area.en : hindi ? 'मेरी लोकेशन' : 'My location'}
            </option>
          )}
          {AREAS.map((a) => <option key={a.id} value={a.id}>{hindi ? a.hi : a.en}</option>)}
        </select>
        {lows === null && <button className="ghost small" onClick={retry}>{hindi ? 'फिर कोशिश करें' : 'Try again'}</button>}
        <span className="small credit">
          {hindi ? 'पूर्वानुमान: ' : 'Forecast: '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
          {area.id === 'here' && (hindi ? '. लोकेशन लगभग 1 किमी तक गोल की गई है और सेव नहीं होती।' : '. Your location is rounded to about 1 km and not saved.')}
        </span>
      </div>
      {locating && permission === 'prompt' && <div className="small">{hindi ? 'ब्राउज़र पूछे तो “Allow” चुनें।' : 'Choose “Allow” when your browser asks.'}</div>}
      {locationError && <div className="small" role="alert">{LOCATION_ERRORS[locationError][hindi ? 'hi' : 'en']}</div>}
      {roughKm !== null && area.id === 'here' && (
        <div className="small" role="alert">
          {hindi
            ? `यह डिवाइस आपकी जगह का सिर्फ़ अंदाज़ा दे पाया (लगभग ${roughKm} किमी तक का फ़र्क)। ऊपर से अपना इलाका चुनें।`
            : `This device only knows roughly where you are (up to about ${roughKm} km off). Pick your area from the list instead.`}
        </div>
      )}
    </>
  );

  if (compact) {
    // While it is open, keep it there even if they pick an area that is not cold.
    if (!cold && !alert && !open) return null;
    const upTo = alert?.minTemp == null ? '' : hindi ? `${alert.minTemp}°C तक` : `down to ${alert.minTemp}°C`;
    const alertLine = hindi
      ? ['ठंड की चेतावनी:', alert?.area && `${alert.area} के पास`, upTo].filter(Boolean).join(' ')
      : ['Cold night alert:', upTo, alert?.area && `near ${alert.area}`].filter(Boolean).join(' ');
    const showAlertLine = !cold && !!alert;
    return (
      <details className={`${look} compact`} lang={lang} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>❄️ {showAlertLine ? alertLine : local}</summary>
        <div className="row spread">
          <span>{showAlertLine && local}</span>
          {language}
        </div>
        {details}
      </details>
    );
  }

  return (
    <div className={look} lang={lang}>
      <div className="row spread">
        <strong aria-live="polite">❄️ {local}</strong>
        {language}
      </div>

      {details}
    </div>
  );
}
