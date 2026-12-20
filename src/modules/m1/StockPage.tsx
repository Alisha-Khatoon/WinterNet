// M1 · Collection point: what is in stock, and the code to read out when a
// volunteer comes to collect.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { byCategory, categoryLabel } from '../../../shared/domain';
import { AddItem } from '../../shell/AddItem';
import { client, isMine, nameOf, newest, note, run } from '../../shell/data';
import type { Point, ViewProps } from '../../shell/data';
import { Disc, Icon, ItemPicture, Stepper } from '../../shell/look';
import { AdoptDemo, Card, Chip, Empty, More, PlacePick } from '../../shell/ui';
import { useHandoverCodes } from './codes';

export function StockPage(props: ViewProps) {
  const { userId, snap, notify, reload, pickOnMap, showOnMap, adding, setAdding } = props;
  const mine = snap.points.filter((p) => isMine(p, userId)).sort((a, b) => Number(!!a.closed) - Number(!!b.closed));
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState(false);
  const [finding, setFinding] = useState(false); // the list of items is open
  const form = adding ? 'new' : editing ? 'edit' : null;
  const [busy, setBusy] = useState(false);
  const p = mine.find((x) => x.id === chosen) ?? mine[0];
  const codes = useHandoverCodes(snap).filter((c) => c.kind === 'PICKUP');

  // The map opens on your own place, and follows when you switch to another.
  const [lat, lng] = [p?.lat, p?.lng];
  useEffect(() => {
    showOnMap(lat != null && lng != null ? { lat, lng } : null);
    return () => showOnMap(null);
  }, [lat, lng, showOnMap]);

  const closeForm = () => { setEditing(false); setAdding(false); setFinding(false); pickOnMap(null); };

  async function setClosed(closed: boolean) {
    if (closed && !window.confirm(`Close ${p.name}? Volunteers will no longer see it or claim runs from it.`)) return;
    setBusy(true);
    const r = await client.models.CollectionPoint.update({ id: p.id, closed });
    if (r.errors?.length) notify(note(false, r.errors[0].message));
    else {
      await reload();
      notify(note(true, closed ? `Closed ${p.name}` : `Reopened ${p.name}`));
      closeForm();
    }
    setBusy(false);
  }

  return (
    <>
      <div className="page-head">
        {p ? <PlacePick places={mine} value={p.id} label="Collection point" onChange={(id) => { setChosen(id); closeForm(); }} /> : <h1>Collection point</h1>}
        {p?.closed && <Chip>Closed</Chip>}
        {p && !form && (p.closed ? <button className="white" disabled={busy} onClick={() => setClosed(false)}>Reopen</button> : <button className="white" aria-label={`Edit ${p.name}`} onClick={() => { setFinding(false); setEditing(true); }}><Icon name="edit" />Edit</button>)}
        <span className="fill" />
      </div>

      {form && (
        <Card title={form === 'new' ? 'New point' : undefined}>
          <PointForm key={form === 'new' ? 'new' : p.id} point={form === 'edit' ? p : undefined} {...props} onDone={(id) => { if (id) setChosen(id); closeForm(); }}>
            {form === 'edit' && <button className="text warn-text" disabled={busy} onClick={() => setClosed(true)}>Close this point</button>}
          </PointForm>
        </Card>
      )}
      {!p && !form && <Card><Empty>No collection point yet. <button onClick={() => setAdding(true)}>New point</button><AdoptDemo kind="POINTS" notify={notify} /></Empty></Card>}

      {p && !p.closed && (
        <div className={codes.length ? 'cols wide-left' : 'stack'} hidden={!!form}>
          <StockCard key={p.id} p={p} {...props} finding={finding} setFinding={setFinding} />
          {codes.length > 0 && <div className="stack first">
            {codes.map((c) => (
              <section key={c.pickupId} className="card butter">
                <h2>Volunteer coming</h2>
                <div>{c.quantity} {categoryLabel(c.category).toLowerCase()} for {c.volunteerName}</div>
                {mine.length > 1 && <div className="small muted">{c.placeName}</div>}
                <div className="big-code" aria-label="Pickup code">{c.code}</div>
                <div className="center">Read this code out</div>
              </section>
            ))}
          </div>}
        </div>
      )}
      {p && !form && <NotAccepted point={p} snap={snap} />}
    </>
  );
}

