import { envInfo } from '@/loadEnv';
import { runWeeklyIngest } from '@/ingest/runWeeklyIngest';

async function main() {
  await runWeeklyIngest({
    envFile: envInfo.envPath,
    envFileExists: envInfo.envFileExists,
  });
}

main().catch((err) => {
  console.error(
    JSON.stringify(
      { msg: 'weekly_ingest_fatal', error: err instanceof Error ? err.message : String(err) },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
