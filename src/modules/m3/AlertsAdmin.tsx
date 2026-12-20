// M3 · Coordinator › Alerts: three separate buttons so nobody emails people
// by accident: refresh the real forecast, simulate a cold night for a demo
// (sends nothing), and send tonight's alert now (asks first).
import { useState } from 'react';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { client, run, timeIST } from '../../shell/data';
import type { Change, ViewProps } from '../../shell/data';
import { Card, Empty } from '../../shell/ui';
import { ColdBanner } from './ColdBanner';

const temp = (t?: number | null) => (t == null ? '–' : `${Math.round(t * 10) / 10}°C`);

export function AlertsAdmin({ snap, notify, onUserLocate }: ViewProps & { onUserLocate?: (at: { lat: number; lng: number } | null) => void }) {
  const [simulate, setSimulate] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Change | null>(null);
  const shelters = snap.shelters.filter((s) => s.approved).sort((a, b) => (a.minTempTonight ?? 99) - (b.minTempTonight ?? 99));
  const shortBy = new Map<string, number>();
  for (const n of snap.needs) if (n.openQty > 0) shortBy.set(n.shelterId, (shortBy.get(n.shelterId) ?? 0) + n.openQty);

  const go = async (key: string, args: { mode: string; simulateTemp?: number | null }) => {
    setBusy(key);
    const r = await run(client.mutations.runColdCheck(args));
    setLast(r);
    notify(r);
    setBusy(null);
  };

  return (
    <>
      <ColdBanner authMode="userPool" alerts={snap.alerts} onLocate={onUserLocate} />
      <Card title="Cold check">
        <p className="muted small">
          Runs by itself every hour (Amazon EventBridge). At 6 pm India time it sends the alert by email if any verified shelter expects {COLD_THRESHOLD_C}°C or
          below.
        </p>

        <div className="sub-card">
          <strong>Refresh the forecast</strong>
          <div className="muted small">Gets tonight's and tomorrow night's lows for every shelter now. Sends nothing.</div>
          <button className="small" disabled={!!busy} onClick={() => go('refresh', { mode: 'REFRESH' })}>
            {busy === 'refresh' ? 'Refreshing…' : 'Refresh forecast'}
          </button>
        </div>

        <div className="sub-card">
          <strong>Simulate a cold night (demo)</strong>
          <div className="muted small">
            Shows the banner, the Hindi voice and the cold-first run order with a made-up low, marked as a demo. Emails nobody and leaves tonight's real
            alert alone. The next hourly check puts the real forecast back.
          </div>
          <div className="row">
            <input type="number" step="0.5" className="wide" placeholder="e.g. 5 (°C)" value={simulate} onChange={(e) => setSimulate(e.target.value)} />
            <button className="small" disabled={!!busy || simulate === ''} onClick={() => go('sim', { mode: 'SIMULATE', simulateTemp: Number(simulate) })}>
              {busy === 'sim' ? 'Simulating…' : 'Simulate'}
            </button>
          </div>
        </div>

        <div className="sub-card">
          <strong>Send tonight's alert now</strong>
          <div className="muted small">Uses the real forecast and emails every volunteer and shelter, if tonight is cold enough.</div>
          <button
            className="small report-btn"
            disabled={!!busy}
            onClick={() => {
              if (window.confirm('Email tonight’s cold alert to every volunteer and shelter now? This uses the real forecast.')) void go('send', { mode: 'SEND' });
            }}
          >
            {busy === 'send' ? 'Sending…' : 'Send alert…'}
          </button>
        </div>

        {last && <div className={`alert small ${last.ok ? '' : 'danger'}`}>{last.message}</div>}
      </Card>

      <Card title="Each shelter, coldest first">
        {shelters.length === 0 && <Empty>No verified shelters yet.</Empty>}
        {shelters.length > 0 && (
          <table>
            <thead>
              <tr className="muted small">
                <td>Shelter</td>
                <td>Tonight</td>
                <td>Tomorrow night</td>
                <td>Items short</td>
                <td>Beds free</td>
                <td>Updated</td>
              </tr>
            </thead>
            <tbody>
              {shelters.map((s) => (
                <tr key={s.id} className={(s.minTempTonight ?? 99) <= COLD_THRESHOLD_C ? 'cold-row' : ''}>
                  <td>{s.name}</td>
                  <td className="num">{temp(s.minTempTonight)}</td>
                  <td className="num">{temp(s.minTempNextNight)}</td>
                  <td className="num">{shortBy.get(s.id) ?? 0}</td>
                  <td className="num">{s.bedsFree ?? 0}</td>
                  <td className="muted small">{s.tempSimulated ? 'demo value' : s.tempUpdatedAt ? timeIST(s.tempUpdatedAt) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
