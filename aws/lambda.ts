import serverless from 'serverless-http';
import { createApiApp } from '../server/app.ts';
import { TransactionalStore, type StateStore } from '../server/storage/store.ts';
import { DynamoStateStore } from './dynamodb-store.ts';

function createStore(): StateStore {
  const backend = (process.env.STORAGE_BACKEND || 'local').toLowerCase();
  const tableName = process.env.DYNAMODB_TABLE?.trim();

  if (backend === 'dynamodb' && tableName) {
    return new DynamoStateStore(tableName, process.env.AWS_REGION);
  }

  return new TransactionalStore('/tmp/workshop-state.json');
}

const app = createApiApp(createStore());

export const handler = serverless(app);
