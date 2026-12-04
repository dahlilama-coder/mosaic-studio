// Starts Mosaic Wholesale. Settings come from environment variables (see README.md).
import http from 'node:http';
import { openDb } from './db.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const db = openDb(process.env.DATABASE_FILE || './data/wholesale.db');

// The order inbox reads messages with Claude when credentials are present; otherwise it uses its simple reader.
let anthropic = null;
if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE || process.env.AI_ENABLED === '1') {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  try { anthropic = { client: new Anthropic(), Anthropic }; }
  catch (e) { console.error('AI order reading is off: ' + e.message); }
}

const handle = createApp({ db, anthropic });
const server = http.createServer(handle);
server.listen(port, () => console.log(`Mosaic Wholesale is running on http://localhost:${port}` + (anthropic ? ' (AI order reading on)' : ' (AI order reading off: set ANTHROPIC_API_KEY to turn it on)')));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));
