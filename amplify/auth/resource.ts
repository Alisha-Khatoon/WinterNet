import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

export const auth = defineAuth({
  loginWith: { email: true },
  userAttributes: {
    preferredUsername: { required: false, mutable: true },
    // The role the person picks on the sign-up form. The post-confirmation
    // trigger turns it into a Cognito group (which is what we trust).
    'custom:role': { dataType: 'String', mutable: true, maxLen: 20 },
  },
  groups: ['ADMIN', 'COLLECTOR', 'SHELTER', 'VOLUNTEER'],
  triggers: { postConfirmation },
  access: (allow) => [allow.resource(postConfirmation).to(['addUserToGroup'])],
});
