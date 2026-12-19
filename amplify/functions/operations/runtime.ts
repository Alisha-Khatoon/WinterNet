// Runtime wiring shared by the operations Lambda and the scheduled jobs:
// real DynamoDB table names from env, and SNS alerts.
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { DynamoStore } from './dynamoStore';
import type { Audience, Notifier } from './common';
import { TABLES } from './store';
import type { TableName } from './store';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
};

export const tableNames = () => Object.fromEntries(TABLES.map((t) => [t, env(`${t.toUpperCase()}_TABLE`)])) as Record<TableName, string>;

const sns = new SNSClient({});

/**
 * SNS alerts. Each subscription has a filter policy on `audience`, so a
 * message reaches one person (their user id) or everyone in a role.
 * `userId` is also set for subscriptions made before roles were added.
 */
export const snsNotifier: Notifier = {
  async notify(userId, subject, message) {
    await publish(subject, message, { audience: userId, userId });
  },
  async broadcast(audience: Audience, subject, message) {
    await publish(subject, message, { audience });
  },
};

async function publish(subject: string, message: string, attrs: Record<string, string>) {
  try {
    await sns.send(
      new PublishCommand({
        TopicArn: env('ALERTS_TOPIC_ARN'),
        Subject: subject.slice(0, 100),
        Message: message,
        MessageAttributes: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, { DataType: 'String', StringValue: v }])),
      }),
    );
  } catch (e) {
    // Alerts are best-effort: never fail an action because an email failed.
    console.error('SNS publish failed', e);
  }
}

let cached: DynamoStore | undefined;
/** One DynamoStore per Lambda container. */
export const liveStore = () => (cached ??= new DynamoStore(tableNames()));
