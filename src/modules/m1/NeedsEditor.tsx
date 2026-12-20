// M1 · Shelter: what it needs, what is coming and what it got.
import { useState } from 'react';
import { byCategory, categoryLabel, countOf } from '../../../shared/domain';
import { isPast, istInput, istIso, nextTenPm } from '../../../shared/deadline';
import { AddItem } from '../../shell/AddItem';
import type { Picks } from '../../shell/AddItem';
import { client, note, run, timeIST } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Icon, ItemPicture, Stepper } from '../../shell/look';
import { Card, Empty } from '../../shell/ui';

type Edit = { category: string; total: number; by: string | null };

/** One line per item in need. Tapping a line opens it for editing, one at a time. */
export function NeedsCard({ shelterId, snap, notify, reload }: ViewProps & { shelterId: string }) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [finding, setFinding] = useState(false); // the list of items is open
  const [busy, setBusy] = useState(false);
  const needOf = (category: string) => {
    const n = snap.needs.find((x) => x.shelterId === shelterId && x.category === category);
    return { needed: n?.needed ?? 0, coming: n?.pledged ?? 0, got: n?.received ?? 0, open: n?.openQty ?? 0, by: n?.urgentBy ?? null };
  };
  const savedBy = (category: string) => { const { by } = needOf(category); return by ? istInput(by) : null; };
  const inNeed = (category: string) => { const n = needOf(category); return n.open !== 0 || n.coming > 0; };

  const start = (category: string) => setEdit({ category, total: needOf(category).needed, by: savedBy(category) });
  const changed = !!edit && (edit.total !== needOf(edit.category).needed || edit.by !== savedBy(edit.category));
  const asked = snap.needs.filter((n) => n.shelterId === shelterId && inNeed(n.category)).map((n) => n.category);
  const shown = [...new Set([...asked, ...(edit ? [edit.category] : [])])].sort(byCategory);

  async function save() {
    if (!edit) return;
    setBusy(true);
    const r = await run(
      client.mutations.setNeed({
        shelterId,
        category: edit.category,
        needed: edit.total,
        ...(edit.by === null ? { noDeadline: true } : edit.by !== savedBy(edit.category) ? { urgentBy: istIso(edit.by) } : {}),
      }),
    );
    if (r.ok) await reload();
    notify(r);
    setBusy(false);
    if (r.ok) setEdit(null);
  }

  /** Adds what was picked to what this shelter needs; each item keeps its own deadline. */
  async function addPicked(picks: Picks) {
    setBusy(true);
    const saved: string[] = [];
    const said: string[] = [];
    let failed = null;
    for (const [category, addQty] of Object.entries(picks).sort(([a], [b]) => byCategory(a, b))) {
      const r = await run(client.mutations.setNeed({ shelterId, category, addQty }));
      if (!r.ok) { failed = r; break; }
      saved.push(category);
      said.push(countOf(category, addQty));
    }
    if (saved.length) await reload();
    setBusy(false);
    if (failed) notify(note(false, said.length ? `Added ${said.join(', ')}, but not the rest: ${failed.message}` : failed.message));
    else {
      notify(note(true, `Now needed: ${said.join(', ')} more.`));
      setFinding(false);
    }
    return saved;
  }

  return (
    <Card
      className="grow"
      title="Needs"
      actions={<button aria-expanded={finding} disabled={busy || changed} onClick={() => { setEdit(null); setFinding(!finding); }}><Icon name="plus" />Add item</button>}
    >
      {finding && <AddItem have={shown} busy={busy} onSave={addPicked} onClose={() => setFinding(false)} />}
      {shown.length === 0 && !finding && <Empty>Nothing needed right now.</Empty>}
      {shown.map((id) => {
        const n = needOf(id);
        const on = edit?.category === id;
        const whole = Math.max(1, n.needed, n.got + n.coming);
        const facts = [n.got > 0 && `${n.got} received`, n.coming > 0 && `${n.coming} coming`, n.by && n.open > 0 && `by ${timeIST(n.by)}`].filter(Boolean).join(', ');
        return (
          <div key={id} className={`need${on ? ' on' : ''}`}>
            {/* While something is being changed, the other lines wait, so no change is lost by a stray tap. */}
            <button className="need-line" title={facts} aria-expanded={on} disabled={busy || (changed && !on)} onClick={() => (on ? !changed && setEdit(null) : start(id))}>
              <ItemPicture category={id} size={40} />
              <span>{categoryLabel(id)}</span>
              <span className="need-bar" role="img" aria-label={facts || 'Nothing yet'}>
                <span className="got" style={{ width: `${(n.got / whole) * 100}%` }} />
                <span className="coming" style={{ width: `${(n.coming / whole) * 100}%` }} />
              </span>
              <span className={`need-open${n.open < 0 ? ' extra' : ''}`}>
                {n.open === 0 ? (n.needed === 0 ? 'new' : 'covered') : <><b>{Math.abs(n.open)}</b> {n.open < 0 ? 'extra' : 'to go'}</>}
              </span>
            </button>
            {on && <EditNeed {...{ shelterId, snap, n, edit, changed, busy, save }} onChange={setEdit} onCancel={() => setEdit(null)} />}
          </div>
        );
      })}
    </Card>
  );
}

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
  const open = edit.total - n.coming - n.got;
  // Saving tells volunteers only when it leaves more extra than there already is.
  const runs = snap.pickups.filter((p) => p.shelterId === shelterId && p.category === edit.category && (p.status === 'CLAIMED' || p.status === 'PICKED_UP'));
  const carrying = runs.reduce((sum, p) => sum + p.quantity, 0);
  const warn = open < 0 && open < n.open && carrying > 0;

  return (
    <div className="need-edit">
      <div className="row">
        <span className="fill">
          Total needed
          {(n.coming > 0 || n.got > 0) && <div className="small muted">{[n.got > 0 && `${n.got} received`, n.coming > 0 && `${n.coming} coming`].filter(Boolean).join(', ')}</div>}
        </span>
        <Stepper label={`Total ${label} needed`} max={9999} disabled={busy} value={edit.total} onChange={(total) => onChange({ ...edit, total })} />
      </div>
      <div className="row">
        <span className="fill">Needed by</span>
        {edit.by !== null && <input type="datetime-local" aria-label={`${label} needed by`} disabled={busy} value={edit.by} onChange={(e) => onChange({ ...edit, by: e.target.value })} />}
        <label className="check small">
          <input type="checkbox" disabled={busy} checked={edit.by === null} onChange={(e) => onChange({ ...edit, by: e.target.checked ? null : istInput(n.by ?? nextTenPm()) })} />
          No deadline
        </label>
        {edit.by && isPast(istIso(edit.by)) && <span className="muted small">This time has already passed.</span>}
      </div>
      {warn && (
        <div className="note small">
          <span><strong>{runs.length} {runs.length === 1 ? 'volunteer is' : 'volunteers are'} already bringing {carrying} {label}.</strong> {Math.min(-open, carrying)} would be extra. If you save, the newest runs are shown where else to take them.</span>
        </div>
      )}
      <div className="row">
        <button disabled={busy || !changed || edit.by === ''} onClick={save}>{busy ? 'Saving…' : warn ? 'Save and tell them' : 'Save'}</button>
        <button className="white" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
