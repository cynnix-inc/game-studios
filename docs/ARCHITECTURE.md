# Architecture

## Goals
- **Monorepo**: multiple games, shared code reused safely.
- **Expo-first**: iOS/Android/Web from a single codebase using Expo Router.
- **Supabase-backed**: auth, saves, and leaderboards (RLS enforced; sensitive writes via edge functions).

## Key directories
- `apps/`: Expo apps (one per game)
- `packages/`: reusable TypeScript packages
- `supabase/`: migrations + edge function skeletons for local dev and deployment

## Build and orchestration
- **pnpm workspaces** manage dependencies and linking across apps/packages.
- **Turborepo** orchestrates tasks across the workspace:
  - `lint`, `typecheck`, `test` run in parallel where possible
  - caching is enabled by Turbo (remote caching optional)

### Why there is a `./pnpm` file
Some environments (including certain CI/sandboxes) may not have `pnpm` on PATH. Turbo calls the package manager binary directly. This repo includes a tiny `./pnpm` shim that delegates to `corepack pnpm` to keep Turbo tasks reliable.

## Runtime architecture (Sudoku)

### App state
- `apps/sudoku/src/state/usePlayerStore.ts` (Zustand):
  - player profile (`guest` or `supabase`)
  - puzzle state (grid, givens, solution), selected cell, mistakes, start time
  - helpers to generate new puzzles and serialize state for saving

### Game engine
- `@cynnix-studios/sudoku-core` is pure TS:
  - solver and generator are Node-compatible
  - serialization helpers convert grid ↔ string

### Saves
- Local saves are written via `@cynnix-studios/game-foundation` `createSaveService()` (AsyncStorage).
- App writes local saves:
  - debounced on puzzle changes
  - on background / app state change

Cloud sync is **built and shipped** (updated 2026-08-06; this section used to
call it a placeholder):
- `apps/sudoku/src/services/cloudSaveSync.ts` reads saves via Supabase REST and
  posts `{ game_key, slot, data }` to the `upsert-save` edge function.
- `apps/sudoku/src/services/sync.ts` orchestrates it; `supabase/functions/upsert-save/index.ts`
  does auth, per-slot validation, and move-log union merge by `(device_id, rev)`.
- Caveat: the `cloud.pull/push` stubs in game-foundation's save service are
  **bypassed**, not finished — the app syncs through its own service. Do not
  "complete" that TODO; it is dead by design.

### Auth
(Updated 2026-08-06 to match code.)
- Supabase auth with real env-driven config (`packages/supabase/src/env.ts`) —
  not placeholders.
- Shipped sign-in methods: **email magic link** (primary,
  `signInWithOtp` via `apps/sudoku/src/services/auth.ts`) and **Google**.
- Apple is deferred with the native track: the helper
  (`expo-apple-authentication` in game-foundation) and `signInApple` service
  remain, but no screen ships an Apple button.
- Web OAuth uses the Supabase redirect flow (requires provider config on the
  Supabase project).

### Leaderboards
(Rewritten 2026-08-06 to the shipped model.)
- The shipped leaderboard is **`daily_runs` rows** with server-side ranked
  views for Score (`score_ms`) and Raw Time (`raw_time_ms`) — migrations
  `0002_daily_runs.sql` and `0004_daily_runs_display_name_and_leaderboard_views.sql`.
- `submit-score` **inserts a run row** with race-safe first-attempt-ranked
  enforcement; it does not upsert a best score. Ranks are read client-side from
  the public views (`apps/sudoku/src/services/leaderboard.ts`).
- Client must not write `daily_runs` directly (RLS blocks writes; the edge
  function uses service-role).
- The `leaderboard_scores` table from `0001_init.sql` is **dead** — no app code
  reads or writes it. Whether to drop it in a future migration is an open
  cleanup decision.

## Adding a new game (workflow)
1. Copy `apps/sudoku` → `apps/<new-game>`.
2. Update identifiers in `app.json` (slug/bundle id/android package).
3. Update package name in `package.json`.
4. Add any new shared logic into `packages/*` instead of duplicating it.
5. Add root scripts (optional) to provide `dev:<new-game>`, `web:<new-game>`, `export:web:<new-game>`.



