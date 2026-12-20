// Single Lambda behind all custom GraphQL operations. Amplify Gen 2 passes
// the operation's name in event.fieldName.
import { AdminGetUserCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import type { AppSyncIdentityCognito, AppSyncResolverEvent } from 'aws-lambda';
import { UserError } from './common';
import type { Ctx } from './common';
import { HANDLERS, PUBLIC_OPERATIONS, QUERY_OPERATIONS } from './registry';
import { liveStore, snsNotifier } from './runtime';

const cognito = new CognitoIdentityProviderClient({});
const names = new Map<string, string>();

// Amplify Gen 2 invokes the Lambda with `fieldName` at the TOP level of the
// event (not under `info` like a plain AppSync resolver), so read both.
type AmplifyEvent = AppSyncResolverEvent<Record<string, unknown>> & { fieldName?: string };

export const handler = async (event: AmplifyEvent) => {
  const field = event.fieldName ?? event.info?.fieldName ?? '';
  const run = HANDLERS[field];
  if (!run) throw new Error(`Unknown operation ${field}`);

  const id = event.identity as AppSyncIdentityCognito | null;
  const ctx: Ctx | null = id?.sub
    ? { userId: id.sub, username: id.username, displayName: await displayNameOf(id.username), groups: id.groups ?? [] }
    : null;
  if (!ctx && !PUBLIC_OPERATIONS.has(field)) throw new Error('Not signed in');

  try {
    return await run({ store: liveStore(), notifier: snsNotifier }, ctx, event.arguments ?? {});
  } catch (e) {
    if (e instanceof UserError) {
      // Actions: a friendly message the UI shows inline. Queries: a GraphQL
      // error, because their return type has no message field.
      if (!QUERY_OPERATIONS.has(field)) return { ok: false, kind: field, message: e.message, at: new Date().toISOString() };
      throw new Error(e.message);
    }
    throw e;
  }
};

/** The name given at sign-up (preferred_username), never the Cognito ID. */
async function displayNameOf(username: string) {
  const cached = names.get(username);
  if (cached) return cached;
  try {
    const u = await cognito.send(new AdminGetUserCommand({ UserPoolId: process.env.USER_POOL_ID, Username: username }));
    const name = u.UserAttributes?.find((a) => a.Name === 'preferred_username')?.Value ?? 'Volunteer';
    names.set(username, name);
    return name;
  } catch {
    return 'Volunteer';
  }
}