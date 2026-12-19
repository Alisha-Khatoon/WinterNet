import type { EventBridgeHandler } from 'aws-lambda';
import { scheduledColdCheck } from '../operations/m3';
import { liveStore, snsNotifier } from '../operations/runtime';

export const handler: EventBridgeHandler<'Scheduled Event', unknown, unknown> = async (event) => {
  const out = await scheduledColdCheck(liveStore(), snsNotifier, new Date(event.time));
  console.log('cold check', out);
  return out;
};
