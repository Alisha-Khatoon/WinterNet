import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  ScanCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { TransactionFailed } from './store';
import type { Condition, Item, Store, TableName, WriteOp } from './store';

type TxItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

/** Turn our structured ops into DynamoDB TransactWriteItems entries. Pure, unit-tested. */
export function compileOps(ops: WriteOp[], tableNames: Record<TableName, string>): TxItem[] {
  return ops.map((op): TxItem => {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    let n = 0;
    const nameOf = (attr: string) => {
      const key = `#a${n++}`;
      names[key] = attr;
      return key;
    };
    const valueOf = (v: unknown) => {
      const key = `:v${n++}`;
      values[key] = v;
      return key;
    };
    const condExpr = (conds: Condition[] | undefined) =>
      (conds ?? [])
        .map((c) => {
          const a = nameOf(c.attr);
          if (!('value' in c)) {
            return c.op === 'exists' ? `attribute_exists(${a})` : `attribute_not_exists(${a})`;
          }
          return `${a} ${c.op} ${valueOf(c.value)}`;
        })
        .join(' AND ');

    if (op.kind === 'put') {
      const cond = op.ifNotExists ? condExpr([{ attr: 'id', op: 'notExists' }]) : '';
      return {
        Put: {
          TableName: tableNames[op.table],
          Item: op.item,
          ...(cond && {
            ConditionExpression: cond,
            ExpressionAttributeNames: names,
          }),
        },
      };
    }

    const setParts = Object.entries(op.set ?? {}).map(([k, v]) => `${nameOf(k)} = ${valueOf(v)}`);
    const addParts = Object.entries(op.add ?? {}).map(([k, v]) => `${nameOf(k)} ${valueOf(v)}`);
    // The item must already exist for any update we do.
    const cond = condExpr([{ attr: 'id', op: 'exists' }, ...(op.conditions ?? [])]);
    const update = [
      setParts.length ? `SET ${setParts.join(', ')}` : '',
      addParts.length ? `ADD ${addParts.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    return {
      Update: {
        TableName: tableNames[op.table],
        Key: { id: op.id },
        UpdateExpression: update,
        ConditionExpression: cond,
        ExpressionAttributeNames: names,
        ...(Object.keys(values).length && { ExpressionAttributeValues: values }),
      },
    };
  });
}

export class DynamoStore implements Store {
  private doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });

  constructor(private readonly tableNames: Record<TableName, string>) {}

  async get(table: TableName, id: string) {
    const r = await this.doc.send(new GetCommand({ TableName: this.tableNames[table], Key: { id } }));
    return r.Item as Item | undefined;
  }

  async scan(table: TableName) {
    // Fine for a volunteer drive (hundreds of rows). See implementation.md for
    // what to change if this ever needs to scale.
    const items: Item[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new ScanCommand({ TableName: this.tableNames[table], ExclusiveStartKey: start }),
      );
      items.push(...((r.Items ?? []) as Item[]));
      start = r.LastEvaluatedKey;
    } while (start);
    return items;
  }

  async transact(ops: WriteOp[]) {
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: compileOps(ops, this.tableNames) }));
    } catch (e) {
      if (e instanceof TransactionCanceledException) {
        const failed = (e.CancellationReasons ?? [])
          .map((r, i) => (r.Code === 'ConditionalCheckFailed' ? i : -1))
          .filter((i) => i >= 0);
        throw new TransactionFailed(failed);
      }
      throw e;
    }
  }
}
