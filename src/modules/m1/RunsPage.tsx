// M1 · Volunteer › Runs: your run with its handover code on top, then the runs
// that still need someone. By default the most urgent first (cold-first order
// from M3's shared/priority.ts, with a small penalty for long trips).
import { useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, countOf, suggestRuns } from '../../../shared/domain';
import type { LatLng, NeedRow, RunSuggestion, ShelterRow } from '../../../shared/domain';
import { priorityOf } from '../../../shared/priority';
import { SAFETY_EN } from '../../../shared/safety';
import { client, nameOf, newest, note, run } from '../../shell/data';
import type { Pickup, ViewProps } from '../../shell/data';
import { findLocation, roughWarning } from '../../shell/location';
import { CodeInput, Disc, Stepper, Toggle } from '../../shell/look';
import type { PageProps } from '../../shell/RoleApp';
import { Card, Chip, Directions, Empty, More, Phone } from '../../shell/ui';

const ACTIVE = ['PICKED_UP', 'CLAIMED', 'LOCKED', 'DELIVERED_UNCONFIRMED'];
const things = (quantity: number, category: string) => `${quantity} ${categoryLabel(category).toLowerCase()}`;

export function RunsPage(props: PageProps) {
  const { snap, userId } = props;
  const mine = snap.pickups.filter((p) => p.volunteerId === userId && p.status !== 'ARCHIVED').sort(newest);
  const active = mine.filter((p) => ACTIVE.includes(p.status)).sort((a, b) => ACTIVE.indexOf(a.status) - ACTIVE.indexOf(b.status));
  const past = mine.filter((p) => !ACTIVE.includes(p.status));
  return (
    <>
      {active.map((p) => <RunCard key={p.id} p={p} {...props} />)}
      <OpenRuns {...props} first={active.length === 0} />
      {past.length > 0 && (
        <More label="Past deliveries">
          <Card>
            {past.map((p) => (
              <div key={p.id} className="item">
                <span className="fill">
                  <b>{things(p.status === 'DELIVERED' ? (p.deliveredQty ?? p.quantity) : p.quantity, p.category)}</b>
                  <span className="small muted">{nameOf(snap.points, p.pointId)} → {nameOf(snap.shelters, p.shelterId)}</span>
                </span>
                <Chip tone={p.status === 'DELIVERED' ? 'ok' : ''}>{p.status === 'DELIVERED' ? 'Delivered' : 'Given back'}</Chip>
              </div>
            ))}
          </Card>
        </More>
      )}
    </>
  );
}

type Details = NonNullable<Awaited<ReturnType<typeof client.queries.runDetails>>['data']>;

