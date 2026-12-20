// Where you are in the app, kept in the address (#/volunteer/rescue), so a
// reload stays there and Back goes where people expect. Small choices that a
// reload should not forget (your spot, the chosen point) are kept for the tab.
import { useState } from 'react';
import type { Role } from '../../shared/domain';

const SLUG: Record<Role, string> = { VOLUNTEER: 'volunteer', COLLECTOR: 'collector', SHELTER: 'shelter', ADMIN: 'coordinator' };
export type Extra = 'report' | 'new' | null;
const EXTRA: Record<Exclude<Extra, null>, string> = { report: 'request-rescue', new: 'new' };

/** `#/volunteer/rescue`, `#/collector/new`; a role with one page leaves the page out. */
export function hashOf(role: Role, page: string, only: boolean, extra: Extra): string {
  return `#/${SLUG[role]}${only ? '' : `/${page}`}${extra ? `/${EXTRA[extra]}` : ''}`;
}

export function readHash(hash = window.location.hash): { role?: Role; page?: string; extra: Extra } {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const role = (Object.keys(SLUG) as Role[]).find((k) => SLUG[k] === parts[0]);
  const last = parts.at(-1);
  const extra: Extra = last === EXTRA.report ? 'report' : last === EXTRA.new ? 'new' : null;
  return { role, page: extra && parts.length === 2 ? undefined : parts[1], extra };
}

/** Like useState, but a reload of this tab keeps the value. */
export function useKept<T>(key: string, first: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(`winternet:${key}`);
      return raw === null ? first : (JSON.parse(raw) as T);
    } catch {
      return first;
    }
  });
  const set = (v: T) => {
    setValue(v);
    try {
      if (v === null || v === undefined || v === '') sessionStorage.removeItem(`winternet:${key}`);
      else sessionStorage.setItem(`winternet:${key}`, JSON.stringify(v));
    } catch {
      // private mode: it just will not survive a reload
    }
  };
  return [value, set];
}

/** Forget everything kept, at sign-out: the next person starts fresh. */
export function forgetKept() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('winternet:')) sessionStorage.removeItem(k);
  } catch {
    // nothing kept
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}
