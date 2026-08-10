# Ultimate Sudoku (US3) — consolidated build

This repo is the consolidation of three earlier builds of Neil's Sudoku game,
based on cynnix-inc/game-studios branch `dev` (tip f47021d, Jan 8 2026),
verified green (tests + typecheck) on this machine Aug 4 2026.
History and comparison: `docs/legacy/README.md`. Current product spec:
`docs/sudoku-prd-v1.1-mvp.md` and the other v1.1 docs in `docs/`.

Owner: Neil — technical but not a developer. Explain things in plain English;
avoid dev jargon in anything he reads.

## Working agreement (from three generations of lessons learned)

1. **Near-zero process.** One CI workflow at most: lint, typecheck, test,
   build. No release automation, no commit linting, no issue taxonomies.
   Gen 1 died maintaining its own machinery.
2. **Build vertically.** Never build backend/service code without the screen
   that uses it landing in the same change. Gen 1 built auth/sync/leaderboard
   plumbing no screen ever called.
3. **No mid-project redesigns.** Difficulty naming (Novice…Ultimate) and the
   Figma look are locked. Propose changes to Neil; don't drift into them.
4. **Never weaken a failing check to make it pass.** Fix the cause or remove
   the check deliberately — don't lower thresholds.
5. **Docs stay small and true to code.** When docs and code disagree, trust
   code, then fix the doc. The Figma parity audit docs (dated 2025-12-24) are
   known-stale.
6. **Assets live in this repo.** No zip-file versioning; that's how the
   design-tokens file got lost.
7. **Branding is NOT final.** `docs/brand-drafts/` is exploration only. The
   Figma design is the working look until Neil decides the brand.
8. **Milestone one is a live public URL.** No version of this game ever
   shipped publicly. Bias every decision toward getting and keeping a
   deployed web build.

## Environment notes (this machine, Windows)

- pnpm 9.15.2 is installed globally and matches `packageManager`.
- The committed `pnpm`/`pnpm.cmd` shims route through corepack, which
  currently fails on this machine (outdated signature keys:
  "Cannot find matching keyid"). Workarounds, either:
  - run turbo directly so it resolves system pnpm:
    `./node_modules/.bin/turbo test` (also `typecheck`, `lint`, `build`), or
  - set `COREPACK_INTEGRITY_KEYS=0` in the environment.
- Do not "fix" the shims — CI depends on them.
- Engine tests can also be run per-package: `npx jest` inside
  `packages/sudoku-core`, `packages/sudoku-mvp-gate`, `apps/sudoku`.

## Planned refinements (agreed direction)

- ~~Port Gen 2's engine guarantees into `packages/sudoku-core`~~ DONE Aug 2026:
  uniqueness on every generation path, string-seeded deterministic dailies
  (policyVersion v2, technique-certified), fast-check property tests, and a
  20-technique rating solver.
- ~~Fresh Supabase project (all old ones are dead)~~ STALE — checked
  2026-08-07 and the configured project is ALIVE and correctly wired: auth
  responds, email magic-link sign-in is enabled with signups open, the `saves`
  and `players` tables exist with RLS behaving (anon reads return empty), both
  leaderboard views (`daily_leaderboard_score_v1`, `daily_leaderboard_raw_time_v1`)
  are readable, and both edge functions (`submit-score`, `upsert-save`) are
  deployed. BUT: the daily leaderboard has ZERO rows across ALL dates, and the
  read path is provably fine (the live screen renders "No scores yet today"
  rather than an error), so the emptiness is real, not hidden by RLS. Neil says
  he signed in and played last week, so this is unexplained and is the open
  question: either those were Free Play games (which never submit — only ranked
  DAILY completions do), or they predate this project, or score submission is
  failing silently. Needs a signed-in daily completion to settle.
- ~~Cloudflare Pages deploy~~ DONE 2026-08-04: LIVE at `sudoku.cynnix.com`
  (project `ultimate-sudoku`) and `stage.sudoku.cynnix.com`
  (`ultimate-sudoku-stage`), direct upload via `pnpm deploy:web` /
  `pnpm deploy:web:stage` (see `docs/deploy-cloudflare.md`). API token for
  deploys lives in `C:\Utils\cursor\tigertech-io\infra\cf.env` (has CYNNIX
  account access; lacks cache-purge permission). Old Netlify account is
  terminated.
- Triage the 10 dependabot PRs on the upstream repo in one pass.
