// Type a place, pick it from the suggestions that appear, like on a map.
import { useEffect, useId, useRef, useState } from 'react';
import { samePlace, suggestPlaces } from './location';
import type { Place } from './location';
import { Icon } from './look';

const PAUSE_MS = 350;
/** Answers so far, so going back a letter does not ask the service again. */
const answers = new Map<string, Place[]>();

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PlaceSearch<T extends Place>({
  value,
  label,
  placeholder,
  words,
  instant,
  near,
  onPick,
  onClear,
}: {
  /** The place chosen now, shown while nobody is typing. */
  value: string;
  label: string;
  placeholder: string;
  words: { searching: string; none: string; failed: string };
  /** Matches known without asking the service, shown first. */
  instant: (text: string) => T[];
  near: { lat: number; lng: number };
  onPick: (place: T | Place) => void;
  /** Shows × while there is something in the box. */
  onClear?: () => void;
}) {
  const id = useId();
  /** What they are typing, or null when they are not. */
  const [text, setText] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ q: string; places: Place[] | null } | null>(null);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const q = (text ?? '').trim();
  const { lat, lng } = near;

  useEffect(() => {
    if (q.length < 2) return;
    const key = `${q.toLowerCase()}|${lat.toFixed(1)},${lng.toFixed(1)}`;
    let live = true;
    const ask = async () => {
      let places = answers.get(key) ?? null;
      // The service sometimes refuses one request when busy, so ask twice.
      for (const wait of places ? [] : [PAUSE_MS, 1_000]) {
        await pause(wait);
        if (!live) return;
        places = await suggestPlaces(q, { lat, lng }).catch(() => null);
        if (!places) continue;
        answers.set(key, places);
        break;
      }
      if (live) setAnswer({ q, places });
    };
    void ask();
    return () => {
      live = false;
    };
  }, [q, lat, lng]);

  const known = q ? instant(q) : [];
  const done = answer?.q === q;
  // Until the new answer is here, keep what still fits from the last one.
  const places = (answer?.places ?? []).filter((p) => done || p.name.toLowerCase().includes(q.toLowerCase()));
  const options: (T | Place)[] = q ? [...known, ...places.filter((p) => !known.some((k) => samePlace(k, p)))].slice(0, 14) : [];
  const status = q.length < 2 ? '' : !done ? words.searching : answer.places === null ? words.failed : options.length ? '' : words.none;
  const open = options.length > 0 || status !== '';

  const type = (t: string | null) => {
    setText(t);
    setActive(-1);
  };
  const pick = (p: T | Place) => {
    type(null);
    input.current?.blur(); // also puts a phone's keyboard away
    onPick(p);
  };

  return (
    <div className={`place-search${onClear ? ' clearable' : ''}`}>
      <input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={active >= 0 && active < options.length ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        maxLength={80}
        placeholder={placeholder}
        value={text ?? value}
        onFocus={(e) => e.target.select()}
        onClick={() => text === null && input.current?.select()}
        onChange={(e) => type(e.target.value)}
        onBlur={() => type(null)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return; // Enter is choosing a letter in a Hindi keyboard
          if (e.key === 'Escape') type(null);
          else if (e.key === 'Enter' && options.length) {
            e.preventDefault();
            pick(options[active] ?? options[0]);
          } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((n) => (n < 0 && step < 0 ? options.length - 1 : (n + step + options.length) % options.length));
          }
        }}
      />
      {onClear && (text ?? value) !== '' && (
        <button
          type="button"
          className="clear"
          aria-label="Clear"
          title="Clear"
          onMouseDown={(e) => e.preventDefault()} // keep the box from closing first
          onClick={() => {
            type(null);
            onClear();
            input.current?.focus();
          }}
        >
          <Icon name="close" size={18} />
        </button>
      )}
      {open && (
        // Keep the focus in the box, or it would close before the click counts.
        <div className="place-options" onMouseDown={(e) => e.preventDefault()}>
          <ul id={`${id}-list`} role="listbox" aria-label={label}>
            {options.map((p, i) => (
              <li key={`${p.name}-${p.lat}-${p.lng}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(p)}>
                <strong>{p.name}</strong>
                {p.detail && <span className="small">{p.detail}</span>}
              </li>
            ))}
          </ul>
          {status && <div className="small place-status" role="status">{status}</div>}
        </div>
      )}
    </div>
  );
}
