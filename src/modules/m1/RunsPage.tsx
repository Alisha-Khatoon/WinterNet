// M1 · Volunteer › Runs: your run with its handover code on top, then the runs
// that still need someone. By default the most urgent first (cold-first order
// from M3's shared/priority.ts, with a small penalty for long trips).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { categoryLabel, countOf, suggestRuns } from '../../../shared/domain';
import type { LatLng, NeedRow, RunSuggestion, ShelterRow } from '../../../shared/domain';
import { priorityOf } from '../../../shared/priority';
import { SAFETY_EN } from '../../../shared/safety';
import { client, nameOf, newest, note, run } from '../../shell/data';
import type { Pickup, ViewProps } from '../../shell/data';
import { findLocation, roughWarning } from '../../shell/location';
import { CodeInput, ItemPicture, Stepper, Toggle } from '../../shell/look';
import type { PageProps } from '../../shell/RoleApp';
import { Card, Chip, Directions, Empty, More, Phone } from '../../shell/ui';

const ACTIVE = ['PICKED_UP', 'CLAIMED', 'LOCKED', 'DELIVERED_UNCONFIRMED'];
const things = (quantity: number, category: string) => countOf(category, quantity);

export function RunsPage(props: PageProps) {
  const { snap, userId } = props;
  const mine = snap.pickups.filter((p) => p.volunteerId === userId && p.status !== 'ARCHIVED').sort(newest);
  const active = mine.filter((p) => ACTIVE.includes(p.status)).sort((a, b) => ACTIVE.indexOf(a.status) - ACTIVE.indexOf(b.status));
  const past = mine.filter((p) => !ACTIVE.includes(p.status));
  return (
    <>
      {active.length > 0 && (
        <Card title="Your runs" className="jobs">
          {stopsOf(tripsOf(active)).map((stop, n) => (
            <div key={stop.key} className="stop">
              <div className="stop-head">
                <span className={`job-step ${stop.tone}`}>{stop.step}</span>
                <b>{nameOf(stop.tone === 'pick' ? snap.points : snap.shelters, stop.placeId)}</b>
              </div>
              {stop.groups.map((g, i) =>
                g.length > 1 ? <TripCard key={g[0].tripId} runs={g} first={n === 0 && i === 0} {...props} /> : <RunCard key={g[0].id} p={g[0]} first={n === 0 && i === 0} {...props} />,
              )}
            </div>
          ))}
        </Card>
      )}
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

/**
 * Runs claimed together (one tripId) and at the same step make one trip card;
 * a run with an alert, or one ahead or behind the rest, gets its own card.
 */
function tripsOf(runs: Pickup[]): Pickup[][] {
  const out: Pickup[][] = [];
  const open = new Map<string, Pickup[]>();
  for (const p of runs) {
    const together = p.tripId && !p.alert && (p.status === 'CLAIMED' || p.status === 'PICKED_UP');
    const key = together ? `${p.tripId}|${p.status}` : '';
    const g = key ? open.get(key) : undefined;
    if (g) g.push(p);
    else {
      const fresh = [p];
      out.push(fresh);
      if (key) open.set(key, fresh);
    }
  }
  return out;
}

/** Runs grouped by the place you go next, as delivery apps list the stops of a batch. */
function stopsOf(groups: Pickup[][]) {
  const out: { key: string; placeId: string; step: string; tone: 'pick' | 'drop' | 'wait'; groups: Pickup[][] }[] = [];
  for (const g of groups) {
    const p = g[0];
    const tone = p.status === 'CLAIMED' ? 'pick' : p.status === 'PICKED_UP' ? 'drop' : 'wait';
    const placeId = tone === 'pick' ? p.pointId : p.shelterId;
    const key = `${tone}|${placeId}`;
    const stop = out.find((x) => x.key === key);
    if (stop) stop.groups.push(g);
    else out.push({ key, placeId, tone, step: tone === 'pick' ? 'Pick up at' : tone === 'drop' ? 'Deliver to' : 'Waiting at', groups: [g] });
  }
  return out;
}

type Details = NonNullable<Awaited<ReturnType<typeof client.queries.runDetails>>['data']>;

/**
 * One run you are doing, listed as delivery apps list their jobs: one short
 * row (what, from → to, the step); open it for the address and the code.
 */
function Job({ open, category, what, sub, note, children }: {
  open: boolean;
  category: string;
  what: string;
  /** The other end of the run: "for <shelter>" or "from <point>". */
  sub: string;
  /** A short flag at the end of the row, such as a change of plan. */
  note?: string;
  children: ReactNode;
}) {
  return (
    <details className="job" open={open}>
      <summary>
        <ItemPicture category={category} size={32} />
        <span className="fill">
          <b>{what}</b>
          <span className="small muted">{sub}</span>
        </span>
        {note && <span className="job-step wait">{note}</span>}
      </summary>
      <div className="job-body">{children}</div>
    </details>
  );
}

/** The address of this stop, with directions and (at a shelter) a phone number. */
function Where({ address, lat, lng, phone }: { address?: string | null; lat?: number | null; lng?: number | null; phone?: string | null }) {
  return (
    <div className="job-where">
      <span className="fill small muted">{address}</span>
      <Directions lat={lat} lng={lng} />
      <Phone number={phone}>Call</Phone>
    </div>
  );
}

/** The 4-digit code from the person at the counter, and the button that uses it, on one line. */
function CodeRow({ label, button, code, setCode, wrong, busy, onDone }: {
  label: string;
  button: string;
  code: string;
  setCode: (c: string) => void;
  wrong: number;
  busy: boolean;
  onDone: () => void;
}) {
  return (
    <form className="code-row" onSubmit={(e) => { e.preventDefault(); onDone(); }}>
      <CodeInput label={label} wrong={wrong} value={code} onChange={setCode} disabled={busy} />
      <button disabled={busy || code.length !== 4}>{button}</button>
    </form>
  );
}

const askFor = (collecting: boolean, name: string | null | undefined, trip = false) =>
  `Ask for the ${collecting ? 'pickup' : 'drop'} code${trip ? ' (one for all items)' : ''}. Your name: ${name ?? 'Volunteer'}.`;

function RunCard({ p, first, snap, notify }: { p: Pickup; first: boolean } & ViewProps) {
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

  const point = nameOf(snap.points, p.pointId);
  const shelter = nameOf(snap.shelters, p.shelterId);
  const what = things(p.quantity, p.category);

  return (
    <Job
      open={first || !!p.alert}
      category={p.category}
      what={what}
      sub={collecting ? `for ${shelter}` : `from ${point}`}
      note={p.alert ? 'Plan changed' : p.status === 'LOCKED' ? 'Locked' : undefined}
    >
      {(collecting || carrying) && (
        <Where
          address={address}
          lat={collecting ? details?.pointLat : details?.shelterLat}
          lng={collecting ? details?.pointLng : details?.shelterLng}
          phone={carrying ? details?.shelterPhone : null}
        />
      )}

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

      {(collecting || carrying) && <p className="small muted">{askFor(collecting, p.volunteerName)}</p>}

      {collecting && (
        <>
          <CodeRow label="Pickup code" button="Picked up" code={code} setCode={setCode} wrong={wrong} busy={busy} onDone={() => void act('PICKED_UP', { code })} />
          <div className="run-extras">
            <More>
              <button
                className="soft"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Give this delivery back? The ${what} go back on the list for someone else.`)) void act('CANCEL');
                }}
              >
                Give run back
              </button>
            </More>
          </div>
        </>
      )}

      {carrying && (
        <>
          <CodeRow label="Drop code" button="Delivered" code={code} setCode={setCode} wrong={wrong} busy={busy} onDone={() => void act('DELIVERED', { code, acceptedQty: received, rejectedQty: rejected })} />
          <div className="run-extras">
            <More label={rejected ? `${rejected} not accepted` : 'Some not accepted?'}>
              <div className="row">
                <span className="fill">Not accepted (shelter gets {received})</span>
                <Stepper label="Not accepted" max={p.quantity} value={rejected} onChange={setRejected} disabled={busy} />
              </div>
            </More>
            <More label="Nobody there?">
              <p className="small">{SAFETY_EN}</p>
              <button className="soft" disabled={busy} onClick={() => act('DELIVERED_UNCONFIRMED')}>Mark dropped off</button>
            </More>
          </div>
        </>
      )}

      {p.status === 'DELIVERED_UNCONFIRMED' && <div className="row"><Chip tone="wait">Waiting for the shelter</Chip></div>}
      {p.status === 'LOCKED' && <div className="row"><Chip tone="bad">Locked. A coordinator will check it</Chip></div>}
    </Job>
  );
}

/** A trip: several items from one point to one shelter, one code at each end. */
function TripCard({ runs, first, snap, notify }: { runs: Pickup[]; first: boolean } & ViewProps) {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(0);
  const [rejected, setRejected] = useState<Record<string, number>>({});
  const [details, setDetails] = useState<Details | null>(null);
  const p = runs[0];
  const collecting = p.status === 'CLAIMED';
  const point = nameOf(snap.points, p.pointId);
  const shelter = nameOf(snap.shelters, p.shelterId);
  const list = runs.map((r) => things(r.quantity, r.category)).join(', ');

  useEffect(() => {
    void client.queries.runDetails({ pickupId: p.id }).then((r) => {
      if (r.data) setDetails(r.data);
    });
  }, [p.id, p.shelterId]);

  /** The same step for every item of the trip; stops at the first that fails. */
  const act = async (action: string, extra: (r: Pickup) => Record<string, unknown> = () => ({}), done = '') => {
    setBusy(true);
    let failed = null;
    for (const r of runs) {
      const res = await run(client.mutations.advancePickup({ pickupId: r.id, action, ...extra(r) }));
      if (!res.ok) {
        failed = res;
        break;
      }
    }
    if (failed) {
      notify(failed);
      if (code) setWrong((n) => n + 1);
    } else if (done) notify(note(true, done));
    setCode('');
    setBusy(false);
  };

  const address = collecting ? details?.pointAddress : details?.shelterAddress;
  const notAccepted = runs.reduce((n, r) => n + (rejected[r.id] ?? 0), 0);
  return (
    <Job open={first} category={p.category} what={list} sub={`${collecting ? `for ${shelter}` : `from ${point}`} · one trip`}>
      <Where
        address={address}
        lat={collecting ? details?.pointLat : details?.shelterLat}
        lng={collecting ? details?.pointLng : details?.shelterLng}
        phone={collecting ? null : details?.shelterPhone}
      />
      <p className="small muted">{askFor(collecting, p.volunteerName, true)}</p>

      {collecting ? (
        <>
          <CodeRow label="Pickup code" button="Picked up" code={code} setCode={setCode} wrong={wrong} busy={busy} onDone={() => void act('PICKED_UP', () => ({ code }), `Picked up ${list}.`)} />
          <div className="run-extras">
            <More>
              <button
                className="soft"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Give this trip back? The ${list} go back on the list for someone else.`)) void act('CANCEL', undefined, 'Trip given back.');
                }}
              >
                Give trip back
              </button>
            </More>
          </div>
        </>
      ) : (
        <>
          <CodeRow
            label="Drop code"
            button="Delivered"
            code={code}
            setCode={setCode}
            wrong={wrong}
            busy={busy}
            onDone={() => void act('DELIVERED', (r) => ({ code, acceptedQty: r.quantity - (rejected[r.id] ?? 0), rejectedQty: rejected[r.id] ?? 0 }), `Delivered ${list}.`)}
          />
          <div className="run-extras">
            <More label={notAccepted ? `${notAccepted} not accepted` : 'Some not accepted?'}>
              {runs.map((r) => (
                <div key={r.id} className="row">
                  <span className="fill">{categoryLabel(r.category)} not accepted</span>
                  <Stepper label={`${categoryLabel(r.category)} not accepted`} max={r.quantity} value={rejected[r.id] ?? 0} onChange={(n) => setRejected({ ...rejected, [r.id]: n })} disabled={busy} />
                </div>
              ))}
            </More>
            <More label="Nobody there?">
              <p className="small">{SAFETY_EN}</p>
              <button className="soft" disabled={busy} onClick={() => act('DELIVERED_UNCONFIRMED', undefined, 'Marked as dropped off.')}>Mark dropped off</button>
            </More>
          </div>
        </>
      )}
    </Job>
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

  // One card per trip: what one collection point can take to one shelter.
  const trips = useMemo(() => {
    const by = new Map<string, RunSuggestion[]>();
    for (const s of suggestions) {
      const k = `${s.pointId}|${s.shelterId}`;
      by.set(k, [...(by.get(k) ?? []), s]);
    }
    return [...by.entries()].map(([key, list]) => ({ key, list }));
  }, [suggestions]);
  const howMany = (s: RunSuggestion) => Math.min(qty[`${s.pointId}|${s.needId}`] ?? s.quantity, s.quantity);

  /** Claims the whole trip at once: one pickup code and one drop code for all of it. */
  async function claim(key: string, list: RunSuggestion[]) {
    const take = list.filter((s) => howMany(s) > 0);
    if (!take.length) return;
    setBusy(key);
    const r = await run(client.mutations.claimTrip({ pointId: take[0].pointId, needIds: take.map((s) => s.needId), quantities: take.map(howMany) }));
    notify(r);
    if (r.ok) window.scrollTo({ top: 0, behavior: 'smooth' }); // your trip, with what to do, is on top now
    setBusy(null);
  }

  return (
    <Card
      title={first ? 'Pick one to deliver' : 'More to deliver'}
      actions={<Toggle on={!!here} disabled={finding} onChange={toggleNearest}>{finding ? 'Finding you…' : 'Sort by: Nearest'}</Toggle>}
    >
      {suggestions.length === 0 && <Empty>{waiting ? `Shelters need ${waiting}, but no collection point has them in stock yet.` : 'Nothing to pick up right now.'}</Empty>}
      {trips.slice(0, all ? ALL : FIRST).map(({ key, list }) => {
        const s0 = list[0];
        const taking = list.filter((s) => howMany(s) > 0).length;
        return (
          <div key={key} className="trip">
            <div className="trip-head">
              <b>{s0.pointName} → {s0.shelterName}</b>
              <span className="small muted">{Math.round(s0.tripKm)} km</span>
            </div>
            {list.map((s) => {
              const k = `${s.pointId}|${s.needId}`;
              const why = s.reasons.find((r) => /^(Cold|Needed|Deadline)/.test(r)) ?? s.reasons[0];
              return (
                <div key={k} className="item">
                  <ItemPicture category={s.category} size={36} />
                  <span className="fill">
                    <b>{categoryLabel(s.category)}</b>
                    {why && <span className="small muted">{why}</span>}
                  </span>
                  <Stepper label={`How many ${categoryLabel(s.category).toLowerCase()}`} min={list.length > 1 ? 0 : 1} max={s.quantity} value={howMany(s)} onChange={(n) => setQty({ ...qty, [k]: n })} disabled={!!busy} />
                </div>
              );
            })}
            <button disabled={!!busy || taking === 0} onClick={() => claim(key, list)}>{busy === key ? 'Claiming…' : taking > 1 ? `Claim all ${taking}` : 'Claim'}</button>
          </div>
        );
      })}
      {trips.length > FIRST && <button className="text" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${trips.length - FIRST} more`}</button>}
    </Card>
  );
}