function RunCard({ p, snap, notify }: { p: Pickup } & ViewProps) {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [details, setDetails] = useState<Details | null>(null);
  const need = snap.needs.find((n) => n.id === p.needId);
  const surplus = need && need.openQty < 0 ? Math.min(p.quantity, -need.openQty) : 0;
  const alternatives = snap.needs.filter(
    (n) => n.category === p.category && n.openQty > 0 && n.id !== p.needId && snap.shelters.find((s) => s.id === n.shelterId)?.approved,
  );
  const suggested = p.alertNeedId && alternatives.some((n) => n.id === p.alertNeedId) ? p.alertNeedId : (alternatives[0]?.id ?? '');
  const [moveQty, setMoveQty] = useState(surplus || p.quantity);
  const [target, setTarget] = useState(suggested);

  // When a change-of-plan alert arrives (or the load changes after a
  // reroute), fill the boxes from the new situation instead of keeping
  // what was typed for the old one.
  useEffect(() => {
    setMoveQty(surplus || p.quantity);
    setTarget(suggested);
    setRejected(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.alert, p.alertNeedId, p.quantity, p.shelterId]);

  useEffect(() => {
    // Exact addresses come only from the Lambda, only for your own run.
    void client.queries.runDetails({ pickupId: p.id }).then((r) => {
      if (r.data) setDetails(r.data);
    });
  }, [p.id, p.shelterId]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    const r = await run(client.mutations.advancePickup({ pickupId: p.id, action, ...extra }));
    notify(r);
    if (!r.ok && extra.code) setWrong((n) => n + 1);
    setCode('');
    setBusy(false);
  };
  const reroute = async () => {
    setBusy(true);
    notify(await run(client.mutations.reroutePickup({ pickupId: p.id, newNeedId: target, quantity: moveQty })));
    setBusy(false);
  };

  const collecting = p.status === 'CLAIMED';
  const carrying = p.status === 'PICKED_UP';
  const address = collecting ? details?.pointAddress : details?.shelterAddress;
  const received = Math.max(0, p.quantity - rejected);

  return (
    <section className="card sky run">
      <div className="card-head">
        <div>
          <h1>{things(p.quantity, p.category)}</h1>
          <div>{carrying ? nameOf(snap.shelters, p.shelterId) : `${nameOf(snap.points, p.pointId)} → ${nameOf(snap.shelters, p.shelterId)}`}</div>
          {(collecting || carrying) && address && <div className="small muted">{address}</div>}
        </div>
        {(collecting || carrying) && (
          <div className="links">
            <Directions lat={collecting ? details?.pointLat : details?.shelterLat} lng={collecting ? details?.pointLng : details?.shelterLng} />
            {carrying && <Phone number={details?.shelterPhone} />}
          </div>
        )}
      </div>

      {p.alert && (
        <div className="note">
          {p.alert}
          {(collecting || carrying) && alternatives.length > 0 && (
            <div className="row">
              <Stepper label="How many to send elsewhere" min={1} max={p.quantity} value={moveQty} onChange={setMoveQty} disabled={busy} />
              <select className="fill" aria-label="Send to" value={target} onChange={(e) => setTarget(e.target.value)}>
                {alternatives.map((n) => <option key={n.id} value={n.id}>{nameOf(snap.shelters, n.shelterId)}, needs {n.openQty}</option>)}
              </select>
              <button disabled={busy || !target || moveQty < 1 || moveQty > p.quantity} onClick={reroute}>Send there</button>
            </div>
          )}
        </div>
      )}

      {collecting && (
        <>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void act('PICKED_UP', { code }); }}>
            <span>Pickup code</span>
            <CodeInput label="Pickup code" wrong={wrong} value={code} onChange={setCode} disabled={busy} />
            <button disabled={busy || code.length !== 4}>Confirm</button>
          </form>
          <More>
            <button
              className="soft"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Give this delivery back? The ${things(p.quantity, p.category)} go back on the list for someone else.`)) void act('CANCEL');
              }}
            >
              Give run back
            </button>
          </More>
        </>
      )}

      {carrying && (
        <>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void act('DELIVERED', { code, acceptedQty: received, rejectedQty: rejected }); }}>
            <div className="row">
              <span className="fill">Drop code</span>
              <CodeInput label="Drop code" wrong={wrong} value={code} onChange={setCode} disabled={busy} />
            </div>
            <div className="row">
              <span className="fill">Not accepted</span>
              <Stepper label="Not accepted" max={p.quantity} value={rejected} onChange={setRejected} disabled={busy} />
            </div>
            <div className="row received">
              <span className="fill">Received</span>
              <span key={received} className="number pop">{received}</span>
            </div>
            <button className="big" disabled={busy || code.length !== 4}>Delivered</button>
          </form>
          <More>
            <p className="small">{SAFETY_EN}</p>
            <button className="soft" disabled={busy} onClick={() => act('DELIVERED_UNCONFIRMED')}>Nobody at the gate? Mark dropped off</button>
          </More>
        </>
      )}

      {p.status === 'DELIVERED_UNCONFIRMED' && <div className="row"><Chip tone="wait">Waiting for the shelter</Chip></div>}
      {p.status === 'LOCKED' && <div className="row"><Chip tone="bad">Locked. A coordinator will check it</Chip></div>}
    </section>
  );
}

const FIRST = 4;
const ALL = 10;
/** Score points lost per km of trip, capped, so a far run can still win on urgency. */
const KM_PENALTY = 0.5;
const MAX_PENALTY = 10;

/** Urgency minus a little for distance: the plan ranks by cold, wait, quantity and distance. */
function urgentOrder(list: RunSuggestion[]): RunSuggestion[] {
  const eff = (s: RunSuggestion) => s.score - Math.min(s.tripKm * KM_PENALTY, MAX_PENALTY);
  return [...list].sort((a, b) => eff(b) - eff(a));
}

function nearestOrder(list: RunSuggestion[]): RunSuggestion[] {
  return [...list].sort((a, b) => a.tripKm - b.tripKm);
}

function OpenRuns({ snap, notify, userLocation, onUserLocate, first }: PageProps & { first: boolean }) {
  // "Nearest" is on while we know where you are: your phone's location, or the place you searched above the map.
  const here: LatLng | undefined = userLocation ?? undefined;
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [all, setAll] = useState(false);
  const cancelLocate = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelLocate.current?.(), []);

  const suggestions = useMemo(() => {
    // Ask for more than we show, then order, so the sort can pull in runs
    // that would otherwise be cut off. Closed collection points take no new runs.
    const list = suggestRuns(
      snap.points.filter((p) => !p.closed),
      snap.shelters as ShelterRow[],
      snap.stock,
      snap.needs as NeedRow[],
      here,
      50,
      (n, s) => priorityOf({ openQty: n.openQty, urgentBy: n.urgentBy, minTempTonight: s.minTempTonight, lastDeliveredAt: s.lastDeliveredAt }),
    );
    return (here ? nearestOrder(list) : urgentOrder(list)).slice(0, ALL);
  }, [snap, here]);

  // Needs with nothing to carry to them: say why the list is empty.
  const verified = new Set(snap.shelters.filter((s) => s.approved && !s.closed).map((s) => s.id));
  const open = snap.needs.filter((n) => n.openQty > 0 && verified.has(n.shelterId));
  const waiting = open.length === 0 ? '' : open.length === 1 ? countOf(open[0].category, open[0].openQty) : 'items';

  function toggleNearest() {
    if (here) {
      onUserLocate(null);
      return;
    }
    cancelLocate.current?.();
    setFinding(true);
    cancelLocate.current = findLocation(
      (at, accuracyM) => {
        onUserLocate(at);
        setFinding(false);
        const rough = roughWarning(accuracyM);
        if (rough) notify(note(false, rough.replace('Click the map to set the exact spot.', 'Distances may be wrong; turn on location (Wi-Fi) or try on your phone.')));
      },
      () => {
        setFinding(false);
        notify(note(false, 'Could not get your location. Check the browser’s location permission.'));
      },
    );
  }

  async function claim(s: RunSuggestion, quantity: number, key: string) {
    setBusy(key);
    const r = await run(client.mutations.claimPickup({ pointId: s.pointId, needId: s.needId, quantity }));
    notify(r);
    if (r.ok) window.scrollTo({ top: 0, behavior: 'smooth' }); // your run, with its code, is on top now
    setBusy(null);
  }

  return (
    <Card
      title={first ? 'Pick one to deliver' : 'More to deliver'}
      actions={<Toggle on={!!here} disabled={finding} onChange={toggleNearest}>{finding ? 'Finding you…' : 'Nearest'}</Toggle>}
    >
      {suggestions.length === 0 && <Empty>{waiting ? `Shelters need ${waiting}, but no collection point has them in stock yet.` : 'Nothing to pick up right now.'}</Empty>}
      {suggestions.slice(0, all ? ALL : FIRST).map((s) => {
        const key = `${s.pointId}|${s.needId}`;
        const q = Math.min(qty[key] ?? s.quantity, s.quantity);
        const why = s.reasons.find((r) => /^(Cold|Needed|Deadline)/.test(r)) ?? s.reasons[0];
        return (
          <div key={key} className="item">
            <Disc>{s.quantity}</Disc>
            <span className="fill">
              <b className="row">{categoryLabel(s.category)}{why && <Chip tone="cold">{why}</Chip>}</b>
              <span className="small muted">{s.pointName} → {s.shelterName}, {Math.round(s.tripKm)} km</span>
            </span>
            <span className="actions">
              <Stepper label={`How many ${categoryLabel(s.category).toLowerCase()}`} min={1} max={s.quantity} value={q} onChange={(n) => setQty({ ...qty, [key]: n })} disabled={busy === key} />
              <button className="soft" disabled={!!busy} onClick={() => claim(s, q, key)}>{busy === key ? 'Claiming…' : 'Claim'}</button>
            </span>
          </div>
        );
      })}
      {suggestions.length > FIRST && <button className="text" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${suggestions.length - FIRST} more`}</button>}
    </Card>
  );
}
