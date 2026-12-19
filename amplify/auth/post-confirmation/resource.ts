import { defineFunction } from '@aws-amplify/backend';

export const postConfirmation = defineFunction({
  name: 'post-confirmation',
  entry: './handler.ts',
  // Auth triggers live in the auth stack to avoid circular dependencies.
  resourceGroupName: 'auth',
});
