// M1 · Shelter, everything on one page: a message request, typed or spoken (M4),
// what is needed, free beds (M2), and who and what is on the way.
import { useEffect, useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, clock, isMine, newest, run } from '../../shell/data';
import type { Pickup, ViewProps } from '../../shell/data';
import { Disc, Icon, Stepper } from '../../shell/look';
import { AdoptDemo, Card, Chip, Empty, PlacePick } from '../../shell/ui';
import { useKept } from '../../shell/where';
import { BedsCard } from '../m2/BedsCard';
import { WhatsAppIntake } from '../m4/WhatsAppIntake';
import { useHandoverCodes } from './codes';
import { groupCodes } from './codeGroups';
import { NeedsCard } from './NeedsEditor';
import { ShelterForm } from './ShelterForm';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ShelterPage(props: ViewProps) {
  const { userId, snap, notify, reload, pickOnMap, showOnMap, adding, setAdding } = props;
  // Verified ones first, closed ones last.
  const mine = snap.shelters.filter((s) => isMine(s, userId)).sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || Number(!!b.approved) - Number(!!a.approved) || newest(a, b));
  const [chosen, setChosen] = useKept('shelter', '');
  const [changing, setChanging] = useState<'edit' | 'close' | null>(null);
  const form = adding ? 'new' : changing;
  const [busy, setBusy] = useState(false);
  const s = mine.find((x) => x.id === chosen) ?? mine[0];
  // The map opens on your own place, and follows when you switch to another.
  const [lat, lng] = [s?.lat, s?.lng];
  useEffect(() => {
    showOnMap(lat != null && lng != null ? { lat, lng } : null);
    return () => showOnMap(null);
  }, [lat, lng, showOnMap]);

  const closeForm = () => { setChanging(null); setAdding(false); pickOnMap(null); };

  async function setShelterOpen(open: boolean) {
    setBusy(true);
    const r = await run(client.mutations.setShelterOpen({ shelterId: s.id, open }));
    if (r.ok) await reload();
    notify(r);
    setBusy(false);
    closeForm();
  }

  const runs = snap.pickups.filter((p) => p.shelterId === s?.id && (p.status === 'CLAIMED' || p.status === 'PICKED_UP')).length;
  const people = snap.reports.filter((r) => r.status === 'HELD' && r.shelterId === s?.id).reduce((n, r) => n + (r.bedsHeld ?? 0), 0);

  return (
    <>
      <div className="page-head">
        {s ? <PlacePick places={mine} value={s.id} label="Shelter" onChange={(id) => { setChosen(id); closeForm(); }} /> : <h1>Shelter</h1>}
        {s && (s.closed ? <Chip>Closed</Chip> : s.approved ? <Chip tone="ok"><Icon name="shield" size={17} />Verified</Chip> : s.rejected ? <Chip tone="bad">Not approved</Chip> : <Chip tone="wait"><span>Waiting<span className="wide-only"> to be verified</span></span></Chip>)}
        {s && !form && (s.closed ? <button className="white" disabled={busy} onClick={() => setShelterOpen(true)}>Reopen</button> : <button className="white" aria-label={`Edit ${s.name}`} onClick={() => setChanging('edit')}><Icon name="edit" />Edit</button>)}
        <span className="fill" />
      </div>

      {(form === 'new' || form === 'edit') && (
        <Card title={form === 'new' ? 'New shelter' : undefined}>
          <ShelterForm key={form === 'new' ? 'new' : s.id} {...props} shelter={form === 'edit' ? s : undefined} onDone={(id) => { if (id) setChosen(id); closeForm(); }}>
            {form === 'edit' && <button className="text warn-text" onClick={() => { pickOnMap(null); setChanging('close'); }}>Close this shelter</button>}
          </ShelterForm>
        </Card>
      )}
      {form === 'close' && s && (
        <div className="note">
          {people > 0 ? (
            <div>Rescuers are bringing {count(people, 'person', 'people')} here right now. You can close it once they have arrived.</div>
          ) : (
            <div>
              <strong>Close {s.name}?</strong> Volunteers stop seeing it and its open needs are cleared.
              {runs > 0 && ` ${count(runs, 'run')} on the way will be told to take the items elsewhere.`} To open it again, a coordinator has to verify it.
            </div>
          )}
          <div className="row">
            {people === 0 && <button className="danger" disabled={busy} onClick={() => setShelterOpen(false)}>Close shelter</button>}
            <button className="soft" onClick={closeForm}>Keep it open</button>
          </div>
        </div>
      )}
      {!s && !form && <Card><Empty>No shelter yet. <button onClick={() => setAdding(true)}>New shelter</button><AdoptDemo kind="SHELTERS" notify={notify} /></Empty></Card>}

      {s && !s.closed && (
        <div className="cols wide-left" hidden={form === 'new' || form === 'edit'}>
          <div className="stack">
            <WhatsAppIntake key={`wa-${s.id}`} {...props} shelter={s} />
            <NeedsCard key={`needs-${s.id}`} {...props} shelterId={s.id} />
          </div>
          <div className="stack">
            <BedsCard key={s.id} s={s} notify={notify} reload={reload} />
            <Coming {...props} />
          </div>
        </div>
      )}
    </>
  );
}

