// Data loading and live updates for the whole app (shared by every module).
import { useCallback, useEffect, useRef, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import type { Role } from '../../shared/domain';

export const client = generateClient<Schema>();

export type Point = Schema['CollectionPoint']['type'];
export type Shelter = Schema['Shelter']['type'];
export type Stock = Schema['Stock']['type'];
export type Need = Schema['Need']['type'];
export type Pickup = Schema['Pickup']['type'];
export type StreetReport = Schema['StreetReport']['type'];
export type ColdAlert = Schema['ColdAlert']['type'];
export type Change = NonNullable<Schema['ChangeResult']['type']>;

export interface Snapshot {
  points: Point[];
  shelters: Shelter[];
  stock: Stock[];
  needs: Need[];
  pickups: Pickup[];
  reports: StreetReport[];
  alerts: ColdAlert[];
}

/** What every screen gets. */
export interface ViewProps {
  userId: string;
  roles: Role[];
  snap: Snapshot;
  notify: (c: Change) => void;
  /** Load everything again now, e.g. to show your own change at once. */
  reload: () => Promise<void>;
  /** Ask the map for a click; the callback gets the picked location. */
  pickOnMap: (fn: ((lat: number, lng: number) => void) | null) => void;
  picked: { lat: number; lng: number } | null;
  /** "New point" or "New shelter", at the top right, was pressed. */
  adding: boolean;
  setAdding: (on: boolean) => void;
  /** Where this page's map opens, e.g. your own shelter. Null: wherever it is. */
  showOnMap: (at: { lat: number; lng: number } | null) => void;
}

const empty: Snapshot = { points: [], shelters: [], stock: [], needs: [], pickups: [], reports: [], alerts: [] };

interface Page<T> { data: T[]; nextToken?: string | null; errors?: { message: string; errorType?: string }[] }
class NotAllowed extends Error {}

async function listAll<T>(fetchPage: (nextToken?: string | null) => Promise<Page<T>>) {
  const out: T[] = [];
  let token: string | null | undefined;
  do {
    const r = await fetchPage(token);
    // A failed read also comes back as an empty list. Never show it as "nothing there".
    const e = r.errors?.[0];
    if (e && !r.data?.length) throw new (e.errorType === 'Unauthorized' ? NotAllowed : Error)(e.message);
    out.push(...r.data);
    token = r.nextToken;
  } while (token);
  return out;
}

/** Like listAll, but an empty list instead of an error for things this role can't read. */
async function listIfAllowed<T>(fetchPage: (nextToken?: string | null) => Promise<Page<T>>) {
  try {
    return await listAll(fetchPage);
  } catch (e) {
    if (e instanceof NotAllowed) return [];
    throw e;
  }
}

/** `canSeeReports` is null until we know the person's role; nothing loads before that. */
export function useSnapshot(canSeeReports: boolean | null) {
  const [snap, setSnap] = useState<Snapshot>(empty);
  const [loading, setLoading] = useState(true);
  const [feed, setFeed] = useState<Change[]>([]);
  const inflight = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<() => Promise<void>>(undefined);

  const reload = useCallback(async () => {
    // Collapse bursts of change events into one refetch. A change that lands
    // while we are loading may be missing from that load, so load once more.
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    inflight.current = (async () => {
      const o = { limit: 1000 };
      do {
        again.current = false;
        const [points, shelters, stock, needs, pickups, reports, alerts] = await Promise.all([
          listAll((nextToken) => client.models.CollectionPoint.list({ ...o, nextToken })),
          listAll((nextToken) => client.models.Shelter.list({ ...o, nextToken })),
          listAll((nextToken) => client.models.Stock.list({ ...o, nextToken })),
          listAll((nextToken) => client.models.Need.list({ ...o, nextToken })),
          listAll((nextToken) => client.models.Pickup.list({ ...o, nextToken })),
          canSeeReports ? listIfAllowed((nextToken) => client.models.StreetReport.list({ ...o, nextToken })) : Promise.resolve([]),
          listIfAllowed((nextToken) => client.models.ColdAlert.list({ ...o, nextToken })),
        ]);
        setSnap({ points, shelters, stock, needs, pickups, reports, alerts });
        setLoading(false);
        retry.current = undefined;
      } while (again.current);
    })()
      .catch((e) => {
        // Keep what is on screen. One quick retry, then every 30 seconds as usual.
        console.warn('Could not load the latest data', e);
        retry.current ??= setTimeout(() => void latest.current?.(), 3_000);
      })
      .finally(() => {
        inflight.current = null;
      });
    return inflight.current;
  }, [canSeeReports]);

  useEffect(() => {
    // Loading before the role is known would skip the street reports.
    if (canSeeReports === null) return;
    latest.current = reload;
    void reload();
    // Live updates: every successful action anywhere pushes a ChangeResult.
    const sub = client.subscriptions.onChange().subscribe({
      next: (c) => {
        if (!c) return;
        if (c.ok) setFeed((f) => [c, ...f].slice(0, 30));
        void reload();
      },
      error: (e) => console.warn('subscription error', e),
    });
    // Safety net in case the websocket drops (e.g. a phone goes to sleep).
    const t = setInterval(() => {
      if (!inflight.current) void reload();
    }, 30_000);
    return () => {
      sub.unsubscribe();
      clearInterval(t);
      clearTimeout(retry.current);
      retry.current = undefined;
    };
  }, [reload, canSeeReports]);

  return { snap, loading, feed, reload };
}

const fail = (message: string): Change => ({ ok: false, message, kind: 'ERROR', at: new Date().toISOString() });

/** Unwrap an action's response into a ChangeResult. */
export async function run(p: Promise<{ data?: Change | null; errors?: { message: string }[] }>): Promise<Change> {
  try {
    const r = await p;
    if (r.errors?.length) return fail(r.errors[0].message);
    return r.data ?? fail('No response');
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export const isMine = (item: { owner?: string | null }, userId: string) => !!item.owner && item.owner.split('::')[0] === userId;
export const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? id;
export const newest = <T extends { createdAt?: string | null }>(a: T, b: T) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
export const note = (ok: boolean, message: string): Change => ({ ok, message, kind: 'UI', at: new Date().toISOString() });
/** "10:40 pm", for things that happen tonight. */
export const clock = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
export const timeIST = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
