import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { createSeedDatabase } from '../server/seed.ts';
import type { StateStore } from '../server/storage/store.ts';
import type { DatabaseState } from '../server/storage/types.ts';

const PK_VALUE = 'WORKSHOP#STATE';
const SK_VALUE = 'V1';
const MAX_RETRIES = 5;

interface DynamoStateRow {
  PK: string;
  SK: string;
  revision: number;
  updatedAt: string;
  state: DatabaseState;
}

/**
 * Durable Amazon DynamoDB StateStore using optimistic concurrency control
 * (`revision` conditional PutItem) so concurrent Lambda invocations never
 * overwrite each other's writes.
 */
export class DynamoStateStore implements StateStore {
  private readonly doc: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(tableName: string, region?: string) {
    this.tableName = tableName;
    this.doc = DynamoDBDocumentClient.from(
      new DynamoDBClient(region ? { region } : {}),
      {
        marshallOptions: { removeUndefinedValues: true },
      },
    );
  }

  private async loadOrSeed(): Promise<{ state: DatabaseState; revision: number }> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: PK_VALUE, SK: SK_VALUE },
        ConsistentRead: true,
      }),
    );

    const existing = res.Item as DynamoStateRow | undefined;
    if (existing?.state && existing.state.version === 1) {
      return { state: existing.state, revision: Number(existing.revision) || 1 };
    }

    const seeded = createSeedDatabase();
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: PK_VALUE,
            SK: SK_VALUE,
            revision: 1,
            updatedAt: new Date().toISOString(),
            state: seeded,
          } satisfies DynamoStateRow,
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
      return { state: seeded, revision: 1 };
    } catch (err) {
      // Another cold-start Lambda seeded first; reload cleanly.
      if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
        const retry = await this.doc.send(
          new GetCommand({
            TableName: this.tableName,
            Key: { PK: PK_VALUE, SK: SK_VALUE },
            ConsistentRead: true,
          }),
        );
        const item = retry.Item as DynamoStateRow | undefined;
        if (item?.state) {
          return { state: item.state, revision: Number(item.revision) || 1 };
        }
      }
      throw err;
    }
  }

  async read<T>(fn: (state: Readonly<DatabaseState>) => T): Promise<T> {
    const { state } = await this.loadOrSeed();
    return fn(state);
  }

  async transact<T>(fn: (draft: DatabaseState) => T): Promise<T> {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      const { state, revision } = await this.loadOrSeed();
      const draft = structuredClone(state);
      const result = fn(draft);

      try {
        await this.doc.send(
          new PutCommand({
            TableName: this.tableName,
            Item: {
              PK: PK_VALUE,
              SK: SK_VALUE,
              revision: revision + 1,
              updatedAt: new Date().toISOString(),
              state: draft,
            } satisfies DynamoStateRow,
            ConditionExpression: 'revision = :expected',
            ExpressionAttributeValues: { ':expected': revision },
          }),
        );
        return result;
      } catch (err) {
        if (
          (err as { name?: string })?.name === 'ConditionalCheckFailedException' &&
          attempt < MAX_RETRIES
        ) {
          continue;
        }
        throw err;
      }
    }
    throw new Error('Could not commit DynamoDB transaction after maximum retries.');
  }
}
