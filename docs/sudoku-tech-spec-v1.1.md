# Sudoku v1.1 MVP Technical Spec (Dev Bundle)
Last updated: 2025-12-20 (sections 1, 2, 6, 7 updated 2026-08-06 to match code)

## 1. System overview
Clients:
- Expo app (web, android, ios) sharing code

Backend:
- Supabase (Postgres, Auth)
- Supabase Edge Functions for trusted writes:
  - submit-score
  - upsert-save
  - track-event (telemetry ingestion; see migration `0005_telemetry_events.sql`)
- (The optional fetch-daily function was never built — dailies ship as static
  files with the site, see 2.1.)

Key principle:
- All leaderboard writes happen server-side (Edge Function) to prevent client tampering.

## 2. Puzzle distribution
### 2.1 Daily puzzles (static, build-time generated) — rewritten 2026-08-06 to match code
Dailies are generated at build time and shipped WITH the site — there is no
Supabase Storage involvement. The web export
(`apps/sudoku/package.json` `export:web`) runs
`scripts/generate-daily-static.ts --out apps/sudoku/public/puzzles/daily`
covering **30 past + 370 future days**, under `--policyVersion v2`.

Static layout (served same-origin under `/puzzles/daily/`):
- index: `manifest.json` — `{ schema_version, entries: [{ date_key, url }] }`
- payloads: `YYYY-MM-DD.json` (`DailyPayloadV1`: schema_version, date_key,
  difficulty, puzzle, solution)

There are no checksum/current_version/size fields (the original spec described
them; they were never built). Integrity is guaranteed by ETag caching plus
schema/contract validation on load (`assertDailyPayload`), and published dates
are pinned byte-identical by tests.

Client behavior:
- Cache-first loader: a cached daily is returned before any network attempt
  (offline-first). The last 30 days are proactively warm-cached, once per UTC
  day.
- Cache storage: expo-file-system on mobile; the PWA service worker serves
  `/puzzles/*` cache-first on web.

### 2.2 Free Play packs (bundled) — updated 2026-08-06 to match code
Pack format:
- built by `scripts/generate-freeplay-packs.ts`; the shipped pack version is a
  pack-level string (currently `bundled-v2`)

Each pack file contains a list of puzzles:
- puzzle_id
- givens grid
- solution grid
- optional numeric rating (no checksum field — see
  `packages/sudoku-core/src/engine/freePlayPacksValidation.ts`)

Update strategy:
- packs ship in the app bundle for instant play; the build fails rather than
  shipping a short or mislabelled pack
- never block play on downloads. If a download fails, keep the old pack.

## 3. Leaderboards and scoring
### 3.1 Data recorded per run
Store transparency fields:
- utc_date
- player_id
- raw_time_ms
- score_ms
- mistakes_count
- hints_used_count
- hint_breakdown json
- ranked_submission boolean (true only for first completed attempt that day)
- created_at

### 3.2 First attempt enforcement
Server enforces first attempt ranked:
- If player already has ranked_submission for that utc_date, new submissions are stored as replay with ranked_submission=false and do not affect the leaderboard ranking.

### 3.3 Tabs
- Score tab sorts by score_ms
- Raw Time tab sorts by raw_time_ms
Both tabs show mistake and hint counts for context.

## 4. Saves and move log merge
### 4.1 Save object shape
- game_key: "sudoku"
- puzzle_key: daily uses "daily:YYYY-MM-DD", free play uses "free:<difficulty>:<puzzle_id>"
- device_id: stable per install
- revision: monotonic integer per puzzle per device
- moves: list of {rev, ts, cell, kind, value}
  - kind: set, clear, note_add, note_remove, toggle_notes_mode (optional)
- snapshot: derived grid state (optional for MVP)

### 4.2 Merge algorithm
Server and client merge:
- union moves by unique key (device_id, rev)
- sort by (ts, device_id, rev)
- fold into a current-state reducer

Conflict resolution:
- last write wins for current value in a cell
- notes merge as sets per cell (add/remove operations)

### 4.3 Sync triggers
- Debounced during play
- On background / tab hidden
- On app close (best effort)

Implementation notes (MVP):
- The local “in-progress” slot is **local-first** and flushed on lifecycle events.
- When signed in, lifecycle flush should also attempt a **best-effort cloud sync** of the main save slot so another device can resume (no realtime guarantee).

## 5. Supabase schema (MVP baseline)
Tables (conceptual; migration can differ):
- players
- saves
- daily_runs (recommended)

RLS:
- players: user can read/update own by user_id = auth.uid()
- saves: user can read/write own
- daily_runs: insert only via Edge Function (service role), select allowed (public read) subject to privacy decision

## 6. Edge Functions (amended 2026-08-06 to the shipped contracts)
### 6.1 submit-score
Input:
- utc_date
- raw_time_ms
- mistakes_count
- hints_used_count
- hint_breakdown

Server:
- verify auth (must be signed in for leaderboard submission)
- compute score_ms using penalty table
- enforce first attempt ranked (race-safe)
- insert daily_runs row
- **return only the inserted row's fields** — rank and the "Around You" slice
  are fetched client-side from the public ranked views (migration
  `0004_daily_runs_display_name_and_leaderboard_views.sql`,
  `apps/sudoku/src/services/leaderboard.ts`)

### 6.2 upsert-save
Wire contract is a slot envelope, not a bare move log:

Input: `{ game_key, slot, data }` — five slot types are handled (puzzle saves,
settings, statsV3, in_progress, and the pending daily-submission queue).

Server:
- verify auth
- per-slot validation
- for the puzzle-save slot: move-log union merge by `(device_id, rev)` — the
  merge model in section 4 lives inside this slot
- return merged canonical state

### 6.3 track-event
Trusted telemetry ingestion (`supabase/functions/track-event/index.ts`,
migration `0005_telemetry_events.sql`). Validates a whitelisted event
vocabulary; clients never write the events table directly.

## 7. Web build and hosting (Cloudflare Pages)
- Hosting is Cloudflare Pages via direct wrangler upload of `apps/sudoku/dist`
  (`pnpm deploy:web`); Netlify is gone.
- Everything about deploying lives in `docs/deploy-cloudflare.md`.

## 8. Platform rollout notes
Web first:
- keyboard UX is non-negotiable
Android:
- focus on input latency and battery use
iOS:
- distribute through TestFlight, then later App Store
