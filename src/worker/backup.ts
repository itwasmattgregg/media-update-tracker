import '@/loadEnv';

import path from 'node:path';

import Database from 'better-sqlite3';

const dbPath = process.env.DATABASE_URL ?? './data/app.db';
const dest = process.argv[2] ?? path.join(path.dirname(dbPath), 'backup.db');

// The online backup API includes pages still in the WAL file, unlike copying app.db.
const db = new Database(dbPath, { readonly: true, fileMustExist: true });
db.backup(dest)
  .then(() => {
    console.log(JSON.stringify({ msg: 'backup_written', dest }));
  })
  .finally(() => db.close());
