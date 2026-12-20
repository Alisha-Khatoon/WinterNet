// Shared building blocks for every module's business rules.
import { TransactionFailed } from './store';
import type { Item, Store, TableName } from './store';

export interface Ctx {
  userId: string; // Cognito sub
  username: string;
  groups: string[];
  displayName: string; // the name given at sign-up
}

/** Who an SNS message is for. Subscriptions filter on these values. */
export type Audience = 'ROLE_VOLUNTEER' | 'ROLE_SHELTER' | 'ROLE_COLLECTOR' | 'ALL';

export interface Notifier {
  /** One person (by Cognito sub). */
  notify(userId: string, subject: string, message: string): Promise<void>;
  /** Everyone in a role. */
  broadcast(audience: Audience, subject: string, message: string): Promise<void>;
}

export interface Deps {
  store: Store;
  notifier: Notifier;
}

/** A module handler. ctx is null only for public (API-key) queries. */
export type Handler = (deps: Deps, ctx: Ctx | null, args: any) => Promise<unknown>;
export type HandlerMap = Record<string, Handler>;

export interface ChangeResult {
  ok: boolean;
  message: string;
  kind: string;
  refId?: string | null;
  revealedAddress?: string | null;
  at: string;
}

/** A problem the user can fix; shown as a friendly message, not a crash. */
export class UserError extends Error {}

export const now = () => new Date().toISOString();
export const ACTIVE = ['CLAIMED', 'PICKED_UP'];

export const result = (kind: string, ok: boolean, message: string, extra: Partial<ChangeResult> = {}): ChangeResult => ({
  kind,
  ok,
  message,
  at: now(),
  ...extra,
});

/** Amplify stores owner as "<sub>::<username>". */
export const ownerString = (ctx: Ctx) => `${ctx.userId}::${ctx.username}`;
export const isOwner = (item: Item, ctx: Ctx) =>
  typeof item.owner === 'string' && item.owner.split('::')[0] === ctx.userId;
export const isAdmin = (ctx: Ctx) => ctx.groups.includes('ADMIN');

/** Throws unless signed in. Public queries never call this. */
export function signedIn(ctx: Ctx | null): Ctx {
  if (!ctx) throw new UserError('Please sign in first');
  return ctx;
}

export function requireRole(ctx: Ctx, ...roles: string[]) {
  if (isAdmin(ctx)) return;
  if (!roles.some((r) => ctx.groups.includes(r))) {
    throw new UserError(`This action needs one of these roles: ${roles.join(', ')}`);
  }
}

export function requireInt(name: string, v: unknown, min: number, max = 100000): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new UserError(`${name} must be a whole number between ${min} and ${max}`);
  }
  return v;
}

/** Amplify-managed tables expect these on every row so GraphQL reads work. */
export const meta = (typename: string) => {
  const t = now();
  return { __typename: typename, createdAt: t, updatedAt: t };
};

export async function mustGet(store: Store, table: TableName, id: string, what: string) {
  const it = await store.get(table, id);
  if (!it) throw new UserError(`${what} not found`);
  return it;
}

/** Create a row if missing. Losing the race to create it is fine. */
export async function ensureRow(store: Store, table: TableName, item: Item) {
  try {
    await store.transact([{ kind: 'put', table, item, ifNotExists: true }]);
  } catch (e) {
    if (!(e instanceof TransactionFailed)) throw e;
  }
}

/** Random 4-digit code, 1000–9999. */
export function fourDigitCode(rand: (min: number, max: number) => number): string {
  return String(rand(1000, 10000));
}
