import { mkdirSync } from 'node:fs';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import * as schema from './schema';

const dbPath = process.env.DATABASE_URL ?? './data/app.db';

// Create the parent directory without path.resolve()/path.join(process.cwd()),
// which can pull the whole project into Next.js file tracing (NFT).
const slash = Math.max(dbPath.lastIndexOf('/'), dbPath.lastIndexOf('\\'));
if (slash > 0) {
  mkdirSync(dbPath.slice(0, slash), { recursive: true });
}

// Note: SQLite is single-writer; keep writes in short transactions.
const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });

