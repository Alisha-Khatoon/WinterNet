// M3 · Coordinator › Cold alert: tonight's alert as people hear it, every
// shelter coldest first, and folded away: a pretend cold night for a demo
// (sends nothing), refresh and send.
import { useState } from 'react';
import { COLD_THRESHOLD_C } from '../../../shared/priority';
import { client, clock, run } from '../../shell/data';
import { Stepper } from '../../shell/look';
import type { PageProps } from '../../shell/RoleApp';
import { Card, Empty, More } from '../../shell/ui';
import { ColdBanner } from './ColdBanner';

const temp = (t?: number | null) => (t == null ? '–' : `${Math.round(t * 10) / 10}°C`);

export function ColdAlertPage({ snap, notify, onUserLocate }: PageProps) {
  const [low, setLow] = useState(5);
  const [busy, setBusy] = useState<string | null>(null);
  const shelters = snap.shelters.filter((s) => s.approved).sort((a, b) => (a.minTempTonight ?? 99) - (b.minTempTonight ?? 99));
  const checked = snap.shelters.map((s) => s.tempUpdatedAt ?? '').sort().at(-1);
  const shortBy = new Map<string, number>();
  for (const n of snap.needs) if (n.openQty > 0) shortBy.set(n.shelterId, (shortBy.get(n.shelterId) ?? 0) + n.openQty);

  const go = async (key: string, args: { mode: string; simulateTemp?: number | null }) => {
    setBusy(key);
    notify(await run(client.mutations.runColdCheck(args)));
    setBusy(null);
  };

  return (
    <div className="cols wide-right">
      <div className="stack">
        <ColdBanner detailed authMode="userPool" alerts={snap.alerts} onLocate={onUserLocate} />
        <More label="Test or send">
          <Card>
            <div className="row">
              <span className="fill"><strong>Try a cold night</strong> <span className="small muted">for a demo, sends nothing</span></span>
              <Stepper label="Degrees" unit="°C" max={COLD_THRESHOLD_C} value={low} onChange={setLow} disabled={!!busy} />
              <button disabled={!!busy} onClick={() => go('sim', { mode: 'SIMULATE', simulateTemp: low })}>{busy === 'sim' ? 'One moment…' : 'Show'}</button>
            </div>
            <div className="row">
              <button className="soft" disabled={!!busy} onClick={() => go('refresh', { mode: 'REFRESH' })}>{busy === 'refresh' ? 'Refreshing…' : 'Refresh forecast'}</button>
              <button
                className="danger"
                disabled={!!busy}
                onClick={() => {
                  if (window.confirm('Email tonight’s cold alert to every volunteer and shelter now? This uses the real forecast.')) void go('send', { mode: 'SEND' });
                }}
              >
                {busy === 'send' ? 'Sending…' : 'Send real alert'}
              </button>
            </div>
          </Card>
        </More>
      </div>
      <div className="stack">
        <Card title={<span className="go">Coldest first<span className="fill" />{checked && <span className="small muted">Updated {clock(checked)}</span>}</span>}>
          {shelters.length === 0 ? (
            <Empty>No verified shelters yet.</Empty>
          ) : (
            <table>
              <thead><tr><th>Shelter</th><th>Tonight</th><th>Needs</th><th>Beds</th></tr></thead>
              <tbody>
                {shelters.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td className={(s.minTempTonight ?? 99) <= COLD_THRESHOLD_C ? 'cold-value' : ''}>{temp(s.minTempTonight)}</td>
                    <td>{shortBy.get(s.id) ?? 0}</td>
                    <td className={s.bedsFree ? '' : 'warn-text'}>{s.bedsFree ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
