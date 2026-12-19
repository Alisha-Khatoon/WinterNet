// Runs once, right after someone confirms their email.
// 1. Puts them in the Cognito group for the role they chose (never ADMIN —
//    admins are promoted by hand in the Cognito console).
// 2. Subscribes their email to the alerts topic with a filter, so they get
//    only messages meant for them or for their role (cold-night alerts,
//    rescue calls, run changes).
import type { PostConfirmationTriggerHandler } from 'aws-lambda';
import {
  AdminAddUserToGroupCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { SNSClient, SubscribeCommand } from '@aws-sdk/client-sns';
import { SELF_SERVICE_ROLES } from '../../../shared/domain';
import type { Role } from '../../../shared/domain';

const cognito = new CognitoIdentityProviderClient({});
const sns = new SNSClient({});

export const handler: PostConfirmationTriggerHandler = async (event) => {
  const asked = event.request.userAttributes['custom:role'] as Role | undefined;
  const role: Role = asked && SELF_SERVICE_ROLES.includes(asked) ? asked : 'VOLUNTEER';

  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: event.userPoolId,
      Username: event.userName,
      GroupName: role,
    }),
  );

  const email = event.request.userAttributes.email;
  const topicArn = process.env.ALERTS_TOPIC_ARN;
  if (email && topicArn) {
    try {
      await sns.send(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: 'email',
          Endpoint: email,
          Attributes: {
            FilterPolicy: JSON.stringify({ audience: [event.request.userAttributes.sub, `ROLE_${role}`, 'ALL'] }),
          },
        }),
      );
    } catch (e) {
      // Never block sign-up because of the optional email alerts.
      console.error('SNS subscribe failed', e);
    }
  }
  return event;
};
