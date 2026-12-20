// The role you are using, with everything about your account inside: switching
// role (coordinators), resetting the demo data, signing out.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Role } from '../../shared/domain';
import { Icon } from './look';

export function AccountMenu({ name, email, role, roles, labels, onRole, onSignOut, children }: {
  name: string;
  email: string;
  /** The role on screen now. */
  role: Role | null;
  /** Every role this person can look at. */
  roles: Role[];
  labels: Record<Role, string>;
  onRole: (r: Role) => void;
  onSignOut: () => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    // Capture: the map stops its own clicks from bubbling up.
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const [first, ...rest] = role ? labels[role].split(' ') : [];

  return (
    <div className="account" ref={box}>
      <button ref={button} className="account-btn" aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen(!open)}>
        {/* On a phone the first word is enough. */}
        {role ? <span>{first}<span className="wide-only">{rest.map((w) => ` ${w}`)}</span></span> : name}
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div id="account-menu" className="account-menu">
          <div>
            <strong>{name}</strong>
            {email && <div className="muted small">{email}</div>}
          </div>
          {roles.length > 1 && (
            <div role="group" aria-label="View as">
              {roles.map((r) => (
                <button key={r} className="role" aria-pressed={r === role} onClick={() => { onRole(r); setOpen(false); }}>{labels[r]}</button>
              ))}
            </div>
          )}
          {children}
          <button className="soft" onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
