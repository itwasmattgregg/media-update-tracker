# Media Update Tracker

Track bands, TV shows, movies, and books you care about. Once a week, the app checks public APIs and any custom sources you've added, stores what it learns as a timeline of events, and shows you what's new — without duplicate updates.

Built for personal use first: low cost to run, SQLite for simplicity, and a clear path to Postgres later if you publish it.

<img width="745" height="779" alt="Screenshot 2026-06-15 at 4 54 44 PM" src="https://github.com/user-attachments/assets/536ccef0-a0b1-406f-8ebf-c817014e09ac" />


## What it does

- **Track items** — bands, TV shows, movies, and books
- **Save your location** (city + country) so concert dates can be filtered to your town
- **Run a weekly ingest job** that fetches updates and normalizes them into events
- **De-duplicate updates** so the same announcement from multiple sources doesn't create multiple notifications
- **Mark events seen/unseen** and get per-item status like "no new news" or "Season 2 will release on …"

Push notifications and email are not implemented yet — this is an in-app timeline for now.

## Features by media type

| Type | What we check | Example events |
|------|---------------|----------------|
| **Band** | [Bandsintown](https://www.bandsintown.com/) (concerts in your city), [MusicBrainz](https://musicbrainz.org/) (albums) | Concert in Austin, album upcoming, album released |
| **TV show** | [TMDB](https://www.themoviedb.org/) | Show status, season announced, release date set, season released, next episode air date, episode aired, now streaming on Crunchyroll |
| **Movie** | TMDB | Upcoming release, released, now streaming on Crunchyroll |
| **Book** | [Google Books](https://developers.google.com/books) | Publication date set, upcoming, released |

### Anime / Crunchyroll

Crunchyroll has no public API, so anime is tracked through TMDB like any other TV show. Add the show as a **TV show** and the weekly job will:

- Record the latest aired episode and the next scheduled episode (e.g. "S2E1 airs on 2027-01-16").
- Add a **"Streaming on Crunchyroll (US)"** event the first time TMDB's watch-provider data (from JustWatch) lists the show on Crunchyroll in your region. Crunchyroll channels on other stores (e.g. Amazon Channels) count too.

The region comes from the country in your saved location (a name like "United Kingdom" or a code like `GB`), defaulting to `US`. Set `WATCH_REGION` to override it. Anime titles often collide on TMDB — if the wrong show is matched, pin it with a `tmdb` + `tv:<id>` identity.

You can also attach **custom sources** per item:

- **RSS/Atom** feeds (news, announcements)
- **iCal (`.ics`)** calendars (tour dates)
- **Page-change scraping** — stores a baseline hash and emits an event when a whitelisted page's content changes (best-effort; may break if the site changes layout)

## How it works

```mermaid
flowchart LR
  subgraph weekly [Weekly ingest]
    Worker[weekly.ts]
    APIs[TMDB / MusicBrainz / Bandsintown / Google Books]
    Custom[RSS / iCal / scrape]
    Worker --> APIs
    Worker --> Custom
  end

  subgraph db [SQLite]
    Items[tracked_items]
    Events[events]
    States[event_states]
  end

  subgraph ui [Next.js app]
    Dashboard[Dashboard]
    Detail[Item detail + timeline]
  end

  Worker --> Events
  Dashboard --> Items
  Detail --> Events
  Detail --> States
```

1. You add items in the UI. Each type gets a built-in API source automatically (TMDB for TV/movies, Bandsintown + MusicBrainz for bands, Google Books for books). You can also attach optional custom RSS/iCal/scrape URLs.
2. Run ingest from the dashboard (**Run ingest now**) or via `npm run ingest:weekly`. The job loads each item, calls the relevant providers, and upserts **events**.
3. Events are deduplicated by a **canonical hash** per tracked item — if the same update is seen again, `last_seen_at` is refreshed but no duplicate row is created.
4. The UI shows unseen counts and lets you mark events as seen.

Deleting a tracked item cascades to its identities, sources, events, and seen-state.

## Tech stack

- [Next.js](https://nextjs.org/) (App Router)
- [SQLite](https://www.sqlite.org/) + [Drizzle ORM](https://orm.drizzle.team/)
- [Tailwind CSS](https://tailwindcss.com/)
- Weekly job via [tsx](https://github.com/privatenumber/tsx) (designed to run on a schedule, e.g. [Fly.io Machines cron](https://fly.io/docs/launch/schedule-tasks-with-machines/))

## Requirements

- Node.js 20+
- npm

## Getting started

```bash
git clone <your-repo-url>
cd media-update-tracker
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### First-time setup

1. **Set your location** on the dashboard (used for concert matching).
2. **Add tracked items** — e.g. a band, show, movie, or book title.
3. **Optional:** add custom RSS/iCal/scrape sources on an item.
4. **Optional:** set `TMDB_API_KEY` in `.env` if you track TV shows or movies (see below).
5. **Run ingest** from the dashboard (**Run ingest now**), or manually:

   ```bash
   npm run ingest:weekly
   ```

6. Click an item to view its timeline and mark updates as seen.

## Environment variables

Copy `.env.example` to `.env` in **this project's root** (not another repo's `.env`).

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | No | SQLite file path. Default: `./data/app.db` |
| `TMDB_API_KEY` | For TV/movies | TMDB **v3 API key** (Settings → API → "API Key (v3 auth)"). **Not** the read access token. |
| `BANDSINTOWN_APP_ID` | No | Bandsintown app ID for concert lookups. Default: `media-update-tracker` |
| `MUSICBRAINZ_USER_AGENT` | No | Identifying user-agent for MusicBrainz. Default: `media-update-tracker/0.1 (personal project)`. Set something like `MyApp/1.0 (you@example.com)` for production use. |
| `WATCH_REGION` | No | Two-letter region for Crunchyroll availability (e.g. `US`, `GB`). Default: derived from your saved location's country, else `US` |

Example `.env`:

```env
DATABASE_URL=./data/app.db
TMDB_API_KEY=your_v3_api_key_here
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Run production server |
| `npm run db:migrate` | Apply Drizzle migrations |
| `npm run db:generate` | Generate a new migration after schema changes |
| `npm run db:studio` | Open Drizzle Studio |
| `npm run ingest:weekly` | Run the weekly update job locally |

## Weekly ingest logging

The ingest script logs structured JSON to stdout. Useful messages:

- `weekly_ingest_start` — includes `envFile`, `tmdbConfigured`, and item count
- `tmdb_request_ok` / `tmdb_request_failed` — per TMDB API call
- `tmdb_ingest_ok` — success with `eventsWritten`, `status`, `seasonCount` (TV)
- `tmdb_skipped` — `TMDB_API_KEY` not set

If TMDB isn't working, check that the key is in **this** project's `.env` and that you're using the v3 API key.

## Provider identity / disambiguation

Auto-search can pick the wrong show, movie, or artist when names collide. On an item's detail page you can add a **provider identity** manually, e.g.:

- `tmdb` + `tv:12345` or `movie:67890`
- `musicbrainz` + artist ID
- `googlebooks` + volume ID

Identities are cached so the weekly job doesn't re-search every run.

## Project structure

```
src/
  app/              # Next.js UI + server actions
  db/               # Drizzle schema, client, queries
  ingest/
    providers/      # TMDB, band, books connectors
    sources/        # RSS, iCal, scrape adapters
    upsertEvents.ts # Canonical de-dupe upsert
  worker/
    weekly.ts       # Weekly ingest entrypoint
drizzle/            # SQL migrations
data/               # SQLite database (gitignored)
```

## Self-host with Docker

The image migrates SQLite on boot, starts the weekly ingest cron (supercronic), then runs Next.js. Persist `/data` so the DB survives recreates. Run **one** replica only (SQLite single-writer).

### 1. Build and push to your registry

```bash
export IMAGE=docker.io/YOURUSER/media-update-tracker:latest   # or ghcr.io/...
docker build -t "$IMAGE" .
docker push "$IMAGE"
```

### 2. On the server

Copy only `docker-compose.yml` and a `.env` (from `.env.example`):

```bash
# .env
IMAGE=docker.io/YOURUSER/media-update-tracker:latest
TMDB_API_KEY=your_v3_api_key_here
HOST_PORT=3000
```

```bash
docker compose pull
docker compose up -d
docker compose logs -f
```

App: `http://YOUR_SERVER:3000`. Data volume: `media_data` → `/data/app.db`.

```bash
docker compose exec media-update-tracker npx tsx src/worker/weekly.ts   # ingest now
docker compose down                                                     # stop (keeps volume)
```

## Deploy on Fly.io

This repo includes a `Dockerfile` and `fly.toml` for a single-Machine deploy with SQLite on a volume and a weekly ingest cron (via [supercronic](https://github.com/aptible/supercronic) in the same Machine). The same image works for self-hosting via `docker-compose.yml`.

### Why one Machine?

SQLite is single-writer, and Fly volumes mount to **one** Machine. The weekly job must run on that same Machine so it can read/write `/data/app.db`. Do not scale past `1`.

### First deploy

1. Install the [Fly CLI](https://fly.io/docs/flyctl/install/) and sign in (`fly auth login`).
2. From this repo:

   ```bash
   fly launch --no-deploy
   ```

   Accept or edit the app name in `fly.toml`. Region `ord` (Chicago) is the default; change `primary_region` if you prefer another.

3. Set secrets (at least TMDB if you track TV/movies):

   ```bash
   fly secrets set TMDB_API_KEY=your_v3_api_key_here
   # optional:
   # fly secrets set BANDSINTOWN_APP_ID=... MUSICBRAINZ_USER_AGENT='MyApp/1.0 (you@email.com)'
   ```

4. Deploy (creates the `media_data` volume on first deploy via `initial_size`):

   ```bash
   fly deploy
   ```

5. Confirm a single Machine:

   ```bash
   fly scale count 1
   fly status
   ```

On boot the container runs migrations, starts supercronic, then `next start`. The cron schedule is Mondays at **14:00 UTC** (08:00 CST / 09:00 CDT). Edit `crontab` to change it.

### Useful commands

```bash
fly logs
fly ssh console -C 'npx tsx src/worker/weekly.ts'   # run ingest now
fly ssh console -C 'npx tsx src/db/migrate.ts'      # re-run migrations
fly volumes list
```

### Notes

- `DATABASE_URL` defaults to `/data/app.db` in `fly.toml` (volume mount).
- Set `ENABLE_CRON=0` if you want to disable the in-container scheduler temporarily.
- When you need multi-user scale or concurrent writers, migrate to Postgres — the schema is kept portable.

## Current limitations

- Single demo user (no auth yet)
- Book tracking resolves a specific title via Google Books; automatic "next book in a series" detection is not implemented
- Scraping is generic page-change detection, not site-specific adapters for Instagram etc.
- No push notifications or email
- TMDB/Bandsintown/MusicBrainz rate limits and ToS apply — be polite with the weekly schedule

## Contributing

Issues and PRs welcome. If you add a provider or scraper adapter, keep it isolated under `src/ingest/` and ensure events go through the canonical hash upsert in `upsertEvents.ts`.

## License

[MIT](LICENSE)
