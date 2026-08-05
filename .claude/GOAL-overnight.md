# Overnight goal — harden, expand, and level-up Ultimate Sudoku (deploy to STAGING)

You are working overnight, unattended, in C:\Utils\Claude\US3 (branch `consolidation`).
Neil (owner; technical, not a developer) returns in the morning and expects the
revision LIVE ON STAGING: https://stage.sudoku.cynnix.com. Read CLAUDE.md first —
the working agreement there governs everything below.

Current state: the game is LIVE in production at https://sudoku.cynnix.com
(Cloudflare Pages project `ultimate-sudoku`) with a working Supabase backend
(project ref qrepdrrqycovpizbjvpj — email magic-link auth, score submission,
leaderboards). Staging is Cloudflare Pages project `ultimate-sudoku-stage`.
All tests green at last commit. If a `wip/overnight` branch doesn't exist yet,
create it from `consolidation` and work there.

## Mission (in priority order — a smaller, solid result beats a big broken one)

### 1. Harden — every existing feature robust and bug-free
- Run a full adversarial review (use Workflow fan-out if ultracode is on:
  finders → verifiers, like the session that produced cd31a22) across: engine,
  game screen state machine, saves/restore, daily flow, auth flow, leaderboard,
  settings. Fix every CONFIRMED bug. Add a focused test with each fix.
- Known soft spots to check first: hints teach nothing (no explanation UI);
  remaining Figma gaps (auth modal vs OAuth contract, theme persistence
  native, leaderboard tab structure); win/game-over polish; small-viewport
  (320px) layout; keyboard navigation; screen-reader labels after the header
  redesign; slow/flaky network behavior (backend calls must fail soft).
- Regenerate the Playwright visual baselines for the Midnight Focus design on
  this machine (chromium at %LOCALAPPDATA%\ms-playwright\chromium-1228) and
  commit them as the new reference set.

### 2. Expand — engine first, then features, strictly vertical
- **Engine guarantees (highest value):** port Gen 2's engine strengths from
  C:\Utils\Archive\sudoku\gen2-us3\apps\sudoku\src\lib\sudoku\ into
  packages/sudoku-core: string-seeded deterministic RNG, unconditional
  unique-solution enforcement on every generation path, fast-check property
  tests (adding fast-check as a devDependency is allowed).
- **Honest difficulty:** implement technique-based rating per
  docs/ultimate_sudoku_difficulty_contract_v1_0.md — at minimum naked/hidden
  pairs, triples, and box-line reduction, so Advanced/Expert/Fiendish labels
  mean something. Difficulty NAMES are locked (Novice…Ultimate).
- **DAILY-INTEGRITY RULE (hard):** daily puzzles for existing dates must not
  change — production leaderboards depend on them. Apply generator
  improvements to Free Play only. If you must touch the daily pipeline, gate
  it behind `--policyVersion v2` in the STAGING build only and flag it loudly
  in the report.
