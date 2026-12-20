// M2 Bed Finder and night rescue.
import { a } from '@aws-amplify/backend';
import { operations } from '../functions/operations/resource';

const action = () => a.mutation().returns(a.ref('ChangeResult')).authorization((allow) => [allow.authenticated()]).handler(a.handler.function(operations));

export const m2Schema = {
  // Someone reported sleeping out. Exact location only for rescue roles,
  // no names or photos, expires after 6 hours.
  // status: OPEN | HELD | ARRIVED | RESOLVED | EXPIRED
  StreetReport: a
    .model({
      lat: a.float().required(),
      lng: a.float().required(),
      approxLat: a.float(),
      approxLng: a.float(),
      headCount: a.integer().required(),
      note: a.string(),
      status: a.string().required(),
      medical: a.boolean(),
      triageSigns: a.string().array(),
      reporterId: a.string(),
      shelterId: a.id(),
      bedsHeld: a.integer(),
      rescuerId: a.string(),
      rescuerName: a.string(),
      holdExpiresAt: a.datetime(),
      arrivedAt: a.datetime(),
      expiresAt: a.datetime(),
    })
    .authorization((allow) => [allow.groups(['VOLUNTEER', 'SHELTER', 'ADMIN']).to(['read'])]),

  RescueDetails: a.customType({
    reportId: a.id().required(),
    shelterName: a.string().required(),
    shelterAddress: a.string(),
    shelterPhone: a.string(),
    shelterLat: a.float(),
    shelterLng: a.float(),
  }),

  // Exact address and phone of the shelter, only for the rescuer holding beds there.
  rescueDetails: a
    .query()
    .arguments({ reportId: a.id().required() })
    .returns(a.ref('RescueDetails'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  setBeds: action().arguments({
    shelterId: a.id().required(),
    bedsFree: a.integer().required(),
    bedsTotal: a.integer(),
    warmWater: a.boolean(),
    toiletOk: a.boolean(),
  }),
  reportStreet: action().arguments({ lat: a.float().required(), lng: a.float().required(), headCount: a.integer().required(), note: a.string() }),
  holdBed: action().arguments({ reportId: a.id().required(), shelterId: a.id().required(), count: a.integer() }),
  // action: TRIAGE (with signs) | ARRIVED | RELEASE | RESOLVE
  updateRescue: action().arguments({ reportId: a.id().required(), action: a.string().required(), signs: a.string().array() }),
};

