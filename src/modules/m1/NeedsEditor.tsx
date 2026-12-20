// M1 · Shelter › Needs: register a shelter and keep its needs up to date.
import { useState } from 'react';
import { CATEGORIES, approxCoord } from '../../../shared/domain';
import { client, isMine, note, run } from '../../shell/data';
import type { Snapshot, ViewProps } from '../../shell/data';
import { AdoptDemo, Card, Empty } from '../../shell/ui';

export function ShelterNeedsCard({ userId, snap, notify, pickOnMap }: ViewProps) {
  const mine = snap.shelters.filter((s) => isMine(s, userId));
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', area: '', address: '', phone: '', lat: '', lng: '' });

  async function createShelter() {
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (!form.name || !form.address || !form.lat) return notify(note(false, 'Add a name, the exact address and pick a location'));
    // Public record: rounded location. Private record: exact address.
    const pub = await client.models.Shelter.create({ name: form.name, area: form.area, lat: approxCoord(lat), lng: approxCoord(lng) });
    if (!pub.data) return notify(note(false, pub.errors?.[0]?.message ?? 'Could not create shelter'));
    await client.models.ShelterPrivate.create({ id: pub.data.id, address: form.address, phone: form.phone, lat, lng });
    notify(note(true, `${form.name} registered. An admin will verify it shortly.`));
    setAdding(false);
    pickOnMap(null);
    setForm({ name: '', area: '', address: '', phone: '', lat: '', lng: '' });
  }

  return (
    <Card
      title="What your shelter needs"
      actions={
        !adding && (
          <button
            className="small ghost"
            onClick={() => {
              setAdding(true);
              pickOnMap((lat, lng) => setForm((f) => ({ ...f, lat: String(lat), lng: String(lng) })));
            }}
          >
            + Register shelter
          </button>
        )
      }
    >
      {adding && (
        <div className="form">
          <input placeholder="Shelter name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Area (shown publicly)" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />
          <input placeholder="Exact address (only for volunteers with a claimed run)" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input placeholder="Contact phone (private)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="muted small">{form.lat ? '📍 Location picked (shown publicly only to about 1 km)' : 'Click the map to place it'}</div>
          <div className="row">
            <button onClick={createShelter}>Register</button>
            <button className="ghost" onClick={() => { setAdding(false); pickOnMap(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {mine.length === 0 && !adding && (
        <Empty>
          You haven't registered a shelter yet. <AdoptDemo kind="SHELTERS" notify={notify} />
        </Empty>
      )}
      {mine.map((s) => <NeedsEditor key={s.id} shelterId={s.id} snap={snap} notify={notify} />)}
    </Card>
  );
}

export function NeedsEditor({ shelterId, snap, notify }: { shelterId: string; snap: Snapshot; notify: ViewProps['notify'] }) {
  const s = snap.shelters.find((x) => x.id === shelterId)!;
  const [edit, setEdit] = useState<Record<string, { needed: string; urgentBy: string }>>({});
  const [busy, setBusy] = useState(false);
  const needOf = (cat: string) => snap.needs.find((n) => n.shelterId === shelterId && n.category === cat);

  async function save(category: string) {
    const e = edit[category];
    if (!e || e.needed === '') return;
    setBusy(true);
    notify(
      await run(
        client.mutations.setNeed({ shelterId, category, needed: Number(e.needed), urgentBy: e.urgentBy ? new Date(e.urgentBy).toISOString() : null }),
      ),
    );
    setEdit({ ...edit, [category]: { needed: '', urgentBy: '' } });
    setBusy(false);
  }

  return (
    <div className="sub-card">
      <strong>{s.name}</strong> <span className="muted small">{s.area}</span>{' '}
      {!s.approved && <span className="pill">Awaiting verification: volunteers can't claim yet</span>}
      {/* With too little room for the table, each item becomes a block (see .needs-table). */}
      <div className="needs-table">
        <table>
          <thead>
            <tr className="muted small"><td>Item</td><td>Need</td><td>Coming</td><td>Got</td><td>Still open</td><td colSpan={3}>Update total need</td></tr>
          </thead>
          <tbody>
            {CATEGORIES.map((c) => {
              const n = needOf(c.id);
              const e = edit[c.id] ?? { needed: '', urgentBy: '' };
              return (
                <tr key={c.id}>
                  <td className="item">{c.label}</td>
                  <td className="num" data-label="Need">{n?.needed ?? 0}</td>
                  <td className="num" data-label="Coming">{n?.pledged ?? 0}</td>
                  <td className="num" data-label="Got">{n?.received ?? 0}</td>
                  <td className={`num ${n && n.openQty < 0 ? 'neg' : ''}`} data-label="Still open">{n && n.openQty < 0 ? `${-n.openQty} extra` : (n?.openQty ?? 0)}</td>
                  <td data-label="New total"><input type="number" min={0} placeholder="total" aria-label={`${c.label} total need`} value={e.needed} onChange={(ev) => setEdit({ ...edit, [c.id]: { ...e, needed: ev.target.value } })} /></td>
                  <td className="when" data-label="Needed by"><input type="datetime-local" title="Needed by (leave empty to keep)" value={e.urgentBy} onChange={(ev) => setEdit({ ...edit, [c.id]: { ...e, urgentBy: ev.target.value } })} /></td>
                  <td><button className="small" disabled={busy || e.needed === ''} onClick={() => save(c.id)}>Save</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="muted small">Lowering a need below what's already coming alerts those volunteers and suggests where to take the extra.</div>
    </div>
  );
}
