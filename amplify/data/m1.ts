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
  setNeed: action().arguments({ shelterId: a.id().required(), category: a.string().required(), needed: a.integer().required(), urgentBy: a.datetime() }),
  claimPickup: action().arguments({ pointId: a.id().required(), needId: a.id().required(), quantity: a.integer().required() }),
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

