import '@/loadEnv';

import path from 'node:path';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { db } from '@/db/client';

const migrationsFolder = process.env.MIGRATIONS_DIR ?? path.resolve(process.cwd(), 'drizzle');

migrate(db, { migrationsFolder });
console.log(JSON.stringify({ msg: 'migrations_applied', migrationsFolder }));
