// M2 · Volunteer › Rescue: night-rescue mode. Open reports nearby, hold
// beds for the people found (race-safe), triage for hypothermia.
import { useEffect, useState } from 'react';
import { haversineKm } from '../../../shared/domain';
import { EMERGENCY_LINE, TRIAGE_SIGNS } from '../../../shared/rescue';
import { client, nameOf, newest, run, timeIST } from '../../shell/data';
import type { StreetReport, ViewProps } from '../../shell/data';
import { Card, Empty, Pill } from '../../shell/ui';

const KEY = 'winternet.rescueMode';
const readMode = () => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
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
      <Card
        title="Night rescue"
        actions={
          <label className="switch">
            <input type="checkbox" checked={on} onChange={toggle} /> {on ? 'On duty' : 'Off duty'}
          </label>
        }
      >
        <p className="muted small">
          Turn on when you're out at night. You'll see people reported sleeping out and can hold beds for them at the nearest shelter with space. This is not an emergency service: if someone is in danger, call 112.
        </p>
      </Card>
      {mine.length > 0 && (
        <Card title="Your rescues">
          {mine.map((r) => <HeldCard key={r.id} r={r} {...props} />)}
        </Card>
      )}
      {on && (
        <Card title="People reported sleeping out">
          {open.length === 0 ? <Empty>No open reports right now.</Empty> : open.map((r) => <OpenCard key={r.id} r={r} {...props} />)}
        </Card>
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

function OpenCard({ r, snap, notify }: { r: StreetReport } & ViewProps) {
  const now = useNow();
  const options = snap.shelters
    .filter((s) => s.approved && (s.bedsFree ?? 0) > 0)
    .map((s) => ({ s, km: haversineKm(r, s) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 4);
  const [shelterId, setShelterId] = useState(options[0]?.s.id ?? '');
  const chosen = options.find((o) => o.s.id === shelterId) ?? options[0];
  const free = chosen?.s.bedsFree ?? 0;
  const [count, setCount] = useState(Math.min(r.headCount, free || r.headCount));
  const [busy, setBusy] = useState(false);
  // If the chosen shelter can't fit the whole group, offer what it has.
  useEffect(() => {
    if (free > 0) setCount(Math.min(r.headCount, free));
  }, [shelterId, free, r.headCount]);
  const partial = count < r.headCount;
  return (
    <div className="run">
      <div className="grow">
        <strong>{r.headCount} {r.headCount === 1 ? 'person' : 'people'}</strong> {r.medical && <Pill status="medical">medical</Pill>}
        <div className="small">{r.note || 'No details'}</div>
        <div className="muted small">
          Reported {minutesAgo(r.createdAt, now)} · <a href={`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`} target="_blank" rel="noreferrer">directions</a>
        </div>
        {options.length ? (
          <>
            <div className="row">
              <span className="small">Hold</span>
              <input type="number" min={1} max={Math.min(50, free)} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              <span className="small">beds at</span>
              <select value={chosen?.s.id ?? ''} onChange={(e) => setShelterId(e.target.value)}>
                {options.map((o) => <option key={o.s.id} value={o.s.id}>{o.s.name} ({o.s.bedsFree} free, {o.km.toFixed(1)} km)</option>)}
              </select>
              <button
                disabled={busy || !chosen || count < 1 || count > free}
                onClick={async () => {
                  setBusy(true);
                  notify(await run(client.mutations.holdBed({ reportId: r.id, shelterId: chosen!.s.id, count })));
                  setBusy(false);
                }}
              >
                Hold beds
              </button>
            </div>
            {partial && (
              <div className="muted small">
                The other {r.headCount - count} {r.headCount - count === 1 ? 'person stays' : 'people stay'} on the list for another rescuer.
              </div>
            )}
          </>
        ) : (
          <div className="alert">No verified shelter nearby shows free beds right now.</div>
        )}
      </div>
    </div>
  );
}

function HeldCard({ r, snap, notify }: { r: StreetReport } & ViewProps) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [signs, setSigns] = useState<string[]>(r.triageSigns?.filter((s): s is string => !!s) ?? []);
  const [shelter, setShelter] = useState<{ address?: string | null; phone?: string | null; lat?: number | null; lng?: number | null } | null>(null);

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
  const minsLeft = r.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(r.holdExpiresAt) - now) / 60_000)) : null;
  const toShelter = shelter?.lat && shelter?.lng ? `https://www.google.com/maps/dir/?api=1&destination=${shelter.lat},${shelter.lng}` : null;
  return (
    <div className={`run active ${r.medical ? 'alerted' : ''}`}>
      <div className="grow">
        <strong>{r.bedsHeld} beds held at {nameOf(snap.shelters, r.shelterId ?? '')}</strong>
        <div className={`small ${minsLeft !== null && minsLeft <= 10 ? 'warn-text' : 'muted'}`}>
          {minsLeft === null ? '' : minsLeft > 0 ? `${minsLeft} min left (until ${timeIST(r.holdExpiresAt)})` : 'Hold has run out; the beds go back shortly'}
          {r.note ? ` · ${r.note}` : ''}
        </div>
        <div className="small">
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`} target="_blank" rel="noreferrer">Directions to the people</a>
          {toShelter && (
            <>
              {' · '}
              <a href={toShelter} target="_blank" rel="noreferrer">Directions to the shelter</a>
            </>
          )}
        </div>
        {shelter?.address && <div className="small">📍 Shelter: {shelter.address}</div>}
        {shelter?.phone && <div className="small">📞 <a href={`tel:${shelter.phone}`}>{shelter.phone}</a></div>}

        <details className="triage" open>
          <summary>Check for hypothermia warning signs</summary>
          {TRIAGE_SIGNS.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={signs.includes(s.id)}
                onChange={(e) => setSigns(e.target.checked ? [...signs, s.id] : signs.filter((x) => x !== s.id))}
              />{' '}
              {s.label}
            </label>
          ))}
          <button className="small" disabled={busy} onClick={() => act('TRIAGE', { signs })}>Save check</button>
          {signs.length > 0 && <div className="alert danger">🚑 {EMERGENCY_LINE}</div>}
        </details>
        <div className="row">
          <button disabled={busy} onClick={() => act('ARRIVED')}>Arrived at the shelter</button>
          <button
            className="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Release the ${r.bedsHeld} beds? The report goes back on the list for another rescuer.`)) void act('RELEASE');
            }}
          >
            Release beds
          </button>
        </div>
      </div>
    </div>
  );
}
