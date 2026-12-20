// M4 · Shelter: say, type or paste a message, get the needs out of it (Amazon
// Transcribe for speech, Amazon Bedrock to understand it, with our own reader
// as a fallback), check them, then save.
import { useEffect, useRef, useState } from 'react';
import { isPast, istInput, istIso } from '../../../shared/deadline';
import { categoryLabel } from '../../../shared/domain';
import type { Lang } from '../../../shared/voice';
import { client, note, run } from '../../shell/data';
import type { Shelter, ViewProps } from '../../shell/data';
import { canDictate, dictate, dictationProblem } from '../../shell/dictation';
import { Disc, Icon, ItemPicture, SoundWave, Stepper } from '../../shell/look';
import { Card, Chip } from '../../shell/ui';

const SPEAK: { lang: Lang; label: string; hearing: string; wait: string }[] = [
  { lang: 'hi', label: 'बोलिए', hearing: 'सुन रहे हैं', wait: 'रुकिए…' },
  { lang: 'en', label: 'Speak', hearing: 'Listening', wait: 'One moment…' },
];

interface Row { category: string; quantity: number; keep: boolean }

export function WhatsAppIntake({ shelter, snap, notify, reload }: ViewProps & { shelter: Shelter }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [neededBy, setNeededBy] = useState(''); // as the input shows it; empty = keep each item's deadline
  const [extra, setExtra] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState<Lang | null>(null);
  const [ready, setReady] = useState(false); // now they can talk
  const ear = useRef<AbortController | null>(null);
  const spoken = useRef({ all: '', before: '' });
  useEffect(() => () => ear.current?.abort(), []);
  const kept = rows?.filter((r) => r.keep) ?? [];

  /** Writes down what is said, then reads it, so speaking is all there is to do. */
  async function speak(lang: Lang) {
    if (hearing) return ear.current?.abort(); // the same button ends it
    const mine = new AbortController();
    ear.current = mine;
    setHearing(lang);
    setReady(false);
    const before = text === spoken.current.all ? spoken.current.before : text.trim(); // saying it again replaces what was said, not what was typed
    const whole = (said: string) => `${before} ${said}`.trim().slice(0, 1000);
    try {
      const said = await dictate({ lang, stop: mine.signal, onReady: () => setReady(true), onText: (words) => { spoken.current = { all: whole(words), before }; setText(whole(words)); } });
      setHearing(null);
      if (said) await parse(whole(said));
      else notify(note(false, 'Did not hear anything. Try again, closer to the microphone.'));
    } catch (e) {
      console.warn('Could not listen', e);
      setHearing(null);
      notify(note(false, dictationProblem(e)));
    }
  }

  async function parse(message = text) {
    setBusy(true);
    const r = await client.queries.parseNeeds({ text: message });
    setBusy(false);
    if (!r.data) return notify(note(false, r.errors?.[0]?.message ?? 'Could not read the message'));
    const items = (r.data.items ?? []).filter((i): i is NonNullable<typeof i> => !!i);
    if (!items.length) return notify(note(false, 'No items found. Try "20 kambal aur 10 sweater chahiye kal tak"'));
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
    <Card title={<span className="go"><Icon name="chat" />Message request</span>} className="mint">
      <div className="form">
        <textarea rows={2} maxLength={1000} aria-label="Message" readOnly={!!hearing} placeholder="Bhaiya 30 kambal aur 15 sweater chahiye, aaj raat 10 baje tak" value={text} onChange={(e) => setText(e.target.value)} />
        {!rows && (
          <div className="speak-row">
            {canDictate() && SPEAK.map(({ lang, label, hearing: now, wait }) => {
              const on = hearing === lang;
              return (
                <button key={lang} lang={lang} className={`listen${on ? (ready ? ' playing' : ' on') : ''}`} aria-pressed={on} disabled={busy || (!!hearing && !on)} onClick={() => void speak(lang)}>
                  <Disc tone="green"><Icon name={on ? 'stop' : 'mic'} /></Disc>
                  {on ? (ready ? now : wait) : label}
                  {on && <SoundWave />}
                </button>
              );
            })}
            <button className="read" disabled={busy || !!hearing || text.trim().length < 3} onClick={() => void parse()}>{busy ? 'Reading…' : 'Read'}</button>
          </div>
        )}
        {rows && (
          <>
            {rows.map((r, i) => {
              const set = (change: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...change } : x)));
              const after = openNow(r.category) + r.quantity;
              return (
                <div key={r.category} className="read-row">
                  <label className="check"><input type="checkbox" disabled={busy} checked={r.keep} onChange={(e) => set({ keep: e.target.checked })} /><ItemPicture category={r.category} size={36} />{categoryLabel(r.category)}</label>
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
