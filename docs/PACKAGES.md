# Packages

All shared packages live under `packages/*` and are imported by name (no deep imports).

## `@cynnix-studios/sudoku-core`
**Pure TypeScript Sudoku engine** (Node-compatible; no Expo/React dependencies).
(Refreshed 2026-08-06 to match code.)

- **What it provides**
  - `solve(grid)` → solved grid (or invalid/no-solution)
  - Generators (there is no bare `generate` export): `generateUnique` /
    `generateContractGated` (`engine/generator.ts`) and `generateRatedFreePlay`
    (`engine/generatorRated.ts`) — every path enforces a unique solution
  - `serializeGrid(grid)` / `parseGrid(string)`
  - `Difficulty` helpers (canonical tiers novice…ultimate)
  - The **20-technique rating solver** and the difficulty
    **certification contract** (see `docs/ultimate_sudoku_difficulty_contract_v1_0.md`,
    at v1.1): deterministic technique-based ratings, per-tier signatures and caps
  - The **Sudoku X** engine (diagonal units, X-aware generation/uniqueness)
  - **Deterministic daily scheduling** (string-seeded RNG, policyVersion v2)
    plus fast-check property tests over the uniqueness/rating guarantees
- **Where used**
  - `apps/sudoku` uses it to generate puzzles and validate input; the daily and
    pack build scripts use it at build time.

## `@cynnix-studios/ui`
**Lightweight React Native UI primitives** and theme tokens.

- **What it provides**
  - `theme` tokens
  - `Screen`, `AppText`, `AppCard`, `AppButton`
- **Design rules**
  - Keep deps minimal; prefer plain RN styles.
  - Avoid pulling in heavy UI frameworks.

## `@cynnix-studios/supabase`
**Supabase client + env helpers**.

- **What it provides**
  - `createTypedSupabaseClient()` (uses `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_ANON_KEY`)
  - `getSupabasePublicEnv()`
  - `Database` types (`src/types/database.types.ts`) — **CLI-generated and
    committed**, no longer a placeholder
- **Important**
  - Do not include service-role key anywhere in Expo apps.
  - Regenerate the `Database` types after each migration:
    `pnpm supabase:gen:types` (see `docs/supabase-local-dev.md`).

## `@cynnix-studios/game-foundation`
Shared “foundation” for games: auth/session, saves, telemetry hooks, feature flags, env helpers.

- **Auth**
  - `signInWithApple(supabase)` (native iOS)
  - `signInWithGoogle(supabase)` (native Android/iOS)
  - `signInWithOAuthRedirect(supabase, provider, redirectTo?)` (web OAuth flow)
- **Saves**
  - `createSaveService()` provides:
    - `local.read/write/clear`
    - `cloud.pull/push` placeholders — **bypassed, do not finish them**: the
      Sudoku app ships cloud sync through its own `cloudSaveSync`/`sync`
      services + the `upsert-save` edge function (see `docs/ARCHITECTURE.md`)
- **Feature flags / telemetry**
  - Small interfaces + default no-op implementations for now

## `@cynnix-studios/platform-services`
Interfaces + placeholder implementations for platform features (future Game Center / Play Games Services).

- **What it provides**
  - `PlatformServices` interface (leaderboards etc.)
  - `createWebPlatformServices()` no-op
  - `createNativePlatformServices()` stubs

## Adding a new shared package
1. Create `packages/<name>/package.json`, `tsconfig.json`, and `src/index.ts`.
2. Export through the package entrypoint only.
3. Keep the package focused and reusable (no app-specific imports).



