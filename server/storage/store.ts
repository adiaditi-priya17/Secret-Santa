import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from './types.ts';
import { createSeedDatabase } from '../seed.ts';

export interface StateStore {
  read<T>(fn: (state: Readonly<DatabaseState>) => T): Promise<T>;
  transact<T>(fn: (draft: DatabaseState) => T): Promise<T>;
}

/**
 * Atomic, serialized, transactional local store with an interface matching
 * DynamoDB TransactWriteItems semantics. Never exposed directly to clients.
 */
export class TransactionalStore implements StateStore {
  private readonly filePath: string;
  private state: DatabaseState;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    this.state = this.loadOrSeed();
  }

  private loadOrSeed(): DatabaseState {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && parsed.version === 1 && parsed.users && parsed.groups) {
          return parsed;
        }
      }
    } catch {
      // Fall back to fresh seeded state if file is unreadable/corrupt
    }
    const seeded = createSeedDatabase();
    this.persistSync(seeded);
    return seeded;
  }

  private persistSync(nextState: DatabaseState): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  async read<T>(fn: (state: Readonly<DatabaseState>) => T): Promise<T> {
    const run = this.queue.then(() => fn(this.state));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * Executes a mutation against a deep clone; commits atomically via rename
   * only if the callback completes without throwing.
   */
  async transact<T>(fn: (draft: DatabaseState) => T): Promise<T> {
    const run = this.queue.then(() => {
      const draft = structuredClone(this.state);
      const result = fn(draft);
      this.persistSync(draft);
      this.state = draft;
      return result;
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
