// M1 Supply runs: stock, needs, claims, handover codes, reroutes.
import { a } from '@aws-amplify/backend';
import { operations } from '../functions/operations/resource';

const action = () => a.mutation().returns(a.ref('ChangeResult')).authorization((allow) => [allow.authenticated()]).handler(a.handler.function(operations));

export const m1Schema = {
  // Handover codes. Admin-only over GraphQL; givers and receivers get their
  // own codes through myHandoverCodes. id = the Pickup's id.
  RunCode: a
    .model({ pickupCode: a.string().required(), dropCode: a.string().required(), tries: a.integer().required() })
    .authorization((allow) => [allow.group('ADMIN')]),

  HandoverCode: a.customType({
    pickupId: a.id().required(),
    tripId: a.id(), // runs claimed together share one code
    otherName: a.string(), // the other end: the shelter for a pickup, the point for a drop
    kind: a.string().required(), // PICKUP | DROP
    code: a.string().required(),
    placeName: a.string().required(),
    volunteerName: a.string().required(),
    category: a.string().required(),
    quantity: a.integer().required(),
    status: a.string().required(),
  }),

  RunDetails: a.customType({
    pickupId: a.id().required(),
    pointName: a.string().required(),
    pointAddress: a.string(),
    pointLat: a.float(),
    pointLng: a.float(),
    shelterName: a.string().required(),
    shelterAddress: a.string(),
    shelterLat: a.float(),
    shelterLng: a.float(),
    shelterPhone: a.string(),
  }),

  addStock: action().arguments({ pointId: a.id().required(), category: a.string().required(), quantity: a.integer().required() }),
  // Register a shelter (no shelterId) or edit one.
  saveShelter: action().arguments({
    shelterId: a.id(),
    name: a.string().required(),
    area: a.string(),
    address: a.string().required(),
    phone: a.string(),
    lat: a.float().required(),
    lng: a.float().required(),
  }),
  setShelterOpen: action().arguments({ shelterId: a.id().required(), open: a.boolean().required() }),
  // Either a new total (needed) or an amount to add to it (addQty).
  // No urgentBy keeps the deadline; noDeadline removes it.
  setNeed: action().arguments({
    shelterId: a.id().required(),
    category: a.string().required(),
    needed: a.integer(),
    addQty: a.integer(),
    urgentBy: a.datetime(),
    noDeadline: a.boolean(),
  }),
  claimPickup: action().arguments({ pointId: a.id().required(), needId: a.id().required(), quantity: a.integer().required() }),
  // Several items from one point to one shelter: one trip, one pair of codes. needIds[i] gets quantities[i].
  claimTrip: action().arguments({ pointId: a.id().required(), needIds: a.id().required().array().required(), quantities: a.integer().required().array().required() }),
  // action: PICKED_UP (needs the pickup code) | DELIVERED (needs the drop code)
  //       | DELIVERED_UNCONFIRMED | CANCEL
  advancePickup: action().arguments({
    pickupId: a.id().required(),
    action: a.string().required(),
    code: a.string(),
    acceptedQty: a.integer(),
    rejectedQty: a.integer(),
  }),
  confirmReceipt: action().arguments({ pickupId: a.id().required(), acceptedQty: a.integer(), rejectedQty: a.integer() }),
  reroutePickup: action().arguments({ pickupId: a.id().required(), newNeedId: a.id().required(), quantity: a.integer() }),

  myHandoverCodes: a
    .query()
    .returns(a.ref('HandoverCode').array())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  runDetails: a
    .query()
    .arguments({ pickupId: a.id().required() })
    .returns(a.ref('RunDetails'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),
};