/** Supplies with their drop codes and people being brought in, for all your shelters. */
function Coming({ userId, snap, notify }: ViewProps) {
  const codes = groupCodes(useHandoverCodes(snap).filter((c) => c.kind === 'DROP'));
  const mine = snap.shelters.filter((s) => isMine(s, userId) && !s.closed);
  const name = (id?: string | null) => mine.find((s) => s.id === id)?.name;
  const many = mine.length > 1;
  const people = snap.reports.filter((r) => r.status === 'HELD' && name(r.shelterId));
  const dropped = snap.pickups.filter((p) => p.status === 'DELIVERED_UNCONFIRMED' && name(p.shelterId));
  return (
    <Card title="Coming" className="grow">
      {codes.length + people.length + dropped.length === 0 && <Empty>Nothing right now.</Empty>}
      {/* One row per trip, found by the name the volunteer gives at the gate. */}
      {codes.map((c) => (
        <div key={c.key} className="item">
          <Disc tone="green">{c.total}</Disc>
          <span className="fill">
            <b>{c.volunteerName}</b>
            <span className="small muted">{c.items}{c.otherName && ` from ${c.otherName}`}{many && `, to ${c.placeName}`}</span>
          </span>
          <span className="code-badge" aria-label={`Drop code for ${c.volunteerName}`}>{c.code}</span>
        </div>
      ))}
      {people.map((r) => (
        <div key={r.id} className="item">
          <Disc tone="red">{r.bedsHeld}</Disc>
          <span className="fill">
            <b className="row">{r.bedsHeld === 1 ? 'Person' : 'People'}{r.medical && <Chip tone="bad">Warning signs</Chip>}</b>
            <span className="small muted">by {clock(r.holdExpiresAt)}{many && `, ${name(r.shelterId)}`}</span>
          </span>
        </div>
      ))}
      {dropped.map((p) => <Dropped key={p.id} p={p} place={many ? name(p.shelterId) : undefined} notify={notify} />)}
    </Card>
  );
}

/** Left at the gate while nobody with the app was there: the shelter says what it got. */
function Dropped({ p, place, notify }: { p: Pickup; place?: string; notify: ViewProps['notify'] }) {
  const [rejected, setRejected] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <div className="item">
      <Disc>{p.quantity}</Disc>
      <span className="fill">
        <b>{categoryLabel(p.category)}</b>
        <span className="small muted">Dropped off by {p.volunteerName}{place && `, ${place}`}</span>
      </span>
      <span className="row report-hold">
        <span className="fill">Not accepted</span> <Stepper label="Not accepted" max={p.quantity} value={rejected} onChange={setRejected} disabled={busy} />
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            notify(await run(client.mutations.confirmReceipt({ pickupId: p.id, acceptedQty: p.quantity - rejected, rejectedQty: rejected })));
            setBusy(false);
          }}
        >
          Got {p.quantity - rejected}
        </button>
      </span>
    </div>
  );
}
