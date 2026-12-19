// M1 · Volunteer › My runs: confirm pickup and delivery with handover codes,
// see the exact address with a Maps button, reroute when plans change.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { SAFETY_EN } from '../../../shared/safety';
import { client, nameOf, newest, run } from '../../shell/data';
import type { Pickup, ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

const STATUS: Record<string, string> = {
  CLAIMED: 'Go and pick up',
  PICKED_UP: 'On the way',
  DELIVERED_UNCONFIRMED: 'Waiting for the shelter to confirm',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  LOCKED: 'Locked: an admin will check it',
};

export function MyRunsTab(props: ViewProps) {
  const { snap, userId } = props;
  const mine = snap.pickups.filter((p) => p.volunteerId === userId && p.status !== 'ARCHIVED').sort(newest);
  const active = mine.filter((p) => ['CLAIMED', 'PICKED_UP', 'DELIVERED_UNCONFIRMED', 'LOCKED'].includes(p.status));
  const past = mine.filter((p) => !active.includes(p));
  return (
    <>
      <Card title="Your active runs">
        {active.length === 0 && <Empty>No active runs. Claim one from Tonight.</Empty>}
        {active.map((p) => <RunCard key={p.id} p={p} {...props} />)}
      </Card>
      {past.length > 0 && (
        <Card title="Past runs">
          {past.map((p) => (
            <div key={p.id} className="run past">
              <div>{p.quantity} {categoryLabel(p.category)} · {nameOf(snap.points, p.pointId)} → {nameOf(snap.shelters, p.shelterId)}</div>
              <Pill status={p.status}>{STATUS[p.status] ?? p.status}{p.status === 'DELIVERED' && p.deliveredQty !== p.quantity ? ` (${p.deliveredQty} accepted)` : ''}</Pill>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

function RunCard({ p, snap, notify }: { p: Pickup } & ViewProps) {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [accepted, setAccepted] = useState(p.quantity);
  const [rejected, setRejected] = useState(0);
  const [details, setDetails] = useState<{ address?: string | null; lat?: number | null; lng?: number | null; pointLat?: number | null; pointLng?: number | null } | null>(null);
  const need = snap.needs.find((n) => n.id === p.needId);
  const surplus = need && need.openQty < 0 ? Math.min(p.quantity, -need.openQty) : 0;
  const [moveQty, setMoveQty] = useState(surplus || p.quantity);
  const alternatives = snap.needs.filter(
    (n) => n.category === p.category && n.openQty > 0 && n.id !== p.needId && snap.shelters.find((s) => s.id === n.shelterId)?.approved,
  );
  const [target, setTarget] = useState(p.alertNeedId ?? alternatives[0]?.id ?? '');

  useEffect(() => {
    // Exact addresses come only from the Lambda, only for your own run.
    void client.queries.runDetails({ pickupId: p.id }).then((r) => {
      const d = r.data;
      if (d) setDetails({ address: d.shelterAddress, lat: d.shelterLat, lng: d.shelterLng, pointLat: d.pointLat, pointLng: d.pointLng });
    });
  }, [p.id, p.shelterId]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    notify(await run(client.mutations.advancePickup({ pickupId: p.id, action, ...extra })));
    setCode('');
    setBusy(false);
  };
  const maps = (lat?: number | null, lng?: number | null) => (lat && lng ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}` : null);
  const goTo = p.status === 'CLAIMED' ? maps(details?.pointLat, details?.pointLng) : maps(details?.lat, details?.lng);

  return (
    <div className={`run active ${p.alert ? 'alerted' : ''}`}>
      <div className="grow">
        <div className="row spread">
          <strong>{p.quantity} {categoryLabel(p.category)}</strong>
          <Pill status={p.status}>{STATUS[p.status] ?? p.status}</Pill>
        </div>
        <div>{nameOf(snap.points, p.pointId)} → {nameOf(snap.shelters, p.shelterId)}</div>
        {details?.address && <div className="small">📍 {details.address}</div>}
        {goTo && (
          <a className="small" href={goTo} target="_blank" rel="noreferrer">
            Open in Google Maps ({p.status === 'CLAIMED' ? 'pickup' : 'drop-off'})
          </a>
        )}

        {p.alert && (
          <div className="alert">
            ⚠️ {p.alert}
            {alternatives.length > 0 && (
              <div className="row">
                <span>Send</span>
                <input type="number" min={1} max={p.quantity} value={moveQty} onChange={(e) => setMoveQty(Number(e.target.value))} />
                <span>to</span>
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  {alternatives.map((n) => <option key={n.id} value={n.id}>{nameOf(snap.shelters, n.shelterId)} (needs {n.openQty})</option>)}
                </select>
                <button
                  disabled={busy || !target}
                  onClick={async () => {
                    setBusy(true);
                    notify(await run(client.mutations.reroutePickup({ pickupId: p.id, newNeedId: target, quantity: moveQty })));
                    setBusy(false);
                  }}
                >
                  Reroute
                </button>
              </div>
            )}
          </div>
        )}

        {p.status === 'CLAIMED' && (
          <div className="step">
            <label className="small">Pickup code from the collection point</label>
            <div className="row">
              <input className="code" inputMode="numeric" maxLength={4} placeholder="0000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              <button disabled={busy || code.length !== 4} onClick={() => act('PICKED_UP', { code })}>Confirm pickup</button>
              <button className="ghost" disabled={busy} onClick={() => act('CANCEL')}>Cancel run</button>
            </div>
          </div>
        )}

        {p.status === 'PICKED_UP' && (
          <div className="step">
            <label className="small">At the shelter: their drop code and what they accept</label>
            <div className="row">
              <input className="code" inputMode="numeric" maxLength={4} placeholder="0000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              <span className="small">Accepted</span>
              <input type="number" min={0} max={p.quantity} value={accepted} onChange={(e) => setAccepted(Number(e.target.value))} />
              <span className="small">Rejected (poor quality)</span>
              <input type="number" min={0} max={p.quantity} value={rejected} onChange={(e) => setRejected(Number(e.target.value))} />
            </div>
            <div className="row">
              <button disabled={busy || code.length !== 4} onClick={() => act('DELIVERED', { code, acceptedQty: accepted, rejectedQty: rejected })}>
                Confirm delivery
              </button>
              <button className="link small" disabled={busy} onClick={() => act('DELIVERED_UNCONFIRMED')}>
                Nobody with the app at the gate? Mark dropped off
              </button>
            </div>
            <div className="muted small">{SAFETY_EN}</div>
          </div>
        )}
      </div>
    </div>
  );
}
