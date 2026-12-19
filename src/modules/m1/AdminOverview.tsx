// M1 · Admin › Overview: the numbers, and runs that look like leakage.
import { useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, nameOf, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

const HOURS_12 = 12 * 3600_000;

export function AdminOverview({ snap }: ViewProps) {
  const totalStock = snap.stock.reduce((n, s) => n + Math.max(0, s.quantity), 0);
  const totalOpen = snap.needs.reduce((n, x) => n + Math.max(0, x.openQty), 0);
  const delivered = snap.pickups.filter((p) => p.status === 'DELIVERED').reduce((n, p) => n + (p.deliveredQty ?? 0), 0);
  const moving = snap.pickups.filter((p) => p.status === 'CLAIMED' || p.status === 'PICKED_UP').length;
  const bedsFree = snap.shelters.reduce((n, s) => n + (s.bedsFree ?? 0), 0);
  const old = (iso?: string | null) => !!iso && Date.now() - Date.parse(iso) > HOURS_12;
  const leaks = snap.pickups.filter(
    (p) => p.status === 'LOCKED' || (p.status === 'CLAIMED' && old(p.createdAt)) || (p.status === 'DELIVERED_UNCONFIRMED' && old(p.updatedAt)),
  );
  return (
    <>
      <div className="card stats">
        <div><b>{totalStock}</b><span>items in stock</span></div>
        <div><b>{totalOpen}</b><span>items still needed</span></div>
        <div><b>{moving}</b><span>runs moving</span></div>
        <div><b>{delivered}</b><span>items confirmed</span></div>
        <div><b>{bedsFree}</b><span>beds free</span></div>
      </div>
      <Card title="Check these runs">
        <p className="muted small">Locked after wrong codes, claimed over 12 hours ago and never picked up, or dropped off without the shelter confirming.</p>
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
            </div>
          ))
        )}
      </Card>
    </>
  );
}

export function VerifyShelters({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState(false);
  const pending = snap.shelters.filter((s) => !s.approved);
  return (
    <Card title="Shelters waiting for verification">
      <p className="muted small">Check a new shelter is real (a call or a visit) before volunteers can send supplies to it.</p>
      {pending.length === 0 && <Empty>None.</Empty>}
      {pending.map((s) => (
        <div key={s.id} className="run">
          <div><strong>{s.name}</strong><div className="muted small">{s.area}</div></div>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              notify(await run(client.mutations.approveShelter({ shelterId: s.id, approved: true })));
              setBusy(false);
            }}
          >
            Verify
          </button>
        </div>
      ))}
    </Card>
  );
}
