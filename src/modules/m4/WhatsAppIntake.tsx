// M4 · Shelter › Needs: paste a WhatsApp message, get the needs out of it
// (Amazon Bedrock, with a keyword fallback), check them, then save.
import { useState } from 'react';
import { isPast, istInput, istIso } from '../../../shared/deadline';
import { categoryLabel } from '../../../shared/domain';
import { client, isMine, newest, note, run } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card } from '../../shell/ui';

interface Row { category: string; quantity: string; keep: boolean }
const isCount = (v: string) => /^[1-9]\d{0,4}$/.test(v);

export function WhatsAppIntake({ userId, snap, notify, reload }: ViewProps) {
  const mine = snap.shelters.filter((s) => isMine(s, userId) && !s.closed).sort(newest);
  const [text, setText] = useState('');
  const [shelterId, setShelterId] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [neededBy, setNeededBy] = useState(''); // as the input shows it; empty = keep each item's deadline
  const [extra, setExtra] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const target = mine.find((s) => s.id === shelterId)?.id ?? mine[0]?.id;
  const kept = rows?.filter((r) => r.keep) ?? [];

  if (mine.length === 0) return null;

  async function parse() {
    setBusy(true);
    const r = await client.queries.parseNeeds({ text });
    setBusy(false);
    if (!r.data) return notify(note(false, r.errors?.[0]?.message ?? 'Could not read the message'));
    const items = (r.data.items ?? []).filter((i): i is NonNullable<typeof i> => !!i);
    if (!items.length) return notify(note(false, 'No items found. Try e.g. "20 kambal aur 10 sweater chahiye kal tak"'));
    setRows(items.map((i) => ({ category: i.category, quantity: String(i.quantity), keep: true })));
    setNeededBy(r.data.neededBy ? istInput(r.data.neededBy) : '');
    setExtra(r.data.note ?? '');
    setSource(r.data.source);
  }

  const openNow = (category: string) => snap.needs.find((x) => x.shelterId === target && x.category === category)?.openQty ?? 0;

  async function save() {
    if (!target || !kept.length) return;
    setBusy(true);
    const added: string[] = [];
    let failed = null;
    for (const row of kept) {
      const r = await run(
        client.mutations.setNeed({ shelterId: target, category: row.category, addQty: Number(row.quantity), ...(neededBy ? { urgentBy: istIso(neededBy) } : {}) }),
      );
      if (!r.ok) { failed = r; break; }
      added.push(`${row.quantity} ${categoryLabel(row.category).toLowerCase()}`);
      // Saved rows leave the list, so trying again can't add them twice.
      setRows((all) => all?.filter((x) => x.category !== row.category) ?? null);
    }
    if (added.length) await reload();
    setBusy(false);
    if (failed) return notify(note(false, added.length ? `Added ${added.join(' and ')}, but not the rest: ${failed.message}` : failed.message));
    notify(note(true, `Added ${added.join(' and ')} to what ${mine.find((s) => s.id === target)?.name} needs.`));
    setRows(null);
    setText('');
  }

  return (
    <Card title="Paste a WhatsApp message" className="intake">
      <p className="muted small">Forwarded a request in Hindi or English? Paste it and check what we read before saving.</p>
      {mine.length > 1 && (
        <select aria-label="Shelter" value={target} disabled={busy} onChange={(e) => setShelterId(e.target.value)}>
          {mine.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <textarea rows={5} maxLength={1000} aria-label="WhatsApp message" placeholder="e.g. Bhaiya 30 kambal aur 15 sweater chahiye, aaj raat 10 baje tak" value={text} onChange={(e) => setText(e.target.value)} />
      <button disabled={busy || text.trim().length < 3} onClick={parse}>{busy && !rows ? 'Reading…' : 'Read message'}</button>
      {rows && (
        <div className="sub-card">
          <div className="muted small">
            {source === 'AI' ? 'Read by Amazon Bedrock (Nova Lite).' : 'Read by keyword matching (AI unavailable).'} Untick anything that's wrong.
          </div>
          {rows.map((r, i) => {
            const set = (change: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...change } : x)));
            const open = openNow(r.category);
            return (
              <div key={r.category} className="read-row">
                <label className="check"><input type="checkbox" disabled={busy} checked={r.keep} onChange={(e) => set({ keep: e.target.checked })} /> {categoryLabel(r.category)}</label>
                <input type="number" inputMode="numeric" min={1} aria-label={`${categoryLabel(r.category)} to add`} disabled={busy || !r.keep} value={r.quantity} onChange={(e) => set({ quantity: e.target.value })} />
                <span className="sum">{r.keep && isCount(r.quantity) && `${open < 0 ? `${-open} extra` : `${open} open`} + ${r.quantity} = ${open + Number(r.quantity) < 0 ? `${-open - Number(r.quantity)} extra` : open + Number(r.quantity)}`}</span>
              </div>
            );
          })}
          <div className="row">
            <label className="small" htmlFor="read-by">Needed by</label>
            <input id="read-by" type="datetime-local" disabled={busy} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
            {neededBy && <button className="link small" disabled={busy} onClick={() => setNeededBy('')}>Clear</button>}
            <span className="muted small">{!neededBy ? 'No time given: each item keeps the deadline it has.' : isPast(istIso(neededBy)) ? 'This time has already passed.' : ''}</span>
          </div>
          {extra && <div className="small read-note"><span className="muted">Also in the message:</span> {extra}</div>}
          <div className="row">
            <button disabled={busy || !kept.length || !kept.every((r) => isCount(r.quantity))} onClick={save}>{busy ? 'Adding…' : 'Add to needs'}</button>
            <button className="ghost" disabled={busy} onClick={() => setRows(null)}>Discard</button>
          </div>
        </div>
      )}
    </Card>
  );
}
