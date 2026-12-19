import { defineFunction } from '@aws-amplify/backend';

// M2: every 5 minutes, releases bed holds nobody used and expires old
// street reports. `schedule` creates the EventBridge rule.
export const sweeper = defineFunction({
  name: 'sweeper',
  entry: './handler.ts',
  schedule: 'every 5m',
  timeoutSeconds: 30,
  resourceGroupName: 'data',
});
