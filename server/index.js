import { createApp } from './app.js';
import { config } from './config.js';
import { openDb } from './db.js';

const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir });
const server = createApp(db, config).listen(config.port, (err) => {
  if (err) throw err;
  console.log(`Billing server on http://localhost:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
