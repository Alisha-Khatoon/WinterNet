// Small building blocks shared by every module's screens.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { client, run } from './data';
import type { Change } from './data';
import { DEMO_MODE } from '../demoAccounts';

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || actions) && (
        <div className="row spread card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** One status style for every flow in the app. */
export function Pill({ status, children }: { status: string; children?: ReactNode }) {
  return <span className={`pill ${status.toLowerCase()}`}>{children ?? status.replace(/_/g, ' ').toLowerCase()}</span>;
}

export function Reasons({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <div className="reasons">
      {reasons.map((r) => (
        <span key={r} className={`reason ${r.startsWith('Cold') ? 'cold' : ''}`}>
          {r}
        </span>
      ))}
    </div>
  );
}

/**
 * For the "Try a role" demo accounts: take over the demo collection points
 * or shelters so the screens have something to manage. Demo environment only.
 */
export function AdoptDemo({ kind, notify }: { kind: 'POINTS' | 'SHELTERS'; notify: (c: Change) => void }) {
  const [busy, setBusy] = useState(false);
  if (!DEMO_MODE) return null;
  return (
    <button
      className="ghost small"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        notify(await run(client.mutations.adoptDemo({ kind })));
        setBusy(false);
      }}
    >
      Manage the demo {kind === 'POINTS' ? 'collection points' : 'shelters'}
    </button>
  );
}
