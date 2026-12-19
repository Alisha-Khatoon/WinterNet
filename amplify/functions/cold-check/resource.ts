import { defineFunction } from '@aws-amplify/backend';

// M3: refreshes every shelter's coming-night low each hour and sends the
// cold-night alert on the 6 pm (IST) run. `schedule` creates the EventBridge rule.
export const coldCheck = defineFunction({
  name: 'cold-check',
  entry: './handler.ts',
  schedule: 'every 1h',
  timeoutSeconds: 60,
  // Same stack as the data API, because it reads and writes its tables.
  resourceGroupName: 'data',
});
