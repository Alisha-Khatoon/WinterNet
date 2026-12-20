// M3 Cold-night command.
import { a } from '@aws-amplify/backend';
import { operations } from '../functions/operations/resource';

export const m3Schema = {
  // One alert per day (id = date in India). Public, so the front page can show it.
  ColdAlert: a
    .model({
      day: a.string().required(),
      textEn: a.string().required(),
      textHi: a.string().required(),
      minTemp: a.float(),
      area: a.string(),
      itemsNeeded: a.integer(),
      bedsFree: a.integer(),
      simulated: a.boolean(),
    })
    .authorization((allow) => [allow.publicApiKey().to(['read']), allow.authenticated().to(['read'])]),

  AlertAudio: a.customType({ mp3Base64: a.string().required() }),

  // Coordinator: mode REFRESH (forecast only), SIMULATE (demo cold night,
  // sends nothing) or SEND (email tonight's alert now).
  runColdCheck: a
    .mutation()
    .arguments({ simulateTemp: a.float(), mode: a.string() })
    .returns(a.ref('ChangeResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(operations)),

  // The voice on the cold card (Amazon Polly): lang "hi" or "en", about the
  // listener's place and its temperature, an alert, or both. Public, like the alert.
  alertAudio: a
    .query()
    .arguments({ lang: a.string(), alertId: a.id(), place: a.string(), temp: a.float() })
    .returns(a.ref('AlertAudio'))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.function(operations)),
};

