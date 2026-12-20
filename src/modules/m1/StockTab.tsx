// M1 · Collection point › Stock: your points and what they hold.
import { useState } from 'react';
import { CATEGORIES } from '../../../shared/domain';
import { client, isMine, note, run } from '../../shell/data';
import type { Point, Snapshot, ViewProps } from '../../shell/data';
import { AdoptDemo, Card, Empty } from '../../shell/ui';

const blank = { name: '', area: '', address: '', phone: '', lat: '', lng: '' };

export function StockTab({ userId, snap, notify, pickOnMap, reload }: ViewProps) {
  const mine = snap.points.filter((p) => isMine(p, userId));
  const [form, setForm] = useState(blank);
  const [adding, setAdding] = useState(false);

  async function createPoint() {
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (!form.name || !form.lat) return notify(note(false, 'Add a name and click the map to place it'));
    const r = await client.models.CollectionPoint.create({
      name: form.name,
      area: form.area,
      address: form.address || form.area,
      phone: form.phone || null,
      lat,
      lng,
    });
    if (r.errors?.length) return notify(note(false, r.errors[0].message));
    // A direct model write pushes no live update, so refresh now.
    await reload();
    notify(note(true, `Created ${form.name}`));
    setForm(blank);
    setAdding(false);
    pickOnMap(null);
  }

  return (
    <Card
      title="Your collection points"
      actions={
        !adding && (
          <button
            className="small"
            onClick={() => {
              setAdding(true);
              pickOnMap((lat, lng) => setForm((f) => ({ ...f, lat: lat.toFixed(5), lng: lng.toFixed(5) })));
            }}
          >
            + New point
          </button>
        )
      }
    >
      {adding && (
        <div className="form">
          <input placeholder="Name (e.g. Hostel 4 NSS desk)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Area" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />
          <input placeholder="Address (how a volunteer finds you)" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input type="tel" placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="muted small">{form.lat ? `📍 ${form.lat}, ${form.lng}` : 'Click the map to place it'}</div>
          <div className="row">
            <button onClick={createPoint}>Create</button>
            <button className="ghost" onClick={() => { setAdding(false); pickOnMap(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {mine.length === 0 && !adding && (
        <Empty>
          You don't manage any collection points yet. <AdoptDemo kind="POINTS" notify={notify} />
        </Empty>
      )}
      {mine.map((p) => <PointStock key={p.id} pointId={p.id} snap={snap} notify={notify} reload={reload} pickOnMap={pickOnMap} />)}
    </Card>
  );
}

type PointProps = { pointId: string; snap: Snapshot; notify: ViewProps['notify']; reload: ViewProps['reload']; pickOnMap: ViewProps['pickOnMap'] };

function PointStock({ pointId, snap, notify, reload, pickOnMap }: PointProps) {
  const p = snap.points.find((x) => x.id === pointId)!;
  const [delta, setDelta] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  async function setClosed(closed: boolean) {
    if (closed && !confirm(`Close ${p.name}? Volunteers will no longer see it or claim runs from it.`)) return;
    setBusy(true);
    const r = await client.models.CollectionPoint.update({ id: p.id, closed });
    if (r.errors?.length) notify(note(false, r.errors[0].message));
    else {
      await reload();
      notify(note(true, closed ? `Closed ${p.name}` : `Reopened ${p.name}`));
    }
    setBusy(false);
  }

  if (editing) return <EditPoint p={p} notify={notify} reload={reload} pickOnMap={pickOnMap} onDone={() => setEditing(false)} />;

  if (p.closed) {
    return (
      <div className="sub-card">
        <strong>{p.name}</strong> <span className="muted small">Closed</span>
        <div className="row">
          <button className="small ghost" disabled={busy} onClick={() => setClosed(false)}>Reopen</button>
        </div>
      </div>
    );
  }
  const qty = (cat: string) => snap.stock.find((s) => s.pointId === pointId && s.category === cat)?.quantity ?? 0;

  async function change(category: string, sign: 1 | -1) {
    const n = (delta[category] ?? 0) * sign;
    if (!n) return;
    setBusy(true);
    notify(await run(client.mutations.addStock({ pointId, category, quantity: n })));
    setDelta({ ...delta, [category]: 0 });
    setBusy(false);
  }

  return (
    <div className="sub-card">
      <strong>{p.name}</strong> <span className="muted small">{p.area}</span>
      {(p.address || p.phone) && (
        <div className="muted small">{[p.address, p.phone].filter(Boolean).join(' · ')}</div>
      )}
      <div className="row tight">
        <button className="small ghost" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
        <button className="small ghost" disabled={busy} onClick={() => setClosed(true)}>Close</button>
      </div>
      <table>
        <tbody>
          {CATEGORIES.map((c) => (
            <tr key={c.id}>
              <td>{c.label}</td>
              <td className="num">{qty(c.id)}</td>
              <td>
                <input type="number" min={0} value={delta[c.id] ?? ''} placeholder="0" aria-label={`${c.label} amount`} onChange={(e) => setDelta({ ...delta, [c.id]: Number(e.target.value) })} />
              </td>
              <td className="row tight">
                <button className="small" disabled={busy} onClick={() => change(c.id, 1)}>Add</button>
                <button className="small ghost" disabled={busy} onClick={() => change(c.id, -1)}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EditPoint({ p, notify, reload, pickOnMap, onDone }: { p: Point; notify: ViewProps['notify']; reload: ViewProps['reload']; pickOnMap: ViewProps['pickOnMap']; onDone: () => void }) {
  const [f, setF] = useState({ name: p.name, area: p.area ?? '', address: p.address ?? '', phone: p.phone ?? '', lat: p.lat, lng: p.lng });
  const [pinMoved, setPinMoved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!f.name) return notify(note(false, 'A point needs a name'));
    setBusy(true);
    const r = await client.models.CollectionPoint.update({
      id: p.id,
      name: f.name,
      area: f.area,
      address: f.address || f.area,
      phone: f.phone || null,
      lat: f.lat,
      lng: f.lng,
    });
    setBusy(false);
    if (r.errors?.length) return notify(note(false, r.errors[0].message));
    pickOnMap(null);
    await reload();
    notify(note(true, `Saved ${f.name}`));
    onDone();
  }

  return (
    <div className="sub-card form">
      <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <input placeholder="Area" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} />
      <input placeholder="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
      <input type="tel" placeholder="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <div className="row">
        <button
          type="button"
          className="ghost small"
          onClick={() =>
            pickOnMap((lat, lng) => {
              setF((cur) => ({ ...cur, lat, lng }));
              setPinMoved(true);
            })
          }
        >
          Move the pin
        </button>
        <span className="muted small">📍 {pinMoved ? `Moved (${f.lat.toFixed(4)}, ${f.lng.toFixed(4)})` : `${f.lat.toFixed(4)}, ${f.lng.toFixed(4)}`}</span>
      </div>
      <div className="row">
        <button disabled={busy} onClick={save}>Save</button>
        <button className="ghost" disabled={busy} onClick={() => { pickOnMap(null); onDone(); }}>Cancel</button>
      </div>
    </div>
  );
}
