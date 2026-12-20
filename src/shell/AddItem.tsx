// Search the list of items and pick one. Only items on the list can be added.
import { useState } from 'react';
import { findCategories } from '../../shared/domain';
import { Icon, ItemPicture } from './look';

export function AddItem({ have, onPick, onClose }: {
  /** Items already on the page: shown paler, and last. */
  have: string[];
  onPick: (category: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const found = findCategories(text);
  // New ones first; typing finds the others too.
  const shown = [...found].sort((a, b) => Number(have.includes(a.id)) - Number(have.includes(b.id)));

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
              else if (e.key === 'Enter' && text.trim() && shown[0] && !e.nativeEvent.isComposing) onPick(shown[0].id);
            }}
          />
        </span>
        <button className="round soft" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="pick-items">
        {shown.map((c) => (
          <button key={c.id} className={`pick-item${have.includes(c.id) ? ' had' : ''}`} aria-label={have.includes(c.id) ? `${c.label}, already here` : undefined} onClick={() => onPick(c.id)}>
            <ItemPicture category={c.id} size={44} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      <div role="status" className="small">{shown.length === 0 && `“${text.trim()}” is not on the list.`}</div>
    </div>
  );
}
