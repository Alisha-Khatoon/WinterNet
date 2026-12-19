// Creates the four "Try a role" demo accounts in your Cognito user pool.
// Usage:  node scripts/create-demo-users.mjs            (reads amplify_outputs.json)
//         AWS_PROFILE=blanketrun node scripts/create-demo-users.mjs
// Safe to run again: existing users just get their password and group reset.
import { readFileSync } from 'node:fs';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';

const outputs = JSON.parse(readFileSync(new URL('../amplify_outputs.json', import.meta.url), 'utf8'));
const { user_pool_id: UserPoolId, aws_region: region } = outputs.auth;
const src = readFileSync(new URL('../src/demoAccounts.ts', import.meta.url), 'utf8');
const password = src.match(/DEMO_PASSWORD = '([^']+)'/)[1];
const accounts = [...src.matchAll(/role: '(\w+)', email: '([^']+)'/g)].map((m) => ({ role: m[1], email: m[2] }));

const cognito = new CognitoIdentityProviderClient({ region });
for (const { role, email } of accounts) {
  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId,
        Username: email,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'preferred_username', Value: `Demo ${role.toLowerCase()}` },
          { Name: 'custom:role', Value: role },
        ],
      }),
    );
  } catch (e) {
    if (e.name !== 'UsernameExistsException') throw e;
  }
  await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId, Username: email, Password: password, Permanent: true }));
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId, Username: email, GroupName: role }));
  console.log(`✓ ${role.padEnd(9)} ${email}`);
}
console.log(`\nPassword for all four: ${password}`);
