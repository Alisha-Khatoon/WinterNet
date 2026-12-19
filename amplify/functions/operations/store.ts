// A tiny, structured description of the DynamoDB writes we do.
//
// Why not write DynamoDB expressions inline? Because every write that has to
// be race-safe is described here as data. That lets us
//   1. compile it to a real DynamoDB TransactWriteItems call (dynamoStore.ts), and
//   2. run the exact same business logic against an in-memory store in tests
//      (memoryStore.ts), including two volunteers claiming at the same time.

export type TableName =
  | 'CollectionPoint'
  | 'Shelter'
  | 'ShelterPrivate'
  | 'Stock'
  | 'Need'
  | 'Pickup'
  | 'RunCode' // M1: handover codes (never readable over GraphQL)
  | 'StreetReport' // M2: people reported sleeping out
  | 'ColdAlert'; // M3: the evening cold-night alerts

/** Every table, in one place, so the Lambda env and the tests stay in sync. */
export const TABLES: TableName[] = [
  'CollectionPoint',
  'Shelter',
  'ShelterPrivate',
  'Stock',
  'Need',
  'Pickup',
  'RunCode',
  'StreetReport',
  'ColdAlert',
];

export type Item = Record<string, unknown> & { id: string };

export type Condition =
  | { attr: string; op: '>=' | '='; value: number | string | boolean }
  | { attr: string; op: 'exists' | 'notExists' };

export type WriteOp =
  | {
      kind: 'put';
      table: TableName;
      item: Item;
      /** Fail if an item with this id already exists. */
      ifNotExists?: boolean;
    }
  | {
      kind: 'update';
      table: TableName;
      id: string;
      /** Atomic numeric increments (use negative numbers to decrement). */
      add?: Record<string, number>;
      /** Plain attribute assignments. */
      set?: Record<string, unknown>;
      /** All must hold, otherwise the whole transaction is cancelled. */
      conditions?: Condition[];
    };

export class TransactionFailed extends Error {
  /** Index of each op whose condition failed (as reported by DynamoDB). */
  constructor(public readonly failedOps: number[]) {
    super(`Transaction cancelled: condition failed on op(s) ${failedOps.join(', ')}`);
    this.name = 'TransactionFailed';
  }
}

export interface Store {
  get(table: TableName, id: string): Promise<Item | undefined>;
  scan(table: TableName): Promise<Item[]>;
  /** All-or-nothing. Throws TransactionFailed if any condition fails. */
  transact(ops: WriteOp[]): Promise<void>;
}
