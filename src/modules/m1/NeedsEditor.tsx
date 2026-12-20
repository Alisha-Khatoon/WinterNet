// M1 · Shelter › Needs: your shelters, and what each one needs.
import { useState } from 'react';
import { CATEGORIES, categoryLabel } from '../../../shared/domain';
import { isPast, istInput, istIso, nextTenPm } from '../../../shared/deadline';
import { client, isMine, newest, run, timeIST } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';
import { AdoptDemo, Card, Empty } from '../../shell/ui';
import { ShelterForm } from './ShelterForm';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ShelterNeedsCard(props: ViewProps) {
  const { userId, snap, notify, pickOnMap } = props;
  // Newest first, so a shelter you just registered is on top; closed ones last.
  const mine = snap.shelters.filter((s) => isMine(s, userId)).sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || newest(a, b));
  const [adding, setAdding] = useState(false);

  return (
    <Card title="What your shelter needs" actions={!adding && <button className="small ghost" onClick={() => setAdding(true)}>+ Register shelter</button>}>
      {adding && <ShelterForm {...props} onDone={() => { setAdding(false); pickOnMap(null); }} />}
      {mine.length === 0 && !adding && (
        <Empty>
          You haven't registered a shelter yet. <AdoptDemo kind="SHELTERS" notify={notify} />
        </Empty>
      )}
      {mine.map((s) => <ShelterBlock key={s.id} {...props} s={s} />)}
    </Card>
  );
}

