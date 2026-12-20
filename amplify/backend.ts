import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { auth } from './auth/resource';
import { postConfirmation } from './auth/post-confirmation/resource';
import { data } from './data/resource';
import { operations } from './functions/operations/resource';
import { coldCheck } from './functions/cold-check/resource';
import { sweeper } from './functions/sweeper/resource';
import { TABLES } from './functions/operations/store';

const backend = defineBackend({ auth, data, operations, postConfirmation, coldCheck, sweeper });

// The three Lambdas that read and write the model tables directly. They need
// DynamoDB transactions, which GraphQL can't do across tables.
const workers = [backend.operations, backend.coldCheck, backend.sweeper];

const tables = backend.data.resources.tables;
for (const model of TABLES) {
  const table = tables[model];
  for (const fn of workers) {
    table.grantReadWriteData(fn.resources.lambda);
    fn.addEnvironment(`${model.toUpperCase()}_TABLE`, table.tableName);
  }
}

// --- SNS topic for alerts (M1 run changes, M2 rescue calls, M3 cold nights)
// Lives in its own stack so the auth stack (subscribes people) and the data
// stack (publishes alerts) can both depend on it without a cycle.
const alertsStack = backend.createStack('alerts');
const topic = new Topic(alertsStack, 'VolunteerAlerts', { displayName: 'Blanket Run' });
for (const fn of workers) {
  topic.grantPublish(fn.resources.lambda);
  fn.addEnvironment('ALERTS_TOPIC_ARN', topic.topicArn);
}
backend.postConfirmation.resources.lambda.addToRolePolicy(new PolicyStatement({ actions: ['sns:Subscribe'], resources: [topic.topicArn] }));
backend.postConfirmation.addEnvironment('ALERTS_TOPIC_ARN', topic.topicArn);

// --- M3: Hindi voice alerts with Amazon Polly
backend.operations.resources.lambda.addToRolePolicy(new PolicyStatement({ actions: ['polly:SynthesizeSpeech'], resources: ['*'] }));

// --- M4: Amazon Bedrock (Nova Lite through a cross-region inference profile).
// A profile routes to the model in several regions, so allow both.
backend.operations.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['bedrock:InvokeModel'],
    resources: ['arn:aws:bedrock:*:*:inference-profile/*amazon.nova-*', 'arn:aws:bedrock:*::foundation-model/amazon.nova-*'],
  }),
);
backend.operations.addEnvironment('USER_POOL_ID', backend.auth.resources.userPool.userPoolId);
backend.operations.resources.lambda.addToRolePolicy(
  new PolicyStatement({ actions: ['cognito-idp:AdminGetUser'], resources: [backend.auth.resources.userPool.userPoolArn] }),
);