- **Variants:** implement Sudoku X (diagonals) ONLY if it reaches fully
  playable quality end-to-end overnight: generation with uniqueness, rule
  enforcement, conflict highlighting, its own difficulty handling, tests, and
  a variant card that works. If it can't get there, skip it and say so — a
  second "Coming Soon" card is forbidden (working agreement #8: no vaporware).
- **PWA installability (owner-requested, promote to a committed item):** make
  the web app installable to the home screen and run fullscreen. The manifest
  (display: standalone) and icons already exist in apps/sudoku/public — add:
  a service worker (cache-first for the hashed bundle + puzzles, network-first
  for index.html; registered from the web entry), a maskable icon variant,
  iOS meta tags (apple-mobile-web-app-capable, status-bar-style matching
  Midnight #10161A), and a small dismissible "Install this game" hint in the
  app when the browser reports install eligibility. Verify with Playwright:
  manifest fetch 200, SW registers, page works offline after first load.
  NOTE on notifications: full push notifications need server-side subscription
  storage (a database change — forbidden overnight). Ship the service-worker
  groundwork now and put a concrete push-notification plan (VAPID, subscription
  table, daily-reminder sender) in the gap-analysis doc instead.
- **Cheap high-impact polish candidates** (pick what fits): hint explanations
  that name the technique (pairs with the technique solver), Wordle-style
  shareable daily result (emoji grid + time, copy button on the completion
  screen), streak surfaced on the menu daily card, completion celebration in
  amber with prefers-reduced-motion respected.

### 3. Five-star review — what's missing for a game people return to
- Write docs/five-star-gap-analysis.md: compare honestly against Sudoku.com,
  NYT Sudoku, and Good Sudoku. Cover: retention loops (streaks, archive,
  achievements — REAL ones only), teaching/hints depth, sound & haptics
  (currently settings toggles with nothing behind them — flag or wire),
  onboarding/first-run experience (there is none), PWA installability,
  shareability, themes (Paper & Study and Neon Depth are planned future
  themes — design-system is token-based for this). Rank every gap by
  impact vs effort with a one-line recommendation each.
- Implement the top 2–3 items that are cheap AND high-impact overnight;
  leave the rest ranked for Neil's morning decision.

## Parallelism plan (maximize throughput without collisions)
Run as much as possible in parallel via Workflow fan-outs, with these rules:
- **Read-only work: unlimited parallelism.** The adversarial review (finders +
  verifiers), the five-star gap analysis, and competitive research all run as
  one big parallel wave at the start — none of it edits files.
- **Implementation: parallel agents with strict file-lane ownership** (the
  pattern proven in this repo's history — 4 agents, zero collisions). Safe
  concurrent lanes:
  1. packages/sudoku-core (engine port + technique rating + property tests)
  2. apps/sudoku/src/ultimate/screens/** except GameScreen (screen fixes)
  3. apps/sudoku/src/services/** + state (robustness fixes)
  4. docs/** (gap analysis, report)
  GameScreen.tsx and usePlayerStore.ts are HIGH-CONTENTION: exactly one owner
  at a time, never two agents in the same wave. Shared files (makeTheme.ts)
  are add-only, never edit existing keys.
- **Sudoku X (if attempted): isolate it in its own git worktree** (isolation:
  "worktree" on the agent) so a failed attempt can be discarded without
  touching the main tree; merge only if it hits the quality bar.
- **Integration points are sequential:** after each parallel wave, one
  integration pass runs the full `turbo test typecheck` (never run turbo
  concurrently with itself — cache clashes), fixes cross-lane fallout, and
  commits the green milestone before the next wave starts.
- **The staging deploy is single-threaded and last**, after the final green
  integration pass.
- Suggested shape: Wave 1 review+research (parallel, read-only) → Wave 2
  fixes+engine (4 lanes parallel) → integrate+commit → Wave 3 features+polish
  (lanes re-assigned, Sudoku X in worktree) → integrate+commit → snapshots →
  deploy → report. Skip Wave 3 items before quality drops — the bar is green,
  not big.

## Hard rules
- Deploy ONLY to staging: `--project-name=ultimate-sudoku-stage --branch=stage`.
  NEVER deploy to `ultimate-sudoku` (production). Never touch production DNS.
- No `git push` to any remote. Commit locally after each green milestone.
- No Supabase changes of any kind (schema, settings, functions) — staging web
  shares the production database. Anything needing backend changes goes in the
  report instead.
- No new runtime dependencies (devDependencies for testing are fine).
- No fake data, no invented numbers, no promises code doesn't keep — anywhere.
- Design stays Midnight Focus via the MakeTheme tokens
  (apps/sudoku/src/theme/makeTheme.ts). No visual redesigns overnight.
- Never weaken a failing check to make it pass.

## Environment crib sheet (this machine)
- corepack is broken ("Cannot find matching keyid"): run
  `./node_modules/.bin/turbo test typecheck` from repo root, or `npx jest` /
  `npx tsc -p tsconfig.json --noEmit` inside a package. Set
  `COREPACK_INTEGRITY_KEYS=0` when a script shells through corepack.
- Full suite must be green before every commit: `./node_modules/.bin/turbo test typecheck`.
- **Staging build+deploy recipe (follow exactly — hard-won):**
  1. `rm -rf apps/sudoku/node_modules/.cache node_modules/.cache "$LOCALAPPDATA/Temp/metro-cache" "$LOCALAPPDATA/Temp/metro-file-map"*`
  2. From apps/sudoku:
     `rm -rf dist && COREPACK_INTEGRITY_KEYS=0 EXPO_PUBLIC_SUPABASE_URL="https://qrepdrrqycovpizbjvpj.supabase.co" EXPO_PUBLIC_SUPABASE_ANON_KEY="sb_publishable_NlQpLk48frgNtVK_cURSEQ_4jWPnH_y" EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL="https://qrepdrrqycovpizbjvpj.supabase.co/functions/v1" npx expo export -p web --output-dir dist --clear`
     (values also in apps/sudoku/.env, but the shell vars are what reliably reach the bundle)
  3. VERIFY the bundle before deploying: the entry JS in
     apps/sudoku/dist/_expo/static/js/web/ must contain the bytes
     `qrepdrrqycovpizbjvpj` and `sb_publishable` (check with a python probe,
     not grep — grep false-negatives on this file). If absent: caches again.
  4. Regenerate dailies only if intentionally changed (see daily-integrity rule):
     export:web's tsx step handles it; otherwise dist reuses public/puzzles.
  5. Deploy from repo root:
     `set -a; . "C:/Utils/cursor/tigertech-io/infra/cf.env"; set +a; export CLOUDFLARE_ACCOUNT_ID=2e917780b2539b13956c38c3bc7ba802; npx wrangler pages deploy apps/sudoku/dist --project-name=ultimate-sudoku-stage --branch=stage --commit-dirty=true`
  6. Verify live: `curl -s https://stage.sudoku.cynnix.com/?cb=1 | grep -oE "entry-[a-f0-9]{8}"` matches the new build; then a Playwright smoke
     (chromium executablePath %LOCALAPPDATA%/ms-playwright/chromium-1228/chrome-win64/chrome.exe): load staging, start a daily, enter digits, no console errors.
- Playwright lib: require('C:/Utils/Claude/US3/node_modules/playwright').

## Morning deliverable
1. Staging deployed and verified (entry hash + smoke test evidence).
2. All tests/typecheck green; working tree clean (everything committed on `wip/overnight`).
3. docs/overnight-report-2026-08-05.md: what shipped, what was fixed (with
   the verified-bug list), what was attempted and reverted, the five-star
   gap ranking, and the exact staging URL + build hash. Final chat message =
   plain-English summary for Neil: lead with what he can click and try.
4. If something breaks irrecoverably, revert to the last green commit and
   report honestly — a clean smaller delivery beats a broken large one.
