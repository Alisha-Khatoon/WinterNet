// Small building blocks shared by every module's screens.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { client, run } from './data';
import type { Change } from './data';
import { DEMO_MODE } from '../demoAccounts';
import { Icon } from './look';

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** The result of what you just did. Good news leaves by itself; errors wait for a tap. */
export function Toast({ toast, onClose }: { toast: Change | null; onClose: () => void }) {
  // Keep showing the last one while it slides away.
  const [shown, setShown] = useState<Change | null>(null);
  if (toast && toast !== shown) setShown(toast);
  useEffect(() => {
    if (toast) return;
    const t = setTimeout(() => setShown(null), 240);
    return () => clearTimeout(t);
  }, [toast]);
  if (!shown) return null;
  return (
    <div key={shown.at + shown.message} className={`toast ${shown.ok ? 'ok' : 'bad'}${toast ? '' : ' leaving'}`} role={shown.ok ? 'status' : 'alert'} onClick={onClose}>
      <span>{shown.message}</span>
      {!shown.ok && <button aria-label="Dismiss"><Icon name="close" /></button>}
    </div>
  );
}

/** The pages of a role. The highlight slides to the page you choose. */
export function Tabs<T extends { id: string; label: string; icon: Parameters<typeof Icon>[0]['name'] }>({ pages, current, onChoose }: { pages: T[]; current?: string; onChoose: (id: string) => void }) {
  const nav = useRef<HTMLElement>(null);
  const [spot, setSpot] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-current]');
      setSpot(on ? { left: on.offsetLeft, width: on.offsetWidth } : null);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, [current, pages]);
  return (
    <nav className="tabs" aria-label="Pages" hidden={pages.length < 2} ref={nav}>
      {spot && <span className="tab-spot" style={{ width: spot.width, transform: `translateX(${spot.left}px)` }} />}
      {pages.map((p) => (
        <button key={p.id} aria-current={p.id === current ? 'page' : undefined} onClick={() => onChoose(p.id)}><Icon name={p.icon} size={22} />{p.label}</button>
      ))}
    </nav>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** A short status. `ok` = fine, `wait` = waiting for someone, `bad` = needs attention. */
export function Chip({ tone = '', children }: { tone?: '' | 'ok' | 'wait' | 'bad' | 'cold'; children: ReactNode }) {
  return <span className={`chip ${tone}`}>{children}</span>;
}

/** Opens Google Maps with the way there. Nothing until we know where it is. */
export function Directions({ lat, lng, children = 'Directions' }: { lat?: number | null; lng?: number | null; children?: ReactNode }) {
  if (!lat || !lng) return null;
  return (
    <a className="go" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`} target="_blank" rel="noreferrer">
      <Icon name="pin" />{children}
    </a>
  );
}

export function Phone({ number, children }: { number?: string | null; children?: ReactNode }) {
  if (!number) return null;
  return <a className="go" href={`tel:${number}`}><Icon name="phone" />{children ?? number}</a>;
}

/** Things that are rarely needed, one tap away. */
export function More({ label = 'More', children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <details className="more">
      <summary>{label}</summary>
      {children}
    </details>
  );
}

/** Choose which of your places the page shows. With one place it is just the heading. */
export function PlacePick({ places, value, onChange, label }: { places: { id: string; name: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  if (places.length < 2) return <h1>{places[0]?.name}</h1>;
  return (
    <h1>
      <select className="place-pick" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </h1>
  );
}

/**
 * For the "Try it as" demo accounts: take over the demo collection points
 * or shelters so the screens have something to manage. Demo environment only.
 */
export function AdoptDemo({ kind, notify }: { kind: 'POINTS' | 'SHELTERS'; notify: (c: Change) => void }) {
  const [busy, setBusy] = useState(false);
  if (!DEMO_MODE) return null;
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        notify(await run(client.mutations.adoptDemo({ kind })));
        setBusy(false);
      }}
    >
      Use the demo {kind === 'POINTS' ? 'collection points' : 'shelters'}
    </button>
  );
}
