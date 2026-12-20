// M1 · Admin › Overview: the numbers, and runs that look like leakage.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, nameOf, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

const HOURS_12 = 12 * 3600_000;

export function AdminOverview({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const verified = new Set(snap.shelters.filter((x) => x.approved).map((x) => x.id));
  const totalOpen = snap.needs.filter((x) => verified.has(x.shelterId)).reduce((n, x) => n + Math.max(0, x.openQty), 0);
  const moving = snap.pickups.filter((p) => p.status === 'CLAIMED' || p.status === 'PICKED_UP').length;
  const bedsFree = snap.shelters.filter((x) => x.approved).reduce((n, x) => n + (x.bedsFree ?? 0), 0);
  const old = (iso?: string | null) => !!iso && Date.now() - Date.parse(iso) > HOURS_12;
  const leaks = snap.pickups.filter(
    (p) =>
      p.status === 'LOCKED' ||
      (p.status === 'CLAIMED' && old(p.createdAt)) ||
      (p.status === 'PICKED_UP' && old(p.pickedUpAt ?? p.updatedAt)) ||
      (p.status === 'DELIVERED_UNCONFIRMED' && old(p.updatedAt)),
  );
  const resolve = async (pickupId: string, action: 'UNLOCK' | 'RETURN', ask: string) => {
    if (!window.confirm(ask)) return;
    setBusy(pickupId);
    notify(await run(client.mutations.advancePickup({ pickupId, action })));
    setBusy(null);
  };
  return (
    <>
      <div className="card stats">
        <div><b>{totalOpen}</b><span>items still needed</span></div>
        <div><b>{moving}</b><span>runs moving</span></div>
        <div><b>{bedsFree}</b><span>beds free</span></div>
      </div>
      <Card title="Check these runs">
        <p className="muted small">
          Locked after wrong codes, claimed over 12 hours ago and never picked up, picked up over 12 hours ago and never delivered, or dropped off without the shelter confirming.
        </p>
        {leaks.length === 0 ? (
          <Empty>Nothing suspicious.</Empty>
        ) : (
          leaks.map((p) => (
            <div key={p.id} className="run">
              <div className="grow">
                {p.quantity} {categoryLabel(p.category)} · {p.volunteerName} · {nameOf(snap.points, p.pointId)} → {nameOf(snap.shelters, p.shelterId)}
                <div className="muted small">since {timeIST(p.updatedAt)}</div>
              </div>
              <Pill status={p.status} />
              {p.status === 'LOCKED' && (
                <div className="row tight">
                  <button
                    className="small"
                    disabled={busy === p.id}
                    onClick={() => resolve(p.id, 'UNLOCK', 'Unlock this run? Both places get new codes; read them out again.')}
                  >
                    Unlock
                  </button>
                  <button
                    className="small ghost"
                    disabled={busy === p.id}
                    onClick={() => resolve(p.id, 'RETURN', `Cancel this run and put the ${p.quantity} items back in stock?`)}
                  >
                    Return items
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </Card>
    </>
  );
}

type Private = { address?: string | null; phone?: string | null; lat?: number | null; lng?: number | null };

export function VerifyShelters({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [priv, setPriv] = useState<Record<string, Private>>({});
  const pending = snap.shelters.filter((s) => !s.approved && !s.rejected && !s.closed);
  const verified = snap.shelters.filter((s) => s.approved);
  const rejected = snap.shelters.filter((s) => s.rejected);
  const pendingKey = pending.map((s) => s.id).join(',');

  useEffect(() => {
    // Coordinators may read the private record: exact address and phone, for the check call or visit.
    const ids = pendingKey ? pendingKey.split(',') : [];
    void Promise.all(ids.map((id) => client.models.ShelterPrivate.get({ id }).then((r) => [id, r.data] as const))).then((rows) => {
      const out: Record<string, Private> = {};
      for (const [id, d] of rows) if (d) out[id] = { address: d.address, phone: d.phone, lat: d.lat, lng: d.lng };
      setPriv(out);
    });
  }, [pendingKey]);

  const decide = async (shelterId: string, approved: boolean, rejectedFlag: boolean, ask: string | null) => {
    if (ask && !window.confirm(ask)) return;
    setBusy(shelterId);
    notify(await run(client.mutations.approveShelter({ shelterId, approved, rejected: rejectedFlag })));
    setBusy(null);
  };

  return (
    <>
      <Card title="Shelters waiting for verification">
        <p className="muted small">Call or visit to check a new shelter is real before volunteers can send supplies or people to it.</p>
        {pending.length === 0 && <Empty>None.</Empty>}
        {pending.map((s) => {
          const d = priv[s.id];
          return (
            <div key={s.id} className="run">
              <div className="grow">
                <strong>{s.name}</strong>
                <div className="muted small">{s.area} · registered {timeIST(s.createdAt)}</div>
                {d?.address && <div className="small">📍 {d.address}</div>}
                {d?.phone ? <div className="small">📞 <a href={`tel:${d.phone}`}>{d.phone}</a></div> : <div className="small muted">No phone given</div>}
                {d?.lat && d?.lng && (
                  <a className="small" href={`https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`} target="_blank" rel="noreferrer">
                    See the pin on Google Maps
                  </a>
                )}
              </div>
              <div className="row tight">
                <button disabled={busy === s.id} onClick={() => decide(s.id, true, false, `Verify ${s.name}? Volunteers can then send supplies and people there.`)}>
                  Verify
                </button>
                <button className="ghost" disabled={busy === s.id} onClick={() => decide(s.id, false, true, `Reject ${s.name}? It will not get runs or rescues.`)}>
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      </Card>
      {(verified.length > 0 || rejected.length > 0) && (
        <Card title="Decided">
          {[...verified, ...rejected].map((s) => (
            <div key={s.id} className="run past">
              <div className="grow">
                {s.name} <span className="muted small">{s.area}</span>
              </div>
              <Pill status={s.approved ? 'delivered' : 'cancelled'}>{s.approved ? 'verified' : 'rejected'}</Pill>
              <button
                className="small ghost"
                disabled={busy === s.id}
                onClick={() =>
                  decide(s.id, false, false, s.approved ? `Undo verifying ${s.name}? It stops getting new runs and rescues.` : `Undo rejecting ${s.name}?`)
                }
              >
                Undo
              </button>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
