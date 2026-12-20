// M4 · Shelter: paste a WhatsApp message, get the needs out of it
// (Amazon Bedrock, with a keyword fallback), check them, then save.
import { useState } from 'react';
import { isPast, istInput, istIso } from '../../../shared/deadline';
import { categoryLabel } from '../../../shared/domain';
import { client, note, run } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';
import { Icon, Stepper } from '../../shell/look';
import { Card, Chip } from '../../shell/ui';

interface Row { category: string; quantity: number; keep: boolean }

export function WhatsAppIntake({ shelter, snap, notify, reload }: ViewProps & { shelter: Shelter }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [neededBy, setNeededBy] = useState(''); // as the input shows it; empty = keep each item's deadline
  const [extra, setExtra] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const kept = rows?.filter((r) => r.keep) ?? [];

  async function parse() {
    setBusy(true);
    const r = await client.queries.parseNeeds({ text });
    setBusy(false);
    if (!r.data) return notify(note(false, r.errors?.[0]?.message ?? 'Could not read the message'));
    const items = (r.data.items ?? []).filter((i): i is NonNullable<typeof i> => !!i);
    if (!items.length) return notify(note(false, 'No items found. Try e.g. "20 kambal aur 10 sweater chahiye kal tak"'));
    setRows(items.map((i) => ({ category: i.category, quantity: i.quantity, keep: true })));
    setNeededBy(r.data.neededBy ? istInput(r.data.neededBy) : '');
    setExtra(r.data.note ?? '');
    setSource(r.data.source);
  }

  const openNow = (category: string) => snap.needs.find((x) => x.shelterId === shelter.id && x.category === category)?.openQty ?? 0;

  async function save() {
    if (!kept.length) return;
    setBusy(true);
    const added: string[] = [];
    let failed = null;
    for (const row of kept) {
      const r = await run(
        client.mutations.setNeed({ shelterId: shelter.id, category: row.category, addQty: row.quantity, ...(neededBy ? { urgentBy: istIso(neededBy) } : {}) }),
      );
      if (!r.ok) { failed = r; break; }
      added.push(`${row.quantity} ${categoryLabel(row.category).toLowerCase()}`);
      // Saved rows leave the list, so trying again can't add them twice.
      setRows((all) => all?.filter((x) => x.category !== row.category) ?? null);
    }
    if (added.length) await reload();
    setBusy(false);
    if (failed) return notify(note(false, added.length ? `Added ${added.join(' and ')}, but not the rest: ${failed.message}` : failed.message));
    notify(note(true, `Added ${added.join(' and ')} to what ${shelter.name} needs.`));
    setRows(null);
    setText('');
  }

  return (
    <Card title={<span className="go"><Icon name="chat" />WhatsApp request</span>} className="mint">
      <div className="form">
        <textarea rows={2} maxLength={1000} aria-label="WhatsApp message" placeholder="Bhaiya 30 kambal aur 15 sweater chahiye, aaj raat 10 baje tak" value={text} onChange={(e) => setText(e.target.value)} />
        {!rows && <div className="row"><span className="fill small">Paste it in Hindi or English</span><button disabled={busy || text.trim().length < 3} onClick={parse}>{busy ? 'Reading…' : 'Read'}</button></div>}
        {rows && (
          <>
            {rows.map((r, i) => {
              const set = (change: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...change } : x)));
              const after = openNow(r.category) + r.quantity;
              return (
                <div key={r.category} className="read-row">
                  <label className="check"><input type="checkbox" disabled={busy} checked={r.keep} onChange={(e) => set({ keep: e.target.checked })} />{categoryLabel(r.category)}</label>
                  {r.keep && after !== r.quantity && <span className="small muted">{after < 0 ? `${-after} extra` : `${after} to go`} in all</span>}
                  <Stepper label={`${categoryLabel(r.category)} to add`} min={1} disabled={busy || !r.keep} value={r.quantity} onChange={(quantity) => set({ quantity })} />
                </div>
              );
            })}
            <div className="row">
              <label className="fill" htmlFor="read-by"><strong>Needed by</strong></label>
              {neededBy && <button className="text" disabled={busy} onClick={() => setNeededBy('')}>Clear</button>}
              <input id="read-by" type="datetime-local" disabled={busy} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
            </div>
            {neededBy && isPast(istIso(neededBy)) && <div className="small">This time has already passed.</div>}
            {extra && <div className="small">Also in the message: {extra}</div>}
            <div className="row">
              <span className="fill"><Chip>{source === 'AI' ? 'Read by Amazon Bedrock' : 'Read by keywords'}</Chip></span>
              <button className="soft" disabled={busy} onClick={() => setRows(null)}>Discard</button>
              <button disabled={busy || !kept.length || kept.some((r) => r.quantity < 1)} onClick={save}>{busy ? 'Adding…' : 'Add'}</button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
