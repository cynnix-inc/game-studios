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

## When to run the tests (Neil's rule, 2027-01-01)

- **While working:** only the tests for the part being changed.
- **Before an upload to the test site:** all of them, once: type check, lint,
  the quick tests, then the browser tests.
- **Before going live:** not again, if it is exactly the version that already
  passed for the test site. Any change since then means all of them again.

GitHub runs everything except the browser tests by itself on every pull
request. Leave that as it is.

Browser tests, in Git Bash from `apps/sudoku` (add a file name for just one):
`nice -n 10 npx playwright test -c e2e/playwright.config.ts --workers=6`.
Until this PC's failing processor is replaced, never more than 6 browsers at
once, and only one full run at a time across all chats: wait if one is going.

Before adding a test, look for one that already goes there and add the check to
it. A test that only looks for words in a file proves nothing. Make the thing
happen and check the result.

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
- ~~Fresh Supabase project (all old ones are dead)~~ The project is ALIVE and
  correctly wired (verified 2026-08-07). The zero-rows leaderboard mystery was
  SOLVED 2026-08-10: a wedged browser tab held supabase-js's cross-tab auth
  Web Lock forever, silently blocking score submission (and sync/telemetry) in
  every tab; scores sat safely in the local pending queue. Fixed in code
  (bounded lock wait + never-throw token read + win-card "score queued"
  notice) — see "Bugs found 2026-08-10" in `docs/PROGRESS-2026-08-07.md`.
  Deployed to production 2026-08-10; the first leaderboard row exists.
  **Server-side SQL works — through the IN-APP Browser pane only.** That pane
  is signed into the owning account (`xluorg@gmail.com`); the project sits in
  the **CYNNIX Studios** org (`tswxidvzyuemomgbqnur`). Migration 0006 was
  applied and verified there on 2026-08-12 (rename policy present, broad
  UPDATE grant revoked, only `display_name` updatable). Do NOT use the real
  Chrome for Supabase — it is signed in as `neil@cynnix.com`, which cannot see
  this project. The CLI token is dead ("Unauthorized"). SQL-editor mechanics:
  set the query with `window.monaco.editor.getModels()[0].setValue(sql)` (typing
  and `form_input` merge into the existing text and corrupt it), then click Run;
  a "destructive operations" dialog appears for `revoke`/`drop` and also
  false-positives on SELECTs containing the word "update".
- ~~Cloudflare Pages deploy~~ DONE 2026-08-04: LIVE at `sudoku.cynnix.com`
  (project `ultimate-sudoku`) and `stage.sudoku.cynnix.com`
  (`ultimate-sudoku-stage`), direct upload via `pnpm deploy:web` /
  `pnpm deploy:web:stage` (see `docs/deploy-cloudflare.md`). API token for
  deploys lives in `C:\Utils\cursor\tigertech-io\infra\cf.env` (has CYNNIX
  account access; lacks cache-purge permission). Old Netlify account is
  terminated.
- Triage the 10 dependabot PRs on the upstream repo in one pass.
