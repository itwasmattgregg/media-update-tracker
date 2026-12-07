import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function log(payload: Record<string, unknown>) {
  console.log(JSON.stringify(payload));
}

function parseSchedule() {
  const dayRaw = (process.env.INGEST_DAY ?? 'sun').trim().toLowerCase().slice(0, 3);
  const day = DAYS.indexOf(dayRaw);
  const time = (process.env.INGEST_TIME ?? '06:00').trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (day === -1 || !m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    throw new Error(
      `Invalid schedule INGEST_DAY=${process.env.INGEST_DAY} INGEST_TIME=${process.env.INGEST_TIME} (expected e.g. "sun" and "06:00")`,
    );
  }
  return { day, hour: Number(m[1]), minute: Number(m[2]) };
}

/** Next occurrence in the container's local time zone (set TZ to change it). */
function nextRun(from: Date, s: { day: number; hour: number; minute: number }) {
  const next = new Date(from);
  next.setHours(s.hour, s.minute, 0, 0);
  next.setDate(next.getDate() + ((s.day - next.getDay() + 7) % 7));
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 7);
  return next;
}

function runIngest() {
  return new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'weekly.js')], { stdio: 'inherit' });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

// Waking every minute keeps the heartbeat fresh for the container healthcheck
// and tolerates clock jumps (e.g. host suspend) better than one long timeout.
const TICK_MS = 60_000;
const HEARTBEAT_FILE = process.env.SCHEDULER_HEARTBEAT_FILE ?? '/tmp/scheduler-heartbeat';

function heartbeat() {
  try {
    writeFileSync(HEARTBEAT_FILE, new Date().toISOString());
  } catch {
    // Best-effort; only the healthcheck reads it.
  }
}

async function main() {
  const schedule = parseSchedule();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  heartbeat();
  const timer = setInterval(heartbeat, TICK_MS);
  timer.unref();

  if (process.env.INGEST_ON_START === 'true') {
    log({ msg: 'scheduler_run_on_start' });
    await runIngest();
  }

  for (;;) {
    const at = nextRun(new Date(), schedule);
    log({ msg: 'scheduler_next_run', at: at.toString(), timeZone: tz });
    while (Date.now() < at.getTime()) {
      await new Promise((r) => setTimeout(r, Math.min(at.getTime() - Date.now(), TICK_MS)));
    }
    const code = await runIngest();
    log({ msg: 'scheduler_run_finished', exitCode: code });
  }
}

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => process.exit(0));

main().catch((err) => {
  console.error(JSON.stringify({ msg: 'scheduler_fatal', error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
