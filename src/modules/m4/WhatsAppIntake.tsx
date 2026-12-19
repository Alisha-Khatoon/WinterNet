// M4 · Shelter › Needs: paste a WhatsApp message, get the needs out of it
// (Amazon Bedrock, with a keyword fallback), check them, then save.
import { useState } from 'react';
import { categoryLabel } from '../../../shared/domain';
import { client, isMine, note, run } from '../../shell/data';
import type { ViewProps } from '../../shell/data';
import { Card } from '../../shell/ui';

interface Row { category: string; quantity: number; keep: boolean }

export function WhatsAppIntake({ userId, snap, notify }: ViewProps) {
  const mine = snap.shelters.filter((s) => isMine(s, userId));
  const [text, setText] = useState('');
  const [shelterId, setShelterId] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [neededBy, setNeededBy] = useState<string | null>(null);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const target = shelterId || mine[0]?.id;

  if (mine.length === 0) return null;

  async function parse() {
    setBusy(true);
    const r = await client.queries.parseNeeds({ text });
    setBusy(false);
    if (!r.data) return notify(note(false, r.errors?.[0]?.message ?? 'Could not read the message'));
    const items = (r.data.items ?? []).filter((i): i is NonNullable<typeof i> => !!i);
    if (!items.length) return notify(note(false, 'No items found. Try e.g. "20 kambal aur 10 sweater chahiye kal tak"'));
    setRows(items.map((i) => ({ category: i.category, quantity: i.quantity, keep: true })));
    setNeededBy(r.data.neededBy ?? null);
    setSource(r.data.source);
  }

  async function save() {
    if (!rows || !target) return;
    setBusy(true);
    let last = note(true, 'Saved');
    for (const row of rows.filter((x) => x.keep)) {
      // The message says what is needed now, on top of what already counts.
      const n = snap.needs.find((x) => x.shelterId === target && x.category === row.category);
      const needed = (n?.received ?? 0) + (n?.pledged ?? 0) + row.quantity;
      last = await run(client.mutations.setNeed({ shelterId: target, category: row.category, needed, urgentBy: neededBy }));
      if (!last.ok) break;
    }
    notify(last);
    setBusy(false);
    if (last.ok) {
      setRows(null);
      setText('');
    }
  }

  return (
    <Card title="Paste a WhatsApp message">
      <p className="muted small">Forwarded a request in Hindi or English? Paste it and check what we read before saving.</p>
      {mine.length > 1 && (
        <select value={target} onChange={(e) => setShelterId(e.target.value)}>
          {mine.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <textarea rows={3} maxLength={1000} placeholder="e.g. Bhaiya 30 kambal aur 15 sweater chahiye, aaj raat 10 baje tak" value={text} onChange={(e) => setText(e.target.value)} />
      <button disabled={busy || text.trim().length < 3} onClick={parse}>{busy && !rows ? 'Reading…' : 'Read message'}</button>
      {rows && (
        <div className="sub-card">
          <div className="muted small">
            {source === 'AI' ? 'Read by Amazon Bedrock (Nova Lite).' : 'Read by keyword matching (AI unavailable).'} Untick anything that's wrong.
          </div>
          {rows.map((r, i) => (
            <label key={r.category} className="check row">
              <input type="checkbox" checked={r.keep} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)))} />
              <input type="number" min={1} value={r.quantity} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)))} />
              {categoryLabel(r.category)} more needed
            </label>
          ))}
          {neededBy && <div className="small">Needed by {new Date(neededBy).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div>}
          <div className="row">
            <button disabled={busy} onClick={save}>Add to needs</button>
            <button className="ghost" onClick={() => setRows(null)}>Discard</button>
          </div>
        </div>
      )}
    </Card>
  );
}
