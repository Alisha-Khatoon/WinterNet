// M1 · Shelter › Needs: register a shelter, or edit one.
import { useEffect, useState } from 'react';
import { client, note, run } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';

type Spot = { lat: number; lng: number };
const FIELDS = [
  { key: 'name', label: 'Shelter name', max: 80 },
  { key: 'area', label: 'Area (shown publicly)', max: 80 },
  { key: 'address', label: 'Exact address (only for volunteers with a claimed run)', max: 200 },
  { key: 'phone', label: 'Contact phone (private)', max: 30 },
] as const;

export function ShelterForm({ shelter, notify, reload, pickOnMap, onDone }: ViewProps & { shelter?: Shelter; onDone: () => void }) {
  const [form, setForm] = useState({ name: shelter?.name ?? '', area: shelter?.area ?? '', address: '', phone: '' });
  // Where it was (from its private row) and where the person has put it since.
  const [was, setWas] = useState<{ address: string; spot: Spot | null } | null>(null);
  const [pin, setPin] = useState<Spot | null>(null);
  const [busy, setBusy] = useState(!!shelter);
  const id = shelter?.id;

  useEffect(() => {
    if (!id) {
      pickOnMap((lat, lng) => setPin({ lat, lng }));
      return;
    }
    let here = true;
    void client.models.ShelterPrivate.get({ id }).then(({ data }) => {
      if (!here) return;
      setWas({ address: data?.address ?? '', spot: data ? { lat: data.lat, lng: data.lng } : null });
      setForm((f) => ({ ...f, address: data?.address ?? '', phone: data?.phone ?? '' }));
      setBusy(false);
    });
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const spot = pin ?? was?.spot ?? null;
  const moved = !!shelter?.approved && !!was && (form.address.trim() !== was.address || !!pin);
  const close = () => { pickOnMap(null); onDone(); };

  async function save() {
    if (!form.name.trim() || !form.address.trim() || !spot) return notify(note(false, 'Add a name, the exact address and a place on the map'));
    setBusy(true);
    const r = await run(client.mutations.saveShelter({ ...(id ? { shelterId: id } : {}), ...form, ...spot }));
    if (r.ok) await reload(); // so it is in the list before the form goes away
    notify(r);
    setBusy(false);
    if (r.ok) close();
  }

  return (
    <div className="form">
      {FIELDS.map((f) => (
        <label key={f.key} className="field small">
          {f.label}
          <input maxLength={f.max} disabled={busy} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
        </label>
      ))}
      <div className="row">
        <button className="ghost small" onClick={() => pickOnMap((lat, lng) => setPin({ lat, lng }))}>{spot ? 'Move the pin' : 'Place it on the map'}</button>
        {spot && <span className="muted small">📍 {pin ? 'Location picked' : 'Location set'}. The public map shows it only to about 1 km.</span>}
      </div>
      {moved && <div className="alert small">A new address or pin has to be verified again. Until then volunteers can't claim runs to this shelter.</div>}
      <div className="row">
        <button disabled={busy} onClick={save}>{shelter ? 'Save' : 'Register'}</button>
        <button className="ghost" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}
