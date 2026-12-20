// M1 · Coordinator › Tonight: the numbers, what needs a decision, and what is
// happening right now.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, clock, nameOf, newest, run } from '../../shell/data';
import type { Change, Pickup, Snapshot, ViewProps } from '../../shell/data';
import { Count, Disc, Icon } from '../../shell/look';
import type { PageProps } from '../../shell/RoleApp';
import { Card, Chip, Empty, More, Phone } from '../../shell/ui';

const HOUR = 3600_000;
const older = (iso: string | null | undefined, ms: number) => !!iso && Date.now() - Date.parse(iso) > ms;
const things = (quantity: number, category: string) => `${quantity} ${categoryLabel(category).toLowerCase()}`;

/** Across the top of the page, above the map too. */
export function Totals({ snap }: { snap: Snapshot }) {
  const verified = new Set(snap.shelters.filter((x) => x.approved).map((x) => x.id));
  const needed = snap.needs.filter((x) => verified.has(x.shelterId)).reduce((n, x) => n + Math.max(0, x.openQty), 0);
  const moving = snap.pickups.filter((p) => p.status === 'CLAIMED' || p.status === 'PICKED_UP').length;
  const beds = snap.shelters.filter((x) => x.approved).reduce((n, x) => n + (x.bedsFree ?? 0), 0);
  const delivered = snap.pickups
    .filter((p) => p.status === 'DELIVERED' && p.deliveredAt && !older(p.deliveredAt, 7 * 24 * HOUR))
    .reduce((n, p) => n + (p.deliveredQty ?? 0), 0);
  const tiles = [
    { look: 'peach', tone: '#b4432b', icon: 'box', n: needed, label: 'needed' },
    { look: 'sky', tone: 'var(--blue)', icon: 'route', n: moving, label: 'on the way' },
    { look: 'butter', tone: '#8a5a00', icon: 'bed', n: beds, label: 'beds free' },
    { look: 'mint', tone: 'var(--green)', icon: 'house', n: delivered, label: 'delivered' },
  ] as const;
  return (
    <div className="totals">
      {tiles.map((t) => (
        <div key={t.label} className={t.look} style={{ '--tone': t.tone }}>
          <Disc tone="white"><Icon name={t.icon} size={24} /></Disc>
          <span><span className="number"><Count value={t.n} /></span>{t.label}</span>
        </div>
      ))}
    </div>
  );
}

export function CoordinatorPage(props: PageProps) {
  return (
    <>
      <ToCheck {...props} />
      <Live {...props} />
      <MoreLists {...props} />
    </>
  );
}

type Private = { address?: string | null; phone?: string | null; lat?: number | null; lng?: number | null };

/** Runs that look like leakage: locked after wrong codes, or stuck for 12 hours. */
function problem(p: Pickup): string | null {
  if (p.status === 'LOCKED') return 'Locked after wrong codes';
  if (p.status === 'CLAIMED' && older(p.createdAt, 12 * HOUR)) return 'Not picked up for 12 hours';
  if (p.status === 'PICKED_UP' && older(p.pickedUpAt ?? p.updatedAt, 12 * HOUR)) return 'Not delivered for 12 hours';
  if (p.status === 'DELIVERED_UNCONFIRMED' && older(p.updatedAt, 12 * HOUR)) return 'Shelter has not confirmed it';
  return null;
}

