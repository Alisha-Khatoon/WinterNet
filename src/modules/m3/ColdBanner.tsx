// M3 · Front page and every role: how cold tonight gets where you are (live
// from Open-Meteo), plus the evening alert while it is in force, in English
// and Hindi, with a voice (Amazon Polly) that says it in either language.
import { useEffect, useRef, useState } from 'react';
import { areaInHindi } from '../../../shared/areas';
import { alertIdsInForce, alertInForce, fetchDailyLows, tonightLow } from '../../../shared/forecast';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import type { Lang } from '../../../shared/voice';
import { client } from '../../shell/data';
import type { ColdAlert } from '../../shell/data';
import { ROUGH_M, findLocation, reversePlace, watchLocationPermission } from '../../shell/location';
import type { LocationErrorCode } from '../../shell/location';
import { Disc, Icon, SoundWave, WarmThings } from '../../shell/look';
import { PlaceSearch } from '../../shell/PlaceSearch';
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

/** The card's own language first, and every label in that language. */
const VOICES: Record<Lang, { lang: Lang; label: string; hear: string }[]> = {
  en: [{ lang: 'en', label: 'Listen', hear: 'Listen' }, { lang: 'hi', label: 'Listen in Hindi', hear: 'Listen in Hindi' }],
  hi: [{ lang: 'hi', label: 'सुनें', hear: 'सुनें' }, { lang: 'en', label: 'अंग्रेज़ी में सुनें', hear: 'अंग्रेज़ी में सुनें' }],
};
type Clip = { src: string; name: string };
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const playFrom = (a: HTMLAudioElement, src: string) => {
  a.src = src;
  return a.play();
};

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
  const [voice, setVoice] = useState<{ lang: Lang; playing: boolean } | null>(null);
  const [clip, setClip] = useState<Clip | null>(null); // the last one played, to send on
  const player = useRef<HTMLAudioElement | null>(null);
  const clips = useRef(new Map<string, string>());
  const turn = useRef(0); // goes up when the voice is stopped or another one is asked for
  const [audioError, setAudioError] = useState('');

  useEffect(() => () => {
    cancelLocate.current?.();
    player.current?.pause();
  }, []);

  /** `at` is the exact spot for the map; the forecast only needs the area. */
  function choose(a: Area, at: { lat: number; lng: number } = a) {
    cancelLocate.current?.(); // a location answer still on its way must not undo this choice
    setLocating(false);
    setLocationError(null);
    hush(); // it is about another place
    setClip(null);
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

  const low = lows ? tonightLow(lows, now) : null;
  const cold = low !== null && low <= COLD_THRESHOLD_C;
  const say = (en: string, hi: string) => (hindi ? hi : en);
  const mine = area.id === 'here' && area.en === 'your area' ? say('your area', 'आपका इलाका') : say(area.en, area.hi);
  // Once you pick a place, it leads, wherever the alert is. Otherwise the alert
  // leads while it is in force, unless it is even colder where you are.
  const ownFirst = !detailed && readChoice() !== null && lows !== null && area.en !== alert?.area;
  const lead = alert?.minTemp != null && !ownFirst && (low === null || alert.minTemp <= low) ? alert : null;
  const alertArea = alert?.area && say(alert.area, areaInHindi(alert.area));
  const temp = lead ? lead.minTemp : low;
  const where = lead ? (alertArea ?? mine) : mine;
  const headline = lead || cold ? say(`Cold night in ${where}`, `${where} में ठंडी रात`) : say(`Tonight in ${where}`, `आज रात, ${where}`);
  const line =
    lows === undefined && !lead
      ? say('Checking the forecast…', 'पूर्वानुमान देखा जा रहा है…')
      : temp === null
        ? say('Could not get the forecast.', 'पूर्वानुमान नहीं मिल सका।')
        : lead || cold
          ? say(SAFE.en, SAFE.hi)
          : say('No cold alert tonight.', 'आज रात ठंड की चेतावनी नहीं है।');

  // Only the coordinator, who made the cold night up, sees that it is one.
  const demo = detailed && lead?.simulated && <span className="demo-tag">{say('Demo alert', 'डेमो चेतावनी')}</span>;

  // What the voice talks about is what the card shows: your place, the alert, or both.
  const spoken = { alertId: alert?.id ?? null, place: lead || low === null ? null : area, temp: lead ? null : low };
  const canListen = !!alert || spoken.temp !== null;

  function hush() {
    turn.current++;
    player.current?.pause();
    setVoice(null);
  }

  function newPlayer() {
    const a = new Audio();
    // The silence at the start ends too; only the voice itself counts.
    a.addEventListener('ended', () => setVoice((v) => (v?.playing ? null : v)));
    return a;
  }

  async function listen(lang: Lang) {
    if (voice?.lang === lang) return hush();
    hush();
    const mine = turn.current;
    const a = (player.current ??= newPlayer());
    const ask = { lang, alertId: spoken.alertId, place: spoken.place?.[lang] ?? null, temp: spoken.temp };
    const key = JSON.stringify([ask, alert?.updatedAt]);
    let src = clips.current.get(key);
    setAudioError('');
    if (!src) {
      setVoice({ lang, playing: false });
      // A phone lets a page play sound only right after a tap, so start with silence while the voice is made.
      playFrom(a, SILENCE).catch(() => {});
      const r = await client.queries.alertAudio(ask, { authMode }).catch(() => null);
      if (turn.current !== mine) return;
      if (!r?.data) {
        setVoice(null);
        return setAudioError(say('The voice is not available right now. Try again in a moment.', 'आवाज़ अभी नहीं आ सकी। थोड़ी देर में फिर कोशिश करें।'));
      }
      src = `data:audio/mpeg;base64,${r.data.mp3Base64}`;
      clips.current.set(key, src);
    }
    setClip({ src, name: `${alert?.simulated && spoken.alertId ? 'demo-' : ''}cold-alert-${lang}.mp3` });
    setVoice({ lang, playing: true });
    playFrom(a, src).catch(() => turn.current === mine && setVoice(null)); // refused: the next tap plays it at once
  }

  const clipFile = (c: Clip) => new File([Uint8Array.from(atob(c.src.split(',')[1]), (x) => x.charCodeAt(0))], c.name, { type: 'audio/mpeg' });
  const canShare = !!clip && !!navigator.canShare?.({ files: [clipFile(clip)] });

  const card = (
    <section className={`cold-card${detailed ? ' detailed' : ''}`} lang={hindi ? 'hi' : 'en'} aria-label={say('Cold alert', 'ठंड की चेतावनी')}>
      <div className="cold-top">
        <span key={temp} className="cold-temp pop">{temp === null ? '–' : `${temp}°C`}</span>
        <span className="cold-say" aria-live="polite">
          <b>{headline} {demo}</b>
          {/* The full alert, below, says the same and more. */}
          {!(detailed && alert) && line}
          {lead && low !== null && where !== mine && <span className="muted"> {mine}: {low}°C</span>}
          {!lead && alert?.minTemp != null && <span className="muted"> {say('Cold alert', 'ठंड की चेतावनी')}: {alertArea} {alert.minTemp}°C</span>}
        </span>
        {detailed && <WarmThings />}
      </div>

      {detailed && alert && <p className="cold-text">{hindi ? alert.textHi : alert.textEn}</p>}


      <div className="pick-tools">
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
      {canListen && (
        <div className="voices">
          {VOICES[hindi ? 'hi' : 'en'].map(({ lang, label, hear }) => {
            const on = voice?.lang === lang;
            return (
              <button key={lang} lang={hindi ? 'hi' : 'en'} data-voice={lang} className={`listen${on ? ' on' : ''}${on && voice.playing ? ' playing' : ''}`} aria-label={on ? say('Stop', 'रोकें') : hear} aria-busy={on && !voice.playing} onClick={() => void listen(lang)}>
                <Disc tone="blue"><Icon name={on && voice.playing ? 'stop' : 'speaker'} /></Disc>
                {label}
                <SoundWave />
              </button>
            );
          })}
        </div>
      )}

      {audioError && <div className="small" role="alert">{audioError}</div>}
      {clip && !voice && (
        canShare ? (
          <button className="soft start" onClick={() => void navigator.share({ files: [clipFile(clip)] }).catch(() => { /* closed without sending */ })}>{say('Send the voice', 'आवाज़ भेजें')}</button>
        ) : (
          <a className="button soft start" href={clip.src} download={clip.name}>{say('Save the voice', 'आवाज़ सेव करें')}</a>
        )
      )}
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
        <button className="text" lang={hindi ? 'en' : 'hi'} onClick={() => setHindi(!hindi)}>{hindi ? 'Read in English' : 'हिंदी में पढ़ें'}</button>
      </div>
    </section>
  );

  if (!compact) return card;
  // While it is open, keep it there even if they pick an area that is not cold.
  if (!cold && !alert && !open) return null;
  return (
    <details className="cold-line" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary lang={hindi ? 'hi' : 'en'} aria-label={open ? say('Close', 'बंद करें') : undefined}>
        <span className="fill">{headline}{temp !== null && `: ${temp}°C`} {demo}</span>
        <Icon name="down" size={16} />
      </summary>
      {card}
    </details>
  );
}
