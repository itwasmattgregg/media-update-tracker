import Link from 'next/link';
import { connection } from 'next/server';

import { addIdentity, setEventSeen, setEventUnseen } from '@/app/actions';
import {
  countUnseenEvents,
  getOrCreateDemoUserId,
  getTrackedItem,
  listItemIdentities,
  listItemEvents,
} from '@/db/queries';

function fmtDate(d: Date | null | undefined) {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

function computeStatus(
  events: Array<{ title: string; eventDate: Date | null; lastSeenAt: Date; eventType: string }>,
) {
  const now = Date.now();
  const upcomingTypes = new Set([
    'concert',
    'album_upcoming',
    'season_release_date_set',
    'movie_upcoming',
    'book_upcoming',
    'calendar_event',
  ]);

  const upcoming = events
    .filter((e) => upcomingTypes.has(e.eventType) && e.eventDate && e.eventDate.getTime() > now)
    .sort((a, b) => (a.eventDate!.getTime() ?? 0) - (b.eventDate!.getTime() ?? 0))[0];

  if (upcoming) {
    return `Upcoming: ${upcoming.title}${upcoming.eventDate ? ` (${fmtDate(upcoming.eventDate)})` : ''}`;
  }

  const latest = events[0];
  if (latest) return `Latest: ${latest.title}`;
  return 'No news yet.';
}

export default async function ItemPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  await connection();
  const userId = await getOrCreateDemoUserId();

  const item = await getTrackedItem(userId, itemId);
  if (!item) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-10">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Not found.</p>
        <Link href="/" className="mt-4 inline-block text-sm underline">
          Back
        </Link>
      </main>
    );
  }

  const unseenCount = await countUnseenEvents(userId, itemId);
  const identities = await listItemIdentities(userId, itemId);
  const events = await listItemEvents(userId, itemId);

  const status = unseenCount
    ? `${unseenCount} new update${unseenCount === 1 ? '' : 's'}`
    : 'No new news';

  return (
    <div className="min-h-dvh bg-zinc-50 font-sans text-zinc-900 dark:bg-black dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
        <header className="flex flex-col gap-2">
          <Link href="/" className="text-xs text-zinc-600 underline dark:text-zinc-400">
            Back to dashboard
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{item.displayName}</h1>
          <div className="text-sm text-zinc-600 dark:text-zinc-400">
            {item.type} · <span className="font-medium text-zinc-900 dark:text-zinc-50">{status}</span>
          </div>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Current status</h2>
          <p className="mt-2 text-sm text-zinc-800 dark:text-zinc-200">
            {computeStatus(
              events.map((e) => ({
                title: e.title,
                eventDate: e.eventDate,
                lastSeenAt: e.lastSeenAt,
                eventType: e.eventType,
              })),
            )}
          </p>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Provider identities (optional disambiguation)
          </h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            If the auto-match is wrong (common for names/titles), add a provider ID here. Examples:
            <span className="font-mono"> tmdb:tv:123</span>, <span className="font-mono">tmdb:movie:456</span>,{' '}
            <span className="font-mono">musicbrainz:&lt;artist-id&gt;</span>, <span className="font-mono">googlebooks:&lt;volume-id&gt;</span>.
          </p>

          <div className="mt-4 space-y-2">
            {identities.length === 0 ? (
              <div className="text-sm text-zinc-600 dark:text-zinc-400">No identities saved.</div>
            ) : (
              identities.map((idn) => (
                <div
                  key={idn.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{idn.provider}</div>
                    <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {idn.providerEntityId}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <form action={addIdentity} className="mt-4 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="trackedItemId" value={itemId} />
            <input
              name="provider"
              placeholder="provider (tmdb/musicbrainz/googlebooks)"
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <input
              name="providerEntityId"
              placeholder="provider entity id"
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <input
              name="normalizedName"
              placeholder="normalized name"
              defaultValue={item.displayName.toLowerCase()}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-black"
            />
            <div className="sm:col-span-3">
              <button className="h-10 rounded-xl bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-black">
                Add identity
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Timeline</h2>

          <div className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 dark:divide-zinc-900 dark:border-zinc-800">
            {events.length === 0 ? (
              <div className="p-4 text-sm text-zinc-600 dark:text-zinc-400">
                No events yet. Run the weekly job to populate updates.
              </div>
            ) : (
              events.map((e) => (
                <div key={e.id} className="flex flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{e.title}</div>
                      <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {e.eventType}
                        {e.eventDate ? ` · ${fmtDate(e.eventDate)}` : null}
                        {' · '}
                        {e.seenAt ? 'Seen' : 'Unseen'}
                      </div>
                    </div>
                    <form action={e.seenAt ? setEventUnseen : setEventSeen}>
                      <input type="hidden" name="eventId" value={e.id} />
                      <input type="hidden" name="trackedItemId" value={itemId} />
                      <button className="h-9 rounded-xl border border-zinc-200 px-3 text-sm hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
                        {e.seenAt ? 'Mark unseen' : 'Mark seen'}
                      </button>
                    </form>
                  </div>
                  {e.summary ? (
                    <p className="text-sm text-zinc-700 dark:text-zinc-300">{e.summary}</p>
                  ) : null}
                  {e.sourceUrl ? (
                    <a
                      href={e.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-zinc-600 underline dark:text-zinc-400"
                    >
                      Source
                    </a>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

