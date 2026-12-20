// M1 · Collection point: what is in stock, and the code to read out when a
// volunteer comes to collect.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { byCategory, categoryLabel, countOf } from '../../../shared/domain';
import { AddItem } from '../../shell/AddItem';
import type { Picks } from '../../shell/AddItem';
import { client, isMine, nameOf, newest, note, run } from '../../shell/data';
import type { Point, ViewProps } from '../../shell/data';
import { Disc, Icon, ItemPicture, Stepper } from '../../shell/look';
import { AdoptDemo, Card, Chip, Empty, More, PlacePick } from '../../shell/ui';
import { useKept } from '../../shell/where';
import { reversePlace } from '../../shell/location';
import { useHandoverCodes } from './codes';
import { groupCodes } from './codeGroups';

export function StockPage(props: ViewProps) {
  const { userId, snap, notify, reload, pickOnMap, showOnMap, adding, setAdding } = props;
  const mine = snap.points.filter((p) => isMine(p, userId)).sort((a, b) => Number(!!a.closed) - Number(!!b.closed));
  const [chosen, setChosen] = useKept('point', '');
  const [editing, setEditing] = useState(false);
  const [finding, setFinding] = useState(false); // the list of items is open
  const form = adding ? 'new' : editing ? 'edit' : null;
  const [busy, setBusy] = useState(false);
  const p = mine.find((x) => x.id === chosen) ?? mine[0];
  const codes = groupCodes(useHandoverCodes(snap).filter((c) => c.kind === 'PICKUP'));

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
        <Card title={form === 'new' ? 'New collection point' : undefined}>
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
            {/* One short row each, like the shelter's "Coming": many claims must not push the stock away. */}
            <Card title="Volunteers coming">
              {/* One row per trip, found by the name the volunteer gives. */}
              {codes.map((c) => (
                <div key={c.key} className="item">
                  <Disc tone="green">{c.total}</Disc>
                  <span className="fill">
                    <b>{c.volunteerName}</b>
                    <span className="small muted">{c.items}{c.otherName && ` for ${c.otherName}`}{mine.length > 1 && `, from ${c.placeName}`}</span>
                  </span>
                  <span className="code-badge" aria-label={`Pickup code for ${c.volunteerName}`}>{c.code}</span>
                </div>
              ))}
            </Card>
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
  /** Adds what was picked straight to the stock. */
  async function addPicked(picks: Picks) {
    setBusy(true);
    const saved: string[] = [];
    const said: string[] = [];
    let failed = null;
    for (const [category, quantity] of Object.entries(picks).sort(([a], [b]) => byCategory(a, b))) {
      const r = await run(client.mutations.addStock({ pointId: p.id, category, quantity }));
      if (!r.ok) { failed = r; break; }
      saved.push(category);
      said.push(countOf(category, quantity));
    }
    if (saved.length) await reload();
    setBusy(false);
    if (failed) notify(note(false, said.length ? `Added ${said.join(', ')}, but not the rest: ${failed.message}` : failed.message));
    else {
      notify(note(true, `Added ${said.join(', ')}.`));
      setFinding(false);
    }
    return saved;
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
      {finding && <AddItem have={shown} busy={busy} onSave={addPicked} onClose={() => setFinding(false)} />}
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

/**
 * Only what a volunteer needs to find the place: its name, where it is (set
 * on the map, shown here by name), and optionally a landmark and a phone.
 * The area shown on the map comes from the place itself.
 */
function PointForm({ point, notify, reload, pickOnMap, onDone, children }: ViewProps & { point?: Point; onDone: (id?: string) => void; children?: ReactNode }) {
  const [f, setF] = useState({ name: point?.name ?? '', landmark: point?.address && point.address !== point.area ? point.address : '', phone: point?.phone ?? '' });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [place, setPlace] = useState<{ key: string; name: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = !point;
  const spot = pin ?? (point ? { lat: point.lat, lng: point.lng } : null);
  const key = pin ? `${pin.lat.toFixed(4)},${pin.lng.toFixed(4)}` : '';
  // A new pin gets its place name; an untouched one keeps the saved area.
  const found = place?.key === key ? place.name : undefined;
  const area = pin ? (found ?? '') : (point?.area ?? '');

  useEffect(() => {
    if (isNew) pickOnMap((lat, lng) => setPin({ lat, lng }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew]);

  useEffect(() => {
    if (!pin) return;
    let live = true;
    void reversePlace(pin.lat, pin.lng).then((name) => live && setPlace({ key, name }));
    return () => { live = false; };
  }, [pin, key]);

  async function save() {
    if (!f.name.trim()) return notify(note(false, 'Add a name'));
    if (!spot) return notify(note(false, 'Set the location: search the map or tap it'));
    setBusy(true);
    const fields = { name: f.name.trim(), area, address: f.landmark.trim() || area, phone: f.phone.trim() || null, ...spot };
    const r = point ? await client.models.CollectionPoint.update({ id: point.id, ...fields }) : await client.models.CollectionPoint.create(fields);
    setBusy(false);
    if (r.errors?.length) return notify(note(false, r.errors[0].message));
    pickOnMap(null);
    // A direct model write pushes no live update, so refresh now.
    await reload();
    notify(note(true, point ? `Saved ${f.name}` : `Created ${f.name}`));
    onDone(r.data?.id);
  }

  return (
    <div className="form">
      <label className="field">
        Name
        <input maxLength={80} disabled={busy} placeholder="e.g. NIT Jamshedpur, Hostel K" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </label>
      <div className="field">
        Location
        <div className={`where${spot ? '' : ' muted'}`} aria-live="polite">
          <Icon name="pin" />
          <span>
            {!spot ? 'Search the map or tap it' : pin && found === undefined ? 'Finding the place…' : area || 'Pin placed'}
          </span>
          {point && <button className="text" disabled={busy} onClick={() => pickOnMap((lat, lng) => setPin({ lat, lng }))}>{pin ? 'Moved' : 'Move'}</button>}
        </div>
      </div>
      <div className="fields">
        <label className="field">
          <span>Landmark <span className="small muted">(optional)</span></span>
          <input maxLength={200} disabled={busy} placeholder="e.g. Near the post office gate" value={f.landmark} onChange={(e) => setF({ ...f, landmark: e.target.value })} />
        </label>
        <label className="field">
          <span>Phone <span className="small muted">(optional)</span></span>
          <input type="tel" maxLength={30} disabled={busy} placeholder="For volunteers to call" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
      </div>
      <div className="row">
        <button disabled={busy || !f.name.trim() || !spot} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="soft" disabled={busy} onClick={() => { pickOnMap(null); onDone(); }}>Cancel</button>
        <span className="fill" />
        {children}
      </div>
    </div>
  );
}
