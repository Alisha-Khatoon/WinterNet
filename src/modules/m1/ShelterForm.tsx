// M1 · Shelter: register a shelter, or edit one.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { client, note, run } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';

type Spot = { lat: number; lng: number };
const FIELDS = [
  { key: 'name', label: 'Name', max: 80 },
  { key: 'area', label: 'Area', max: 80 },
  { key: 'address', label: 'Exact address (private)', max: 200 },
  { key: 'phone', label: 'Phone (private)', max: 30 },
] as const;

export function ShelterForm({ shelter, notify, reload, pickOnMap, onDone, children }: ViewProps & { shelter?: Shelter; onDone: (id?: string) => void; children?: ReactNode }) {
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
  const close = (saved?: string) => { pickOnMap(null); onDone(saved); };

  async function save() {
    if (!form.name.trim() || !form.address.trim() || !spot) return notify(note(false, 'Add a name, the exact address and a place on the map'));
    setBusy(true);
    const r = await run(client.mutations.saveShelter({ ...(id ? { shelterId: id } : {}), ...form, ...spot }));
    if (r.ok) await reload(); // so it is in the list before the form goes away
    notify(r);
    setBusy(false);
    if (r.ok) close(r.refId ?? undefined);
  }

  return (
    <div className="form">
      <div className="fields">
        {FIELDS.map((f) => (
          <label key={f.key} className="field">
            {f.label}
            <input type={f.key === 'phone' ? 'tel' : 'text'} maxLength={f.max} disabled={busy} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
          </label>
        ))}
      </div>
      {moved && <div className="note small">A new address or pin has to be verified again. Until then volunteers can't claim runs to this shelter.</div>}
      {!shelter && <div className={pin ? 'small' : 'small muted'}>{pin ? 'Pin placed' : 'Tap the map to place it'}</div>}
      <div className="row">
        <button disabled={busy} onClick={save}>{shelter ? 'Save' : 'Register'}</button>
        <button className="soft" onClick={() => close()}>Cancel</button>
        {shelter && <button className="text" onClick={() => pickOnMap((lat, lng) => setPin({ lat, lng }))}>{pin ? 'Pin moved' : 'Move the pin'}</button>}
        <span className="fill" />
        {children}
      </div>
    </div>
  );
}
