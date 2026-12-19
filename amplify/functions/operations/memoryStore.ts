// In-memory Store used only by tests. It applies a transaction atomically:
// check every condition first, and only if all pass apply every write.
// This mirrors DynamoDB TransactWriteItems semantics for the ops we use.
import { TransactionFailed } from './store';
import type { Condition, Item, Store, TableName, WriteOp } from './store';

export class MemoryStore implements Store {
  tables = new Map<TableName, Map<string, Item>>();

  private table(t: TableName) {
    if (!this.tables.has(t)) this.tables.set(t, new Map());
    return this.tables.get(t)!;
  }

  seed(t: TableName, items: Item[]) {
    for (const it of items) this.table(t).set(it.id, structuredClone(it));
  }

  async get(t: TableName, id: string) {
    await tick();
    const it = this.table(t).get(id);
    return it && structuredClone(it);
  }

  async scan(t: TableName) {
    await tick();
    return [...this.table(t).values()].map((i) => structuredClone(i));
  }

  async transact(ops: WriteOp[]) {
    await tick(); // let other "requests" interleave before we commit
    const failed: number[] = [];
    ops.forEach((op, i) => {
      const existing = this.table(op.table).get(op.kind === 'put' ? op.item.id : op.id);
      if (op.kind === 'put') {
        if (op.ifNotExists && existing) failed.push(i);
        return;
      }
      if (!existing || !(op.conditions ?? []).every((c) => holds(existing, c))) failed.push(i);
    });
    if (failed.length) throw new TransactionFailed(failed);

    for (const op of ops) {
      if (op.kind === 'put') {
        this.table(op.table).set(op.item.id, structuredClone(op.item));
        continue;
      }
      const it = this.table(op.table).get(op.id)!;
      Object.assign(it, structuredClone(op.set ?? {}));
      for (const [k, v] of Object.entries(op.add ?? {})) it[k] = ((it[k] as number) ?? 0) + v;
    }
  }
}

function holds(item: Item, c: Condition) {
  const v = item[c.attr];
  switch (c.op) {
    case 'exists':
      return v !== undefined;
    case 'notExists':
      return v === undefined;
    case '=':
      return v === c.value;
    case '>=':
      return typeof v === 'number' && v >= (c.value as number);
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
