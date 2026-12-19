// M3 · Front page and every role: tonight's cold alert, in English and
// Hindi, with a Hindi voice version (Amazon Polly) people can play or share.
import { useEffect, useState } from 'react';
import { SAFETY_EN, SAFETY_HI } from '../../../shared/safety';
import { client } from '../../shell/data';
import type { ColdAlert } from '../../shell/data';

type AuthMode = 'apiKey' | 'userPool';

/** Loads the latest alert. Signed-out visitors use the public API key. */
export function useLatestAlert(authMode: AuthMode, fromSnapshot?: ColdAlert[]) {
  const [alerts, setAlerts] = useState<ColdAlert[]>([]);
  useEffect(() => {
    if (fromSnapshot) return;
    void client.models.ColdAlert.list({ authMode, limit: 50 }).then((r) => setAlerts(r.data ?? []));
  }, [authMode, fromSnapshot]);
  const list = fromSnapshot ?? alerts;
  return [...list].sort((a, b) => b.day.localeCompare(a.day))[0] ?? null;
}

export function ColdBanner({ authMode, alerts }: { authMode: AuthMode; alerts?: ColdAlert[] }) {
  const alert = useLatestAlert(authMode, alerts);
  const [hindi, setHindi] = useState(false);
  const [audio, setAudio] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');

  useEffect(() => setAudio(null), [alert?.id, alert?.updatedAt]);

  if (!alert) {
    return (
      <div className="cold-banner calm">
        <strong>❄️ No cold alert today.</strong>
        <div className="small">{hindi ? SAFETY_HI : SAFETY_EN}</div>
      </div>
    );
  }

  async function play() {
    setLoadingAudio(true);
    setAudioError('');
    const r = await client.queries.alertAudio({ alertId: alert!.id }, { authMode });
    setLoadingAudio(false);
    if (r.data?.mp3Base64) setAudio(`data:audio/mpeg;base64,${r.data.mp3Base64}`);
    else setAudioError(r.errors?.[0]?.message ?? 'Voice not available');
  }

  const text = hindi ? alert.textHi : alert.textEn;
  return (
    <div className={`cold-banner ${(alert.minTemp ?? 99) <= 6 ? 'severe' : ''}`}>
      <div className="row spread">
        <strong>❄️ {hindi ? 'आज रात ठंड की चेतावनी' : 'Cold night alert'}{alert.simulated ? ' (demo temperature)' : ''}</strong>
        <button className="ghost small" onClick={() => setHindi(!hindi)}>{hindi ? 'English' : 'हिंदी'}</button>
      </div>
      <p className="alert-text">{text}</p>
      <div className="row">
        {audio ? (
          <>
            <audio controls autoPlay src={audio} />
            <a className="small" href={audio} download={`cold-alert-${alert.day}.mp3`}>Download to share on WhatsApp</a>
          </>
        ) : (
          <button className="small" disabled={loadingAudio} onClick={play}>{loadingAudio ? 'Loading voice…' : '🔊 सुनें (Listen in Hindi)'}</button>
        )}
        {audioError && <span className="small muted">{audioError}</span>}
      </div>
    </div>
  );
}
