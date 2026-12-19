// M1 · Collection point › Stock: your points and what they hold.
import { useState } from 'react';
import { CATEGORIES } from '../../../shared/domain';
import { client, isMine, note, run } from '../../shell/data';
import type { Snapshot, ViewProps } from '../../shell/data';
import { AdoptDemo, Card, Empty } from '../../shell/ui';

export function StockTab({ userId, snap, notify, pickOnMap }: ViewProps) {
  const mine = snap.points.filter((p) => isMine(p, userId));
  const [form, setForm] = useState({ name: '', area: '', lat: '', lng: '' });
  const [adding, setAdding] = useState(false);

  async function createPoint() {
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (!form.name || !form.lat) return notify(note(false, 'Add a name and click the map to place it'));
    const r = await client.models.CollectionPoint.create({ name: form.name, area: form.area, address: form.area, lat, lng });
    if (r.errors?.length) return notify(note(false, r.errors[0].message));
    notify(note(true, `Created ${form.name}`));
    setForm({ name: '', area: '', lat: '', lng: '' });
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
      {mine.map((p) => <PointStock key={p.id} pointId={p.id} snap={snap} notify={notify} />)}
    </Card>
  );
}

function PointStock({ pointId, snap, notify }: { pointId: string; snap: Snapshot; notify: ViewProps['notify'] }) {
  const p = snap.points.find((x) => x.id === pointId)!;
  const [delta, setDelta] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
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
