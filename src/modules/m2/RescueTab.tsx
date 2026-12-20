// M2 · Volunteer › Rescue: night-rescue mode. Open reports nearby, hold
// beds for the people found (race-safe), triage for hypothermia.
import { useEffect, useState } from 'react';
import { haversineKm } from '../../../shared/domain';
import { HOLD_MINUTES, TRIAGE_SIGNS } from '../../../shared/rescue';
import { client, nameOf, newest, run } from '../../shell/data';
import type { StreetReport, ViewProps } from '../../shell/data';
import { Disc, Icon, Stepper, Toggle } from '../../shell/look';
import { Card, Chip, Directions, Empty, Phone } from '../../shell/ui';

const KEY = 'winternet.rescueMode';
const readMode = () => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

/** The signs from shared/rescue.ts in two or three words. The full text is in the tooltip. */
const SHORT: Record<string, string> = {
  CONFUSION: 'Confused',
  SLURRED: 'Slurred speech',
  DROWSY: 'Very drowsy',
  FUMBLING: 'Fumbling hands',
  NO_SHIVER: 'Stopped shivering',
  CANT_STAND: 'Can’t stand',
  BABY_RED_SKIN: 'Baby, cold red skin',
};

export function RescueTab(props: ViewProps) {
  const { snap, userId } = props;
  const [on, setOn] = useState(readMode);
  const toggle = () => {
    const v = !on;
    setOn(v);
    try {
      localStorage.setItem(KEY, v ? 'on' : 'off');
    } catch {
      /* private mode: just keep it in memory */
    }
  };
  const mine = snap.reports.filter((r) => r.rescuerId === userId && r.status === 'HELD');
  const open = snap.reports.filter((r) => r.status === 'OPEN').sort(newest);

  return (
    <>
      <div className="page-head">
        <span className="fill">
          <h1>Night rescue</h1>
          <span className="small muted">{on ? 'On duty: you see open rescue requests and can hold beds.' : 'Off duty: open rescue requests are hidden.'}</span>
        </span>
        <Toggle on={on} onChange={toggle}>{on ? 'On duty' : 'Off duty'}</Toggle>
      </div>
      {mine.map((r) => <HeldCard key={r.id} r={r} {...props} />)}
      {on ? (
        <Card>
          {open.length === 0 ? <Empty>No active rescue requests right now.</Empty> : open.map((r) => <OpenReport key={r.id} r={r} {...props} />)}
        </Card>
      ) : (
        mine.length === 0 && <Card><Empty>Out tonight? Go on duty to see who needs a bed.</Empty></Card>
      )}
    </>
  );
}

/** Re-render every 30 s so "minutes left" and "minutes ago" stay true. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const minutesAgo = (iso: string | null | undefined, now: number) => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
};

function OpenReport({ r, snap, notify }: { r: StreetReport } & ViewProps) {
  const now = useNow();
  const options = snap.shelters
    .filter((s) => s.approved && (s.bedsFree ?? 0) > 0)
    .map((s) => ({ s, km: haversineKm(r, s) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 4);
  const [shelterId, setShelterId] = useState(options[0]?.s.id ?? '');
  const chosen = options.find((o) => o.s.id === shelterId) ?? options[0];
  const free = chosen?.s.bedsFree ?? 0;
  const most = Math.min(50, free);
  const [count, setCount] = useState(Math.min(r.headCount, free || r.headCount));
  const [busy, setBusy] = useState(false);
  // If the chosen shelter can't fit the whole group, offer what it has.
  useEffect(() => {
    if (free > 0) setCount(Math.min(r.headCount, free));
  }, [shelterId, free, r.headCount]);
  const left = r.headCount - count;

  return (
    <div className="item report">
      <Disc tone="red">{r.headCount}</Disc>
      <span className="fill">
        <b className="row">
          {r.headCount} {r.headCount === 1 ? 'person' : 'people'}
          {r.medical && <Chip tone="bad">Warning signs</Chip>}
          <Directions lat={r.lat} lng={r.lng} />
        </b>
        <span className="small muted">{[r.note?.trim(), minutesAgo(r.createdAt, now)].filter(Boolean).join(', ')}</span>
      </span>
      {chosen ? (
        <span className="row report-hold">
          <label className="hold-label small muted" htmlFor={`shelter-${r.id}`}>Shelter, nearest to the people first</label>
          <select id={`shelter-${r.id}`} value={chosen.s.id} onChange={(e) => setShelterId(e.target.value)}>
            {options.map((o) => <option key={o.s.id} value={o.s.id}>{o.s.name} · {o.s.bedsFree} {o.s.bedsFree === 1 ? 'bed' : 'beds'} available · {o.km.toFixed(1)} km</option>)}
          </select>
          <span className="hold-count">
            <span className="small muted" aria-hidden>Beds to hold</span>
            <Stepper label="Beds to hold" min={1} max={most} value={count} onChange={setCount} disabled={busy} />
          </span>
          <button
            className="soft"
            disabled={busy || count < 1 || count > free}
            onClick={async () => {
              setBusy(true);
              notify(await run(client.mutations.holdBed({ reportId: r.id, shelterId: chosen.s.id, count })));
              setBusy(false);
            }}
          >
            Hold {count} {count === 1 ? 'bed' : 'beds'}
          </button>
          {left > 0 && <span className="small muted left-over">{left} {left === 1 ? 'stays' : 'stay'} on the list</span>}
        </span>
      ) : (
        <span className="report-hold"><Chip tone="bad">No free beds nearby</Chip></span>
      )}
    </div>
  );
}

const CIRCLE = 2 * Math.PI * 33;

/** Minutes left as a ring that empties. */
function TimeLeft({ until, now }: { until: string; now: number }) {
  const left = Math.max(0, Math.ceil((Date.parse(until) - now) / 60_000));
  const colour = left <= 10 ? 'var(--red)' : 'var(--blue)';
  return (
    <span className="ring" role="timer" aria-label={left > 0 ? `${left} minutes left` : 'Time is up'}>
      <svg viewBox="0 0 76 76" aria-hidden="true" fill="none" strokeWidth="7">
        <circle cx="38" cy="38" r="33" stroke="#fff" />
        <circle cx="38" cy="38" r="33" stroke={colour} strokeLinecap="round" strokeDasharray={`${Math.min(1, left / HOLD_MINUTES) * CIRCLE} ${CIRCLE}`} />
      </svg>
      {left}
      <small>min</small>
    </span>
  );
}