/** A tile for each item you have. Change the numbers, then save them all at once. */
function StockCard({ p, snap, notify, reload, finding, setFinding }: ViewProps & { p: Point; finding: boolean; setFinding: (on: boolean) => void }) {
  // What the person added or removed, not the new total: a claim that lands meanwhile must still count.
  const [change, setChange] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const inStock = (cat: string) => snap.stock.find((s) => s.pointId === p.id && s.category === cat)?.quantity ?? 0;
  const here = snap.stock.filter((s) => s.pointId === p.id && s.quantity > 0).map((s) => s.category);
  const shown = [...new Set([...here, ...Object.keys(change)])].sort(byCategory);
  const changes = shown.map((id) => ({ id, by: Math.max(-inStock(id), change[id] ?? 0) })).filter((c) => c.by !== 0);

  async function save() {
    setBusy(true);
    let last = null;
    for (const c of changes) {
      last = await run(client.mutations.addStock({ pointId: p.id, category: c.id, quantity: c.by }));
      if (!last.ok) break;
      setChange(({ [c.id]: _saved, ...rest }) => rest);
    }
    await reload();
    if (last) notify(last.ok && changes.length > 1 ? note(true, 'Stock saved.') : last);
    if (last?.ok) setFinding(false);
    setBusy(false);
  }

  /** The new item gets a tile at once; its number is ready to type over. */
  function add(category: string) {
    if (!shown.includes(category)) setChange({ ...change, [category]: 1 });
    setFinding(false);
    requestAnimationFrame(() => document.getElementById(`stock-${category}`)?.querySelector('input')?.focus());
  }

  return (
    <Card
      title="Stock"
      actions={
        <span className="row">
          {changes.length > 0 && (
            <>
              <button className="text" disabled={busy} onClick={() => setChange({})}>Undo</button>
              <button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
            </>
          )}
          {/* While there is something to save, Save is the main button. */}
          {!finding && <button className={changes.length ? 'soft' : ''} aria-label="Add item" disabled={busy} onClick={() => setFinding(true)}><Icon name="plus" />{changes.length === 0 && 'Add item'}</button>}
        </span>
      }
    >
      {finding && <AddItem have={shown} onPick={add} onClose={() => setFinding(false)} />}
      {shown.length === 0 && !finding && <Empty>Nothing here yet.</Empty>}
      <div className="tiles">
        {shown.map((id) => {
          const by = changes.find((c) => c.id === id)?.by ?? 0;
          return (
            <div key={id} id={`stock-${id}`} className={`tile${by ? ' changed' : ''}`}>
              {by !== 0 && <span className="by">{by > 0 ? `+${by}` : `−${-by}`}</span>}
              <ItemPicture category={id} />
              <span>{categoryLabel(id)}</span>
              <Stepper label={categoryLabel(id)} max={9999} value={Math.max(0, inStock(id) + (change[id] ?? 0))} disabled={busy} onChange={(n) => setChange({ ...change, [id]: n - inStock(id) })} />
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Items shelters turned down because they were torn, wet or too thin. */
function NotAccepted({ point, snap }: { point: Point; snap: ViewProps['snap'] }) {
  const list = snap.pickups.filter((p) => p.pointId === point.id && (p.rejectedQty ?? 0) > 0).sort(newest);
  if (list.length === 0) return null;
  return (
    <More label={`Not accepted (${point.rejectedCount ?? 0})`}>
      <Card>
        {list.map((p) => (
          <div key={p.id} className="item">
            <Disc>{p.rejectedQty}</Disc>
            <span className="fill">
              <b>{categoryLabel(p.category)}</b>
              <span className="small muted">Torn, wet or too thin for {nameOf(snap.shelters, p.shelterId)}</span>
            </span>
          </div>
        ))}
      </Card>
    </More>
  );
}

const FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'area', label: 'Area' },
  { key: 'address', label: 'Address' },
  { key: 'phone', label: 'Phone' },
] as const;

function PointForm({ point, notify, reload, pickOnMap, onDone, children }: ViewProps & { point?: Point; onDone: (id?: string) => void; children?: ReactNode }) {
  const [f, setF] = useState({ name: point?.name ?? '', area: point?.area ?? '', address: point?.address ?? '', phone: point?.phone ?? '' });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = !point;

  useEffect(() => {
    if (isNew) pickOnMap((lat, lng) => setPin({ lat, lng }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew]);

  async function save() {
    const spot = pin ?? (point && { lat: point.lat, lng: point.lng });
    if (!f.name.trim()) return notify(note(false, 'Add a name'));
    if (!spot) return notify(note(false, 'Tap the map to place it'));
    setBusy(true);
    const fields = { name: f.name.trim(), area: f.area, address: f.address || f.area, phone: f.phone || null, ...spot };
    const r = point ? await client.models.CollectionPoint.update({ id: point.id, ...fields }) : await client.models.CollectionPoint.create(fields);
    setBusy(false);
    if (r.errors?.length) return notify(note(false, r.errors[0].message));
    // A direct model write pushes no live update, so refresh now.
    await reload();
    notify(note(true, point ? `Saved ${f.name}` : `Created ${f.name}`));
    onDone(r.data?.id);
  }

  return (
    <div className="form">
      <div className="fields">
        {FIELDS.map(({ key, label }) => (
          <label key={key} className="field">
            {label}
            <input type={key === 'phone' ? 'tel' : 'text'} disabled={busy} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      {!point && <div className={pin ? 'small' : 'small muted'}>{pin ? 'Pin placed' : 'Tap the map to place it'}</div>}
      <div className="row">
        <button disabled={busy} onClick={save}>Save</button>
        <button className="soft" disabled={busy} onClick={() => onDone()}>Cancel</button>
        {point ? <button className="text" disabled={busy} onClick={() => pickOnMap((lat, lng) => setPin({ lat, lng }))}>{pin ? 'Pin moved' : 'Move the pin'}</button> : null}
        <span className="fill" />
        {children}
      </div>
    </div>
  );
}
