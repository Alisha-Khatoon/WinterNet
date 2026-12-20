// Who is signed in (name and role), with sign out inside.
import { useEffect, useRef, useState } from 'react';

export function AccountMenu({ name, role, email, onSignOut }: { name: string; role: string; email: string; onSignOut: () => void }) {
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

  return (
    <div className="account" ref={box}>
      <button ref={button} className="ghost account-btn" aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen(!open)}>
        <span className="account-who">
          <span className="account-name">{name}</span>
          <span className="muted small">{role}</span>
        </span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div id="account-menu" className="card account-menu">
          {email && <div className="muted small">Signed in as {email}</div>}
          <button className="ghost" onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