function ShelterBlock({ s, ...props }: ViewProps & { s: Shelter }) {
  const { snap, notify, reload } = props;
  const [open, setOpen] = useState<'edit' | 'close' | null>(null);
  const [busy, setBusy] = useState(false);
  const runs = snap.pickups.filter((p) => p.shelterId === s.id && (p.status === 'CLAIMED' || p.status === 'PICKED_UP')).length;
  const people = snap.reports.filter((r) => r.status === 'HELD' && r.shelterId === s.id).reduce((n, r) => n + (r.bedsHeld ?? 0), 0);

  async function setShelterOpen(to: boolean) {
    setBusy(true);
    const r = await run(client.mutations.setShelterOpen({ shelterId: s.id, open: to }));
    if (r.ok) await reload();
    notify(r);
    setBusy(false);
    setOpen(null);
  }

  return (
    <div className="sub-card">
      <div className="shelter-head">
        <div>
          <strong>{s.name}</strong> <span className="muted small">{s.area}</span>{' '}
          {s.closed ? <span className="pill cancelled">Closed</span> : s.rejected ? <span className="pill cancelled">Not approved by the coordinator</span> : !s.approved && <span className="pill picked_up">Waiting for verification</span>}
        </div>
        <div className="row tight">
          {s.closed ? (
            <button className="ghost small" disabled={busy} onClick={() => setShelterOpen(true)}>Reopen</button>
          ) : (
            <>
              <button className="ghost small" aria-label={`Edit ${s.name}`} disabled={open === 'edit'} onClick={() => setOpen('edit')}>Edit</button>
              <button className="ghost small" aria-label={`Close ${s.name}`} disabled={open === 'close'} onClick={() => setOpen('close')}>Close</button>
            </>
          )}
        </div>
      </div>
      {open === 'edit' && <ShelterForm {...props} shelter={s} onDone={() => setOpen(null)} />}
      {open === 'close' && (
        <div className="alert">
          {people > 0 ? (
            <div>Rescuers are bringing {count(people, 'person', 'people')} here right now. You can close it once they have arrived.</div>
          ) : (
            <div>
              <strong>Close {s.name}?</strong> Volunteers stop seeing it and its open needs are cleared.
              {runs > 0 && ` ${count(runs, 'run')} on the way will be told to take the items elsewhere.`} To open it again, a coordinator has to verify it.
            </div>
          )}
          <div className="row">
            {people === 0 && <button className="danger small" disabled={busy} onClick={() => setShelterOpen(false)}>Close shelter</button>}
            <button className="ghost small" onClick={() => setOpen(null)}>Keep it open</button>
          </div>
        </div>
      )}
      {!s.closed && (
        <>
          {!s.approved && !s.rejected && <div className="muted small">Volunteers can't claim runs to it until a coordinator has verified it.</div>}
          <Needs {...props} shelterId={s.id} />
        </>
      )}
    </div>
  );
}

/** One line per item in need. Tapping a line opens it for editing, one at a time. */
function Needs({ shelterId, snap, notify, reload }: ViewProps & { shelterId: string }) {
  const [edit, setEdit] = useState<{ category: string; total: string; by: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const needOf = (category: string) => {
    const n = snap.needs.find((x) => x.shelterId === shelterId && x.category === category);
    return { needed: n?.needed ?? 0, coming: n?.pledged ?? 0, got: n?.received ?? 0, open: n?.openQty ?? 0, by: n?.urgentBy ?? null };
  };
  const savedBy = (category: string) => { const { by } = needOf(category); return by ? istInput(by) : null; };
  const inNeed = (category: string) => { const n = needOf(category); return n.open !== 0 || n.coming > 0; };

  const start = (category: string) => setEdit({ category, total: String(needOf(category).needed), by: savedBy(category) });
  const changed = !!edit && (edit.total !== String(needOf(edit.category).needed) || edit.by !== savedBy(edit.category));
  const shown = CATEGORIES.filter((c) => inNeed(c.id) || edit?.category === c.id);
  const rest = CATEGORIES.filter((c) => !shown.includes(c));

  async function save() {
    if (!edit) return;
    setBusy(true);
    const r = await run(
      client.mutations.setNeed({
        shelterId,
        category: edit.category,
        needed: Number(edit.total),
        ...(edit.by === null ? { noDeadline: true } : edit.by !== savedBy(edit.category) ? { urgentBy: istIso(edit.by) } : {}),
      }),
    );
    if (r.ok) await reload();
    notify(r);
    setBusy(false);
    if (r.ok) setEdit(null);
  }

  return (
    <div className="needs">
      {shown.length === 0 && <div className="muted small">Nothing needed right now. Paste a message above or add an item.</div>}
      {shown.map((c) => {
        const n = needOf(c.id);
        const on = edit?.category === c.id;
        const facts = [n.coming > 0 && `${n.coming} coming`, n.got > 0 && `${n.got} got`, n.by && n.open > 0 && `by ${timeIST(n.by)}`].filter(Boolean);
        return (
          <div key={c.id} className={`need${on ? ' on' : ''}`}>
            {/* While something is being changed, the other lines wait, so no change is lost by a stray tap. */}
            <button className="need-line" aria-expanded={on} disabled={busy || (changed && !on)} onClick={() => (on ? !changed && setEdit(null) : start(c.id))}>
              <span className="need-name">{c.label}</span>
              <span className="need-facts">{facts.join(' · ')}</span>
              <span className={`need-open${n.open < 0 ? ' neg' : ''}`}>{n.open < 0 ? `${-n.open} extra` : `${n.open} open`}</span>
              <span className="muted" aria-hidden="true">{on ? '▴' : '▾'}</span>
            </button>
            {on && <EditNeed {...{ shelterId, snap, n, edit, changed, busy, save }} onChange={setEdit} onCancel={() => setEdit(null)} />}
          </div>
        );
      })}
      {rest.length > 0 && (
        <select className="small add-item" aria-label="Add an item" value="" disabled={busy || changed} onChange={(e) => start(e.target.value)}>
          <option value="">+ Add an item</option>
          {rest.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      )}
    </div>
  );
}

type Edit = { category: string; total: string; by: string | null };

function EditNeed({ shelterId, snap, n, edit, changed, busy, save, onChange, onCancel }: {
  shelterId: string;
  snap: ViewProps['snap'];
  n: { coming: number; got: number; open: number; by: string | null };
  edit: Edit;
  changed: boolean;
  busy: boolean;
  save: () => void;
  onChange: (e: Edit) => void;
  onCancel: () => void;
}) {
  const label = categoryLabel(edit.category).toLowerCase();
  const ok = /^\d{1,5}$/.test(edit.total);
  const total = ok ? Number(edit.total) : 0;
  const open = total - n.coming - n.got;
  const step = (by: number) => onChange({ ...edit, total: String(Math.min(99999, Math.max(0, total + by))) });
  // Saving tells volunteers only when it leaves more extra than there already is.
  const runs = snap.pickups.filter((p) => p.shelterId === shelterId && p.category === edit.category && (p.status === 'CLAIMED' || p.status === 'PICKED_UP'));
  const carrying = runs.reduce((sum, p) => sum + p.quantity, 0);
  const warn = ok && open < 0 && open < n.open && carrying > 0;

  return (
    <div className="need-edit">
      <div className="row">
        <span className="edit-label small">Total needed</span>
        <button className="ghost step-btn" aria-label={`One less: ${label}`} disabled={busy || total <= 0} onClick={() => step(-1)}>−</button>
        <input type="number" inputMode="numeric" min={0} aria-label={`Total ${label} needed`} disabled={busy} value={edit.total} onChange={(e) => onChange({ ...edit, total: e.target.value })} />
        <button className="ghost step-btn" aria-label={`One more: ${label}`} disabled={busy} onClick={() => step(1)}>+</button>
        {ok && (n.coming > 0 || n.got > 0) && (
          <span className="muted small">{open < 0 ? `${-open} more than needed` : `${open} still open`} after {[n.coming > 0 && `${n.coming} coming`, n.got > 0 && `${n.got} got`].filter(Boolean).join(' and ')}</span>
        )}
      </div>
      <div className="row">
        <span className="edit-label small">Needed by</span>
        {edit.by !== null && <input type="datetime-local" aria-label={`${label} needed by`} disabled={busy} value={edit.by} onChange={(e) => onChange({ ...edit, by: e.target.value })} />}
        <label className="check small">
          <input type="checkbox" disabled={busy} checked={edit.by === null} onChange={(e) => onChange({ ...edit, by: e.target.checked ? null : istInput(n.by ?? nextTenPm()) })} />
          No deadline
        </label>
        {edit.by && isPast(istIso(edit.by)) && <span className="muted small">This time has already passed.</span>}
      </div>
      {warn && (
        <div className="alert small">
          <strong>{count(runs.length, 'volunteer run')} {runs.length === 1 ? 'is' : 'are'} already bringing {carrying} {label}.</strong> With this total, {Math.min(-open, carrying)} would be extra. If you save, the newest runs are told and shown where else to take them.
        </div>
      )}
      <div className="row">
        <button disabled={busy || !ok || !changed || edit.by === ''} onClick={save}>{busy ? 'Saving…' : warn ? 'Save and tell them' : 'Save'}</button>
        <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
