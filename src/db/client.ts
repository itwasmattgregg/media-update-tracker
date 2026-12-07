import { mkdirSync } from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import * as schema from './schema';

const dbPath = process.env.DATABASE_URL ?? './data/app.db';
mkdirSync(path.dirname(dbPath), { recursive: true });

// Note: SQLite is single-writer; keep writes in short transactions.
const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });

