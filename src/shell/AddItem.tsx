// Pick several items from the list at once: each tap adds one more of that
// item, "−" takes one back, and Save adds them all. Only listed items exist.
import { useState } from 'react';
import { byCategory, countOf, findCategories } from '../../shared/domain';
import { Icon, ItemPicture } from './look';

export type Picks = Record<string, number>;

export function AddItem({ have, busy = false, onSave, onClose }: {
  /** Items already on the page: listed after the new ones. */
  have: string[];
  busy?: boolean;
  /** Gives back the items it saved, so a second try cannot add them twice. */
  onSave: (picks: Picks) => Promise<string[]>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [picks, setPicks] = useState<Picks>({});
  const found = findCategories(text);
  // New ones first; typing finds the others too.
  const shown = [...found].sort((a, b) => Number(have.includes(a.id)) - Number(have.includes(b.id)));
  const picked = Object.entries(picks).sort(([a], [b]) => byCategory(a, b));
  const more = (id: string, by: number) =>
    setPicks(({ [id]: was = 0, ...rest }) => (was + by > 0 ? { ...rest, [id]: Math.min(10000, was + by) } : rest));

  async function save() {
    const saved = await onSave(picks);
    setPicks(({ ...left }) => {
      for (const id of saved) delete left[id];
      return left;
    });
  }

  return (
    <div className="add-panel">
      <div className="row">
        <span className="search-box">
          <Icon name="search" />
          <input
            type="text"
            autoFocus={window.matchMedia('(pointer: fine)').matches} // a phone's keyboard would hide the pictures
            autoComplete="off"
            maxLength={30}
            aria-label="Search items"
            placeholder="Search items"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'Enter' && text.trim() && shown[0] && !e.nativeEvent.isComposing) more(shown[0].id, 1);
            }}
          />
        </span>
        <button className="round soft" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="pick-items">
        {shown.map((c) => {
          const n = picks[c.id] ?? 0;
          return (
            <div key={c.id} className={`pick-cell${n ? ' picked' : ''}`}>
              <button className="pick-item" disabled={busy} aria-label={n ? `${c.label}: ${n}. Tap for one more` : `Add ${c.label}`} onClick={() => more(c.id, 1)}>
                <ItemPicture category={c.id} size={44} />
                <span>{c.label}</span>
              </button>
              {n > 0 && <span key={n} className="pick-count pop" aria-hidden="true">{n}</span>}
              {n > 0 && <button className="pick-less" disabled={busy} aria-label={`One less ${c.label}`} onClick={() => more(c.id, -1)}>−</button>}
            </div>
          );
        })}
      </div>
      <div role="status" className="small">{shown.length === 0 && `“${text.trim()}” is not on the list.`}</div>
      <div className="row pick-save">
        <span className="fill small">
          {picked.length ? picked.map(([id, n]) => countOf(id, n)).join(', ') : 'Tap an item to add it, tap again for more.'}
        </span>
        {picked.length > 0 && <button className="text" disabled={busy} onClick={() => setPicks({})}>Clear</button>}
        <button disabled={busy || !picked.length} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}