function ToCheck({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [priv, setPriv] = useState<Record<string, Private>>({});
  const pending = snap.shelters.filter((s) => !s.approved && !s.rejected && !s.closed);
  const pendingKey = pending.map((s) => s.id).join(',');
  const stuck = snap.pickups.filter((p) => problem(p));

  useEffect(() => {
    // Coordinators may read the private record: exact address and phone, for the check call or visit.
    const ids = pendingKey ? pendingKey.split(',') : [];
    void Promise.all(ids.map((id) => client.models.ShelterPrivate.get({ id }).then((r) => [id, r.data] as const))).then((rows) => {
      const out: Record<string, Private> = {};
      for (const [id, d] of rows) if (d) out[id] = { address: d.address, phone: d.phone, lat: d.lat, lng: d.lng };
      setPriv(out);
    });
  }, [pendingKey]);

  const act = async (id: string, ask: string, action: () => Promise<Change>) => {
    if (!window.confirm(ask)) return;
    setBusy(id);
    notify(await action());
    setBusy(null);
  };
  const decide = (shelterId: string, approved: boolean, ask: string) =>
    act(shelterId, ask, () => run(client.mutations.approveShelter({ shelterId, approved, rejected: !approved })));
  const resolve = (pickupId: string, action: 'UNLOCK' | 'RETURN', ask: string) =>
    act(pickupId, ask, () => run(client.mutations.advancePickup({ pickupId, action })));

  return (
    <Card title="To check">
      {pending.length + stuck.length === 0 && <Empty>All checked.</Empty>}
      {pending.map((s) => {
        const d = priv[s.id];
        return (
          <div key={s.id} className="item">
            <span className="fill">
              <b>{s.name}</b>
              <span className="small muted">New shelter, {d?.address ?? s.area}</span>
              <span className="row small">
                <Phone number={d?.phone} />
                {d?.lat && d?.lng && <a className="go" href={`https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`} target="_blank" rel="noreferrer"><Icon name="pin" />Map</a>}
              </span>
            </span>
            <span className="actions">
              <button disabled={busy === s.id} onClick={() => decide(s.id, true, `Verify ${s.name}? Volunteers can then send supplies and people there.`)}>Verify</button>
              <button className="soft" disabled={busy === s.id} onClick={() => decide(s.id, false, `Reject ${s.name}? It will not get runs or rescues.`)}>Reject</button>
            </span>
          </div>
        );
      })}
      {stuck.map((p) => (
        <div key={p.id} className="item">
          <span className="fill">
            <b>{things(p.quantity, p.category)}</b>
            <span className="small muted">{problem(p)}, {p.volunteerName}</span>
          </span>
          {p.status === 'LOCKED' && (
            <span className="actions">
              <button className="soft" disabled={busy === p.id} onClick={() => resolve(p.id, 'UNLOCK', 'Unlock this run? Both places get new codes; read them out again.')}>Unlock</button>
              <button className="white" disabled={busy === p.id} onClick={() => resolve(p.id, 'RETURN', `Cancel this run and put the ${p.quantity} items back in stock?`)}>Return</button>
            </span>
          )}
        </div>
      ))}
    </Card>
  );
}

const dot = (text: string) => (/report/.test(text) ? 'var(--red)' : /deliver/.test(text) ? '#3cc08c' : /claim|picked/.test(text) ? '#ffc845' : '#56b6ec');

/** Everything that happens while the page is open, after what happened just before. */
function Live({ snap, feed }: PageProps) {
  const seen = new Set(feed.map((c) => c.refId));
  const before = [
    ...snap.pickups.filter((p) => !seen.has(p.id)).flatMap((p) => {
      const what = things(p.status === 'DELIVERED' ? (p.deliveredQty ?? p.quantity) : p.quantity, p.category);
      if (p.status === 'DELIVERED' && p.deliveredAt) return [{ id: p.id, at: p.deliveredAt, text: `${what} delivered to ${nameOf(snap.shelters, p.shelterId)}` }];
      if (p.status === 'PICKED_UP' && p.pickedUpAt) return [{ id: p.id, at: p.pickedUpAt, text: `${what} picked up for ${nameOf(snap.shelters, p.shelterId)}` }];
      return p.status === 'CLAIMED' && p.createdAt ? [{ id: p.id, at: p.createdAt, text: `${what} claimed for ${nameOf(snap.shelters, p.shelterId)}` }] : [];
    }),
    ...snap.reports.filter((r) => r.createdAt && !seen.has(r.id)).map((r) => ({ id: r.id, at: r.createdAt!, text: `${r.headCount} ${r.headCount === 1 ? 'person' : 'people'} reported sleeping out` })),
  ];
  const list = [...feed.map((c) => ({ id: `${c.at} ${c.refId ?? ''} ${c.message}`, at: c.at, text: c.activity ?? c.message })), ...before]
    .filter((x) => !older(x.at, 24 * HOUR))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 12);
  return (
    <Card title="Live">
      {list.length === 0 ? (
        <Empty>Quiet so far.</Empty>
      ) : (
        <ul className="feed" aria-live="polite">
          {list.map((x) => (
            <li key={x.id} style={{ '--dot': dot(x.text) }}>
              <span className="fill">{x.text}</span>
              <span className="small muted">{clock(x.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Rarely needed: undo a decision, close a false street report. */
function MoreLists({ snap, notify }: ViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const decided = [...snap.shelters.filter((s) => s.approved), ...snap.shelters.filter((s) => s.rejected)];
  const reports = snap.reports.filter((r) => r.status !== 'EXPIRED' && r.status !== 'RESOLVED').sort(newest);

  const act = async (id: string, ask: string, action: () => Promise<Change>) => {
    if (!window.confirm(ask)) return;
    setBusy(id);
    notify(await action());
    setBusy(null);
  };

  return (
    <>
      {reports.length > 0 && (
        <More label={`Street reports (${reports.length})`}>
          <Card>
            {reports.map((r) => (
              <div key={r.id} className="item">
                <Disc tone="red">{r.headCount}</Disc>
                <span className="fill">
                  <b>{r.note || 'No details'}</b>
                  <span className="small muted">{r.shelterId ? `${r.bedsHeld} beds held at ${nameOf(snap.shelters, r.shelterId)} by ${r.rescuerName}` : 'Waiting for a rescuer'}</span>
                </span>
                {r.medical && <Chip tone="bad">Warning signs</Chip>}
                <button
                  className="soft"
                  disabled={busy === r.id}
                  onClick={() =>
                    act(
                      r.id,
                      r.status === 'HELD'
                        ? `Close this report? The ${r.bedsHeld} held beds go back to the shelter.`
                        : 'Close this report? Use this for a false report or one that is dealt with.',
                      () => run(client.mutations.updateRescue({ reportId: r.id, action: 'RESOLVE' })),
                    )
                  }
                >
                  Close
                </button>
              </div>
            ))}
          </Card>
        </More>
      )}
      {decided.length > 0 && (
        <More label={`Checked shelters (${decided.length})`}>
          <Card>
            {decided.map((s) => (
              <div key={s.id} className="item">
                <span className="fill"><b>{s.name}</b></span>
                <Chip tone={s.approved ? 'ok' : 'bad'}>{s.approved ? 'Verified' : 'Rejected'}</Chip>
                <button
                  className="soft"
                  disabled={busy === s.id}
                  onClick={() =>
                    act(
                      s.id,
                      s.approved ? `Undo verifying ${s.name}? It stops getting new runs and rescues.` : `Undo rejecting ${s.name}?`,
                      () => run(client.mutations.approveShelter({ shelterId: s.id, approved: false, rejected: false })),
                    )
                  }
                >
                  Undo
                </button>
              </div>
            ))}
          </Card>
        </More>
      )}
    </>
  );
}
