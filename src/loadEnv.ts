import { existsSync } from 'node:fs';
import path from 'node:path';

import { config } from 'dotenv';

/** Load `.env` from the app root (next to package.json), not the shell cwd. */
export function loadProjectEnv() {
  const projectRoot = path.resolve(__dirname, '..');
  const envPath = path.join(projectRoot, '.env');
  const result = config({ path: envPath });

  return {
    projectRoot,
    envPath,
    envFileExists: existsSync(envPath),
    loaded: !result.error,
    error: result.error?.message,
  };
}

export const envInfo = loadProjectEnv();
