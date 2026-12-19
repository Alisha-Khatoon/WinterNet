import type { EventBridgeHandler } from 'aws-lambda';
import { sweep } from '../operations/m2';
import { liveStore } from '../operations/runtime';

export const handler: EventBridgeHandler<'Scheduled Event', unknown, unknown> = async (event) => {
  const out = await sweep(liveStore(), new Date(event.time));
  if (out.released || out.expired) console.log('sweep', out);
  return out;
};
