import path from 'node:path';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { db } from './client';

const dbPath = process.env.DATABASE_URL ?? './data/app.db';
const migrationsFolder = path.join(__dirname, '../../drizzle');

migrate(db, { migrationsFolder });

console.log(
  JSON.stringify({
    msg: 'db_migrate_ok',
    databaseUrl: dbPath,
    migrationsFolder,
  }),
);
