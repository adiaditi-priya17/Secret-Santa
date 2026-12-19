import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DrawPair } from '../server/engine/draw.ts';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.DYNAMODB_TABLE || 'SecretSantaTable';

/**
 * Single-table key layout:
 * - User:       PK=USER#<userId>       SK=PROFILE        GSI1PK=PHONE#<phone>  GSI1SK=USER#<userId>
 * - Wishlist:   PK=USER#<userId>       SK=WISH#<wishId>
 * - Block:      PK=USER#<userId>       SK=BLOCK#<phone>
 * - Group:      PK=GROUP#<groupId>     SK=META           GSI1PK=INVITE#<code>  GSI1SK=GROUP#<groupId>
 * - Member:     PK=GROUP#<groupId>     SK=MEMBER#<userId> GSI1PK=USER#<userId> GSI1SK=GROUP#<groupId>
 * - Vote:       PK=GROUP#<groupId>     SK=VOTE#<userId>
 * - Assignment: PK=GROUP#<groupId>     SK=ASSIGN#<santaId>
 * - Order:      PK=GROUP#<groupId>     SK=ORDER#<orderId>
 * - Guess:      PK=GROUP#<groupId>     SK=GUESS#<receiverId>
 * - History:    PK=HISTORY#<santaId>   SK=RECIPIENT#<recipientId>
 */

/**
 * Atomically writes the entire draw, transitions the group to "drawn",
 * and locks every Santa -> recipient pair in cross-year history so the
 * same pair can never be committed twice (even under concurrent requests).
 */
export async function commitDrawTransaction(params: {
  groupId: string;
  year: number;
  budget: number;
  pairs: DrawPair[];
}) {
  const { groupId, year, budget, pairs } = params;
  const transactItems = [
    {
      Update: {
        TableName: TABLE,
        Key: { PK: `GROUP#${groupId}`, SK: 'META' },
        UpdateExpression: 'SET #status = :drawn, budget = :budget',
        ConditionExpression: '#status IN (:gathering, :voting)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':drawn': 'drawn',
          ':budget': budget,
          ':gathering': 'gathering',
          ':voting': 'voting',
        },
      },
    },
    ...pairs.map((p) => ({
      Put: {
        TableName: TABLE,
        Item: {
          PK: `GROUP#${groupId}`,
          SK: `ASSIGN#${p.santaId}`,
          santaId: p.santaId,
          recipientId: p.recipientId,
          revealedAt: null,
          genderRevealed: false,
          repairedQuietly: false,
          hasSentGift: false,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    })),
    ...pairs.map((p) => ({
      Put: {
        TableName: TABLE,
        Item: {
          PK: `HISTORY#${p.santaId}`,
          SK: `RECIPIENT#${p.recipientId}`,
          groupId,
          year,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    })),
  ];

  // DynamoDB TransactWriteItems supports up to 100 items per transaction (<= ~49 members).
  await doc.send(new TransactWriteCommand({ TransactItems: transactItems }));
}

/**
 * Atomically applies a minimal dropout repair while verifying no changed
 * assignment has already been marked as sent (`hasSentGift = false`).
 */
export async function commitRepairTransaction(params: {
  groupId: string;
  year: number;
  droppedUserId: string;
  changedPairs: Array<{ santaId: string; oldRecipientId: string; newRecipientId: string }>;
}) {
  const { groupId, year, droppedUserId, changedPairs } = params;
  const items = [
    {
      Delete: {
        TableName: TABLE,
        Key: { PK: `GROUP#${groupId}`, SK: `MEMBER#${droppedUserId}` },
      },
    },
    {
      Delete: {
        TableName: TABLE,
        Key: { PK: `GROUP#${groupId}`, SK: `ASSIGN#${droppedUserId}` },
        ConditionExpression: 'hasSentGift = :false',
        ExpressionAttributeValues: { ':false': false },
      },
    },
    ...changedPairs.flatMap((c) => [
      {
        Update: {
          TableName: TABLE,
          Key: { PK: `GROUP#${groupId}`, SK: `ASSIGN#${c.santaId}` },
          UpdateExpression:
            'SET recipientId = :next, revealedAt = :null, genderRevealed = :false, repairedQuietly = :true',
          ConditionExpression: 'hasSentGift = :false AND recipientId = :prev',
          ExpressionAttributeValues: {
            ':next': c.newRecipientId,
            ':prev': c.oldRecipientId,
            ':null': null,
            ':false': false,
            ':true': true,
          },
        },
      },
      {
        Delete: {
          TableName: TABLE,
          Key: { PK: `HISTORY#${c.santaId}`, SK: `RECIPIENT#${c.oldRecipientId}` },
          ConditionExpression: 'groupId = :groupId',
          ExpressionAttributeValues: { ':groupId': groupId },
        },
      },
      {
        Put: {
          TableName: TABLE,
          Item: {
            PK: `HISTORY#${c.santaId}`,
            SK: `RECIPIENT#${c.newRecipientId}`,
            groupId,
            year,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ]),
  ];

  await doc.send(new TransactWriteCommand({ TransactItems: items }));
}
