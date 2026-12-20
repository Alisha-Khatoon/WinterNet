// M3 · Admin › Alerts: run the cold check now (optionally with a simulated
// temperature for the demo) and see every shelter's forecast.
import { useState } from 'react';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { client, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty } from '../../shell/ui';
import { ColdBanner } from './ColdBanner';

export function AlertsAdmin({ snap, notify, onUserLocate }: ViewProps & { onUserLocate?: (at: { lat: number; lng: number } | null) => void }) {
  const [simulate, setSimulate] = useState('');
  const [busy, setBusy] = useState(false);
  const shelters = snap.shelters.filter((s) => s.approved).sort((a, b) => (a.minTempTonight ?? 99) - (b.minTempTonight ?? 99));
  return (
    <>
      <ColdBanner authMode="userPool" alerts={snap.alerts} onLocate={onUserLocate} />
      <Card title="Cold check">
        <p className="muted small">
          Runs by itself every hour (Amazon EventBridge) and sends the evening alert at 6 pm. Run it now to refresh forecasts; type a temperature to simulate a cold night for the demo.
        </p>
        <div className="row">
          <input type="number" step="0.5" className="wide" placeholder="Simulate °C (optional)" value={simulate} onChange={(e) => setSimulate(e.target.value)} />
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              notify(await run(client.mutations.runColdCheck({ simulateTemp: simulate === '' ? null : Number(simulate) })));
              setBusy(false);
            }}
          >
            {busy ? 'Checking…' : 'Run cold check and alert'}
          </button>
        </div>
      </Card>
      <Card title="Tonight at each shelter">
        {shelters.length === 0 && <Empty>No verified shelters yet.</Empty>}
        <table>
          <tbody>
            {shelters.map((s) => (
              <tr key={s.id} className={(s.minTempTonight ?? 99) < COLD_THRESHOLD_C ? 'cold-row' : ''}>
                <td>{s.name}</td>
                <td className="num">{s.minTempTonight == null ? '–' : `${s.minTempTonight}°C`}</td>
                <td className="muted small">{s.tempSimulated ? 'simulated' : s.tempUpdatedAt ? `updated ${timeIST(s.tempUpdatedAt)}` : ''}</td>
                <td className="num">{s.bedsFree ?? 0} beds</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
