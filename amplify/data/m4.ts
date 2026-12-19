// M4 WhatsApp intake and public ledger.
import { a } from '@aws-amplify/backend';
import { operations } from '../functions/operations/resource';

export const m4Schema = {
  ParsedItem: a.customType({ category: a.string().required(), quantity: a.integer().required() }),
  ParsedNeeds: a.customType({
    source: a.string().required(), // AI | KEYWORDS
    items: a.ref('ParsedItem').array().required(),
    neededBy: a.string(),
    note: a.string(),
  }),
  ImpactRow: a.customType({ label: a.string().required(), count: a.integer().required() }),
  ImpactSummary: a.customType({
    since: a.string().required(),
    confirmedItems: a.integer().required(),
    confirmedRuns: a.integer().required(),
    rejectedItems: a.integer().required(),
    byArea: a.ref('ImpactRow').array().required(),
    byPoint: a.ref('ImpactRow').array().required(),
    byItem: a.ref('ImpactRow').array().required(),
  }),

  // Read-only: turns a message into needs for the coordinator to confirm.
  parseNeeds: a
    .query()
    .arguments({ text: a.string().required() })
    .returns(a.ref('ParsedNeeds'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  // Public ledger of code-confirmed deliveries (no sign-in).
  publicImpact: a
    .query()
    .returns(a.ref('ImpactSummary'))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.function(operations)),
};
