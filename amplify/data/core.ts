// Shared models used by every module, plus admin operations.
// Rule: anything that must stay consistent under concurrency is READ-ONLY
// over GraphQL and only changed by the `operations` Lambda (transactions).
import { a } from '@aws-amplify/backend';
import { operations } from '../functions/operations/resource';

// The owner field can be read but never reassigned by the owner.
const lockedOwner = () =>
  a.string().authorization((allow) => [allow.owner().to(['read', 'delete']), allow.authenticated().to(['read']), allow.group('ADMIN')]);
// Written only by the Lambda (or an admin); everyone signed in can read.
const lambdaOnly = {
  int: () => a.integer().authorization((allow) => [allow.authenticated().to(['read']), allow.group('ADMIN')]),
  float: () => a.float().authorization((allow) => [allow.authenticated().to(['read']), allow.group('ADMIN')]),
  bool: () => a.boolean().authorization((allow) => [allow.authenticated().to(['read']), allow.group('ADMIN')]),
  time: () => a.datetime().authorization((allow) => [allow.authenticated().to(['read']), allow.group('ADMIN')]),
};

export const coreSchema = {
  CollectionPoint: a
    .model({
      name: a.string().required(),
      area: a.string(),
      address: a.string(),
      lat: a.float().required(),
      lng: a.float().required(),
      phone: a.string(),
      closed: a.boolean(), // closed points stay for history but take no new runs
      rejectedCount: lambdaOnly.int(), // M1: items shelters rejected for quality
      owner: lockedOwner(),
    })
    .authorization((allow) => [allow.owner(), allow.authenticated().to(['read']), allow.group('ADMIN')]),

  // Public view of a shelter: name, area and coordinates rounded to ~1 km.
  Shelter: a
    .model({
      name: a.string().required(),
      area: a.string(),
      lat: a.float().required(),
      lng: a.float().required(),
      approved: lambdaOnly.bool(), // only admins verify shelters
      rejected: lambdaOnly.bool(), // a coordinator found it isn't a real shelter
      // M1
      lastDeliveredAt: lambdaOnly.time(),
      // M2: beds (changed through setBeds / holdBed so holds never clash)
      bedsTotal: lambdaOnly.int(),
      bedsFree: lambdaOnly.int(),
      bedsVersion: lambdaOnly.int(),
      warmWater: lambdaOnly.bool(),
      toiletOk: lambdaOnly.bool(),
      // M3: the coming night's low (°C), refreshed hourly
      minTempTonight: lambdaOnly.float(),
      minTempNextNight: lambdaOnly.float(),
      tempSimulated: lambdaOnly.bool(),
      tempUpdatedAt: lambdaOnly.time(),
      closed: lambdaOnly.bool(), // closed by its coordinator; never approved at the same time
      owner: a.string(),
    })
    // Registered, edited and closed through the Lambda (saveShelter, setShelterOpen),
    // so a shelter can't move to an address nobody has verified.
    .authorization((allow) => [allow.authenticated().to(['read']), allow.group('ADMIN')]),

  // Exact address. Only the shelter's coordinator and admins read it over
  // GraphQL; a volunteer gets it from the Lambda after a successful claim.
  // id = the Shelter's id.
  ShelterPrivate: a
    .model({
      address: a.string().required(),
      lat: a.float().required(),
      lng: a.float().required(),
      phone: a.string(),
    })
    .authorization((allow) => [allow.owner().to(['read']), allow.group('ADMIN')]),

  // One row per (collection point, category). id = `${pointId}#${category}`.
  Stock: a
    .model({ pointId: a.id().required(), category: a.string().required(), quantity: a.integer().required() })
    .authorization((allow) => [allow.authenticated().to(['read'])]),

  // One row per (shelter, category). id = `${shelterId}#${category}`.
  // openQty = needed - pledged - received (stored so DynamoDB can check it).
  Need: a
    .model({
      shelterId: a.id().required(),
      category: a.string().required(),
      needed: a.integer().required(),
      pledged: a.integer().required(),
      received: a.integer().required(),
      openQty: a.integer().required(),
      version: a.integer().required(),
      urgentBy: a.datetime(),
    })
    .authorization((allow) => [allow.authenticated().to(['read'])]),

  // A volunteer's run: take `quantity` of `category` from a point to a shelter.
  // status: CLAIMED | PICKED_UP | DELIVERED_UNCONFIRMED | DELIVERED | CANCELLED | LOCKED | ARCHIVED
  Pickup: a
    .model({
      volunteerId: a.string().required(),
      volunteerName: a.string(),
      pointId: a.id().required(),
      shelterId: a.id().required(),
      needId: a.id().required(),
      category: a.string().required(),
      quantity: a.integer().required(),
      deliveredQty: a.integer(),
      rejectedQty: a.integer(),
      status: a.string().required(),
      alert: a.string(),
      alertNeedId: a.id(),
      splitFrom: a.id(),
      tripId: a.id(), // items claimed together: one trip, one pickup code, one drop code
      pickedUpAt: a.datetime(),
      deliveredAt: a.datetime(),
    })
    .authorization((allow) => [allow.authenticated().to(['read'])]),

  // What every action returns, and what the live-update subscription pushes.
  ChangeResult: a.customType({
    ok: a.boolean().required(),
    message: a.string().required(),
    // The same action told about the person who did it, for the coordinators'
    // activity list ("A volunteer claimed 20 blankets…"). Never names anyone.
    activity: a.string(),
    kind: a.string().required(),
    refId: a.string(),
    revealedAddress: a.string(),
    at: a.string().required(),
  }),

  approveShelter: a
    .mutation()
    .arguments({ shelterId: a.id().required(), approved: a.boolean().required(), rejected: a.boolean() })
    .returns(a.ref('ChangeResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  seedDemo: a
    .mutation()
    .returns(a.ref('ChangeResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  // "Try a role": lets the demo collector / shelter account manage the demo items.
  adoptDemo: a
    .mutation()
    .arguments({ kind: a.string().required() })
    .returns(a.ref('ChangeResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),
};
