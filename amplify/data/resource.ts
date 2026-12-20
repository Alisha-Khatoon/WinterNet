// The whole GraphQL schema: the shared models plus each module's part.
// Each module keeps its own file (core.ts, m1.ts … m4.ts) so four people
// can work in parallel without editing the same file.
import { a, defineData } from '@aws-amplify/backend';
import type { ClientSchema } from '@aws-amplify/backend';
import { coreSchema } from './core';
import { m1Schema } from './m1';
import { m2Schema } from './m2';
import { m3Schema } from './m3';
import { m4Schema } from './m4';

const schema = a.schema({
  ...coreSchema,
  ...m1Schema,
  ...m2Schema,
  ...m3Schema,
  ...m4Schema,

  // Fires after any action below. Every open screen listens and refreshes,
  // which is how two people see each other's changes instantly. (Model
  // subscriptions wouldn't fire: the Lambda writes to DynamoDB directly.)
  onChange: a
    .subscription()
    .for([
      // shared
      a.ref('approveShelter'),
      a.ref('seedDemo'),
      a.ref('adoptDemo'),
      // M1
      a.ref('addStock'),
      a.ref('saveShelter'),
      a.ref('setShelterOpen'),
      a.ref('setNeed'),
      a.ref('claimPickup'),
      a.ref('claimTrip'),
      a.ref('advancePickup'),
      a.ref('confirmReceipt'),
      a.ref('reroutePickup'),
      // M2
      a.ref('setBeds'),
      a.ref('reportStreet'),
      a.ref('holdBed'),
      a.ref('updateRescue'),
      // M3
      a.ref('runColdCheck'),
    ])
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.custom({ entry: './onChange.js' })),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    // For the public front page: today's cold alert, its voice, the ledger.
    apiKeyAuthorizationMode: { expiresInDays: 365 },
  },
});
