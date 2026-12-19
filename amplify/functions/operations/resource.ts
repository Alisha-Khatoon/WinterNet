import { defineFunction } from '@aws-amplify/backend';

export const operations = defineFunction({
  name: 'operations',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 512,
  // Put this Lambda in the same CloudFormation stack as the data API. It is
  // both a resolver for the API and a reader/writer of the API's tables;
  // keeping them together avoids a circular stack dependency.
  resourceGroupName: 'data',
});