const sameSigns = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function HeldCard({ r, snap, notify }: { r: StreetReport } & ViewProps) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const saved = r.triageSigns?.filter((s): s is string => !!s) ?? [];
  const [signs, setSigns] = useState<string[]>(saved);
  const [shelter, setShelter] = useState<{ address?: string | null; phone?: string | null; lat?: number | null; lng?: number | null } | null>(null);
  const up = !!r.holdExpiresAt && Date.parse(r.holdExpiresAt) <= now;

  useEffect(() => {
    // The shelter's exact address and phone, only for the rescuer holding beds there.
    void client.queries.rescueDetails({ reportId: r.id }).then((res) => {
      const d = res.data;
      if (d) setShelter({ address: d.shelterAddress, phone: d.shelterPhone, lat: d.shelterLat, lng: d.shelterLng });
    });
  }, [r.id, r.shelterId]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    notify(await run(client.mutations.updateRescue({ reportId: r.id, action, ...extra })));
    setBusy(false);
  };

  return (
    <section className="card sky run">
      <div className="item held">
        {r.holdExpiresAt && <TimeLeft until={r.holdExpiresAt} now={now} />}
        <div className="fill">
          <h1>{r.bedsHeld} {r.bedsHeld === 1 ? 'bed' : 'beds'} held</h1>
          <div>{nameOf(snap.shelters, r.shelterId ?? '')}</div>
          {shelter?.address && <div className="small muted">{shelter.address}</div>}
          {up && <div className="small warn-text">Time is up. The beds go back shortly.</div>}
        </div>
        <div className="links">
          <Directions lat={r.lat} lng={r.lng}>People</Directions>
          <Directions lat={shelter?.lat} lng={shelter?.lng}>Shelter</Directions>
          <Phone number={shelter?.phone} />
        </div>
      </div>

      <strong>Any warning signs?</strong>
      <div className="chips signs" role="group" aria-label="Warning signs">
        {TRIAGE_SIGNS.map((s) => {
          const on = signs.includes(s.id);
          return <button key={s.id} title={s.label} aria-label={s.label} aria-pressed={on} onClick={() => setSigns(on ? signs.filter((x) => x !== s.id) : [...signs, s.id])}>{SHORT[s.id] ?? s.label}</button>;
        })}
      </div>
      {signs.length > 0 && <a className="emergency" role="alert" href="tel:112"><Icon name="phone" />Call 108 or 112 now</a>}
      {!sameSigns(signs, saved) && <button className="white" disabled={busy} onClick={() => act('TRIAGE', { signs })}>Save the signs</button>}

      <div className="row">
        <button className="fill big" disabled={busy} onClick={() => act('ARRIVED')}>Arrived</button>
        <button
          className="white big"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Release the ${r.bedsHeld} beds? The report goes back on the list for another rescuer.`)) void act('RELEASE');
          }}
        >
          Release
        </button>
      </div>
    </section>
  );
}
