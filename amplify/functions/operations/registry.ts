// Every module registers its GraphQL operations here. To add one: export a
// HandlerMap from your module file and list it below.
import type { HandlerMap } from './common';
import { coreHandlers } from './core';
import { m1Handlers } from './m1';
import { m2Handlers } from './m2';
import { m3Handlers } from './m3';
import { m4Handlers } from './m4';

export const HANDLERS: HandlerMap = { ...coreHandlers, ...m1Handlers, ...m2Handlers, ...m3Handlers, ...m4Handlers };

/** Operations anyone may call without signing in (API key). */
export const PUBLIC_OPERATIONS = new Set(['publicImpact', 'alertAudio']);

/** Operations whose result is data, not a ChangeResult. */
export const QUERY_OPERATIONS = new Set(['myHandoverCodes', 'runDetails', 'rescueDetails', 'parseNeeds', 'publicImpact', 'alertAudio']);
