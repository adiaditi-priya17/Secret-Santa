import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './server/app.ts';
import { TransactionalStore } from './server/storage/store.ts';

async function start() {
  const port = Number(process.env.PORT) || 3000;
  const dataPath = path.resolve(process.cwd(), '.data', 'workshop-state.json');
  const store = new TransactionalStore(dataPath);
  const app = createApiApp(store);

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build missing');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Secret Santa, Sorted listening on http://0.0.0.0:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
