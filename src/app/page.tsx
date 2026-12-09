import Link from 'next/link';

import {
  addSource,
  addTrackedItem,
  removeTrackedItem,
  runIngestNow,
  saveLocation,
} from '@/app/actions';
import {
  ensureDefaultSourcesForUser,
  getLocation,
  countUnseenEvents,
  getOrCreateDemoUserId,
  getLatestJobRun,
  listItemSources,
  listTrackedItems,
} from '@/db/queries';

const itemTypes = [
  { id: 'band', label: 'Band' },
  { id: 'tv', label: 'TV Show' },
  { id: 'movie', label: 'Movie' },
  { id: 'book', label: 'Book' },
] as const;

function sourceLabel(source: { kind: string; provider: string | null }) {
  if (source.kind === 'api' && source.provider) return source.provider;
  return source.kind;
}

export default async function Home() {
  const userId = await getOrCreateDemoUserId();
  await ensureDefaultSourcesForUser(userId);
  const location = await getLocation(userId);
  const items = await listTrackedItems(userId);
  const latestRun = await getLatestJobRun('weekly_ingest');
  const perItem = await Promise.all(
    items.map(async (item) => ({
      itemId: item.id,
      sources: await listItemSources(userId, item.id),
      unseenCount: await countUnseenEvents(userId, item.id),
    })),
  );
  const sourcesByItemId = new Map(perItem.map((x) => [x.itemId, x.sources] as const));
  const unseenByItemId = new Map(perItem.map((x) => [x.itemId, x.unseenCount] as const));
  const tmdbConfigured = Boolean(process.env.TMDB_API_KEY?.trim());

  return (
    <div className="min-h-dvh bg-zinc-50 font-sans text-zinc-900 dark:bg-black dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-6 py-10">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Weekly Media Update Tracker
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Track bands, shows, movies, and books. The app stores a timeline of
            “events” and avoids duplicates by canonical hashing.
          </p>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Location (for concert matching)
          </h2>
          <form action={saveLocation} className="mt-4 grid gap-3 sm:grid-cols-3">
            <input
              name="city"
              placeholder="City"
              defaultValue={location?.city ?? ''}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <input
              name="region"
              placeholder="Region (optional)"
              defaultValue={location?.region ?? ''}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <input
              name="country"
              placeholder="Country"
              defaultValue={location?.country ?? ''}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <div className="sm:col-span-3">
              <button className="h-10 rounded-xl bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-black">
                Save location
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Last weekly run
            </h2>
            <form action={runIngestNow}>
              <button className="h-9 rounded-xl bg-zinc-900 px-3 text-sm font-medium text-white dark:bg-zinc-100 dark:text-black">
                Run ingest now
              </button>
            </form>
          </div>
          <div className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">
            {latestRun ? (
              <div className="space-y-1">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Status:</span>{' '}
                  <span className="font-medium">{latestRun.status}</span>
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Started:</span>{' '}
                  {latestRun.startedAt.toISOString()}
                </div>
                {latestRun.finishedAt ? (
                  <div>
                    <span className="text-zinc-500 dark:text-zinc-400">Finished:</span>{' '}
                    {latestRun.finishedAt.toISOString()}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="text-zinc-600 dark:text-zinc-400">
                No runs recorded yet. Use <span className="font-medium">Run ingest now</span> or{' '}
                <span className="font-mono">npm run ingest:weekly</span>.
              </div>
            )}
            {!tmdbConfigured ? (
              <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
                TMDB_API_KEY is not set — TV/movie ingest will be skipped until you add a v3 API key.
              </p>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Tracked items
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {items.length} total
            </span>
          </div>

          <form action={addTrackedItem} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <select
              name="type"
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
              defaultValue="band"
            >
              {itemTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              name="displayName"
              placeholder='e.g. "Blink-182"'
              className="h-10 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <button className="h-10 rounded-xl bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-black">
              Add
            </button>
          </form>

          <div className="mt-5 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 dark:divide-zinc-900 dark:border-zinc-800">
            {items.length === 0 ? (
              <div className="p-4 text-sm text-zinc-600 dark:text-zinc-400">
                Nothing tracked yet.
              </div>
            ) : (
              items.map((item) => {
                const sources = sourcesByItemId.get(item.id) ?? [];
                const labels = sources.map(sourceLabel).join(', ') || 'none';
                return (
                  <div key={item.id} className="flex flex-col gap-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          href={`/items/${item.id}`}
                          className="block truncate text-sm font-medium underline-offset-2 hover:underline"
                        >
                          {item.displayName}
                        </Link>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {item.type} · {sources.length} source
                          {sources.length === 1 ? '' : 's'} ({labels}) ·{' '}
                          {unseenByItemId.get(item.id) ?? 0} new
                        </div>
                      </div>
                      <form action={removeTrackedItem}>
                        <input type="hidden" name="trackedItemId" value={item.id} />
                        <button className="h-9 rounded-xl border border-zinc-200 px-3 text-sm hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
                          Remove
                        </button>
                      </form>
                    </div>

                    <form action={addSource} className="flex flex-col gap-2 sm:flex-row">
                      <input type="hidden" name="trackedItemId" value={item.id} />
                      <select
                        name="kind"
                        defaultValue="rss"
                        className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
                      >
                        <option value="rss">RSS/Atom</option>
                        <option value="ics">iCal (.ics)</option>
                        <option value="scrape">Scrape (page change)</option>
                      </select>
                      <input
                        name="url"
                        placeholder="Custom source URL (optional)"
                        className="h-9 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
                      />
                      <button className="h-9 rounded-xl bg-zinc-900 px-3 text-sm font-medium text-white dark:bg-zinc-100 dark:text-black">
                        Add custom source
                      </button>
                    </form>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
