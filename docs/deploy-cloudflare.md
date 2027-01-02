# Deploying the Sudoku web app to Cloudflare Pages

Hosting is Cloudflare Pages, via **direct upload** with wrangler (no Git
integration). Production is `sudoku.cynnix.com`, staging is
`stage.sudoku.cynnix.com`. DNS for `cynnix.com` is already on Cloudflare.

## One-time setup (Cloudflare dashboard)

1. Create two Pages projects (Workers & Pages → Create → Pages →
   "Upload assets" / direct upload — or just run the deploy commands below;
   wrangler offers to create the project on first deploy):
   - `ultimate-sudoku` (production)
   - `ultimate-sudoku-stage` (staging)
2. Attach custom domains (per project: Custom domains → Set up a domain):
   - `ultimate-sudoku` → `sudoku.cynnix.com`
   - `ultimate-sudoku-stage` → `stage.sudoku.cynnix.com`
   Because DNS is already on Cloudflare, each is a one-click confirmation —
   Cloudflare creates the record for you.

## V2 review and account saves

Before testing signed-in saves, apply [migration 0007](../supabase/migrations/0007_sudoku_account_saves.sql) after 0001–0006 on an approved test database. Run the [SQL checks](../supabase/tests/sudoku_v2_saves.sql) in isolation. The web deployment does not apply migrations. If staging shares the live database, coordinate that change separately. Keep the old client and its data available for rollback. The first v2 sync captures the older account data once. Later v1 changes do not flow into the new saves.

Verify a guest save survives sign-in and sign-out, then use two test sessions on one account. Resume Killer with notes and redo intact, edit it offline in both sessions and check that both copies remain available. Opening Classic must leave Killer alone. Confirm a pending Daily score stays on its original device and account. Check an interrupted save and a fresh offline launch.

Send feedback needs migrations 0008 and 0009 on the same database. See [Send feedback](send-feedback.md).

## Puzzle supply

The web export includes one active pack for each of six difficulties in each mode. Classic downloads 80 boards per difficulty on startup and checks for updates on reconnect. Killer downloads 20 for the selected difficulty on first use. The app reuses verified downloads. Both start with 40 boards per level. Old URLs stay available for existing installs.

To prepare **new** web packs, run the relevant command from the repository root with an unused version name. Allow time for hard levels to finish. The scripts check solutions and difficulty or cage constraints before updating the Classic manifest or Killer checksums. Retain the old packs, review the supply tests, then include the files in the next web release.

```powershell
node --require tsx/cjs scripts/generate-freeplay-packs.ts --refill mix-v3 --count 80
node --require tsx/cjs scripts/generate-killer-packs.ts --refill=killer-v2 --count=20
```

Ordinary exports reuse those packs, extend the shared Daily archive and rebuild the browser generator. Each export checks for exact and disguised repeats across all dates and current and historical Classic packs. If it finds one, preserve the published board and resolve the conflict before release. To check the current local archive and refresh the browser’s exclusion list without regenerating dates, run `node --require tsx/cjs scripts/check-puzzle-equivalence.ts --write` after a full Daily export.

Players’ browsers handle ongoing replenishment independently. Below 15 unseen boards in a mode and difficulty, one background worker aims to bring the total back to 40. It pauses in hidden tabs. Offline generation requires the cached worker and, for Classic, the exclusion list. If no new board is ready, the game offers a previously played board at the requested level.

## Email sign-in

Both sites share Supabase. Signup and magic links go to the requesting site's
`/confirm` page. Its script waits for **Continue to Sudoku** before redeeming
the link. Preserve `/confirm`, `/confirm.js` and `/first-light-mail.jpg` on a
rollback or restore compatible templates first. Verify a new and a returning
player with a real inbox. Keep Resend tracking off and its sending-only key
in Supabase SMTP.

Edit `supabase/templates/render.mjs`, then run `node supabase/templates/render.mjs`.
Run it with `--check` to check for drift in the generated bodies and subjects.
In Supabase Authentication → Email → Templates, apply each HTML body with its
subject from `subjects.json`. Publishing the web build alone does not update
the hosted templates. Enable only email address changed, sign-in method linked
and sign-in method removed. Verify each saved template and switch in a new tab.

Ultimate Sudoku is published by Cynnix Studios. Account mail comes from
`sudoku@cynnixstudios.com`. Cloudflare forwards replies and
`support@cynnixstudios.com` to the same inbox as the studio privacy address.
Resend usage is shared across the team's domains. Check the Usage page and
quota warnings before any increase in traffic. Keep paid overages off.

For a website-only promotion, test and upload the same archive to both Pages
projects. Check the custom domains as described below. Promote through a
pull request with green CI and squash it into main. Backend releases require
a separate manual run of **Deploy Supabase manually** from main with the
intended environment selected. Leave it alone for website and template edits.

## Deploying

On Neil's PC, follow the `sudoku-release` skill. It makes one build, puts the
same files on the test site and then the live site, and does the checks below.
Going live is always Neil's call. By hand, from the repo root:

```
pnpm deploy:web         # production  → ultimate-sudoku
pnpm deploy:web:stage   # staging     → ultimate-sudoku-stage (branch "stage")
```

> **Branch flags are now pinned in both scripts** — `deploy:web` passes
> `--branch=main` and `deploy:web:stage` passes `--branch=stage`, so the
> checkout's branch no longer decides whether production updates. (It used to:
> wrangler inferred the branch from git and filed any non-main branch as a
> **preview**, so the command "succeeded" while `sudoku.cynnix.com` did not
> change.) Keep the flags — do not drop them back to inference.

> **Key and account.** Sudoku has its own Cloudflare key. The key and the
> account id of **CYNNIX Inc.** (`2e917780b2539b13956c38c3bc7ba802`) are in
> `~/.config/cloudflare/ultimate-sudoku.env` on Neil's PC. With another account's
> id, wrangler says "The Pages project ... does not exist".

> **When another session has uncommitted work in the tree, do not use
> `pnpm deploy:web`** — it re-exports from the working tree and would bundle
> that unfinished work. Export once from committed code, verify, then upload
> the same `dist` to stage and prod with `npx wrangler pages deploy`.

Each script runs the full web export (`export:web:sudoku`, which regenerates
daily puzzles, verifies `EXPO_PUBLIC_*` env, and runs `expo export -p web`)
and then uploads `apps/sudoku/dist` with `npx wrangler pages deploy`.
The `EXPO_PUBLIC_*` variables must be set in your shell before deploying —
they are baked into the bundle at export time (see `docs/env.example`).

wrangler is invoked via `npx`; it is not a repo dependency. On first run it
opens a browser to log in to Cloudflare.

## Non-interactive deploys (CI or headless)

Set two environment variables instead of logging in:

- `CLOUDFLARE_API_TOKEN` — an API token with the "Cloudflare Pages: Edit"
  permission (dashboard → My Profile → API Tokens).
- `CLOUDFLARE_ACCOUNT_ID` — from the dashboard overview page.

Then run the same deploy commands.

## How SPA routing and caching work

Cloudflare Pages natively honors two files in the uploaded output dir, both of
which Expo copies from `apps/sudoku/public/`:

- `_redirects` — `/* /index.html 200` is the SPA fallback. Real files in the
  build (JS bundles, puzzles, icons) are always served directly; only missing
  paths fall through to `index.html`.
- `_headers` — four rules: `/_expo/static/*` gets
  `Cache-Control: public, max-age=31536000, immutable` (content-hashed
  bundles); `/sw.js` and `/manifest.webmanifest` get `Cache-Control: no-cache`
  (added with the PWA work — a stale service worker would pin installed
  clients to the previous deploy's caching rules/icons); and `/*` gets
  `X-Content-Type-Options: nosniff`.

These replace the old `apps/sudoku/netlify.toml`, which is gone. The gate
tests in `packages/sudoku-mvp-gate` assert all of the above.


## Known failure mode: poisoned immutable cache on a fresh asset (seen 2026-08-06)

For a brief window right after a deploy, an edge PoP can answer a brand-new
`/_expo/static/...` URL with the SPA HTML fallback (the asset has not propagated
yet). Our own `_headers` rule then stamps that WRONG response with
`Cache-Control: immutable, max-age=1y` — the headers apply by PATH, not by what
the response actually was. Result: the entry JS URL serves `text/html` from
cache for up to a year on that PoP, the app white-screens with a console error
("Refused to execute script ... MIME type ('text/html')"), and the deploy token
CANNOT purge (it lacks cache-purge permission).

Detection: `curl -I` alone can lie — the poisoned entry is per-variant, so test
with browser-like headers:
`curl -sI -H "Accept-Encoding: br, gzip" -H "User-Agent: Mozilla/5.0 Chrome" <entry.js URL>`
and require `content-type: application/javascript`. The post-deploy check MUST
do this against the custom domain, not just compare the index hash.

Recovery without purge permission: force a NEW content hash so index.html points
at a URL the race never touched — raise the last number of `expo.version` in
apps/sudoku/app.json (the release number, which changes bundle bytes), rebuild
with an empty bundler cache, redeploy. Metro doesn't notice a new number: with
the old pieces in `%TEMP%\metro-cache`, the file keeps its old number and its old
name (seen 2027-01-01). The `sudoku-release` skill always builds with an empty one.

ROOT CAUSE FOUND (2026-08-06, second occurrence): the poisoner is any request
for the NEW asset URL during the custom domain's propagation window — including
the deploy verification itself. While the domain still flaps between the old
and new deployments, a request for the new entry JS can route to the OLD
deployment, which answers with the SPA HTML fallback, and the immutable header
cements it. The first occurrence was self-inflicted by the post-deploy check.

Asking a site for the new build's files BEFORE the upload does the same (seen
2027-01-01, while comparing a build with production). Compare two `dist`
folders instead, never a `dist` with a site that doesn't serve it yet.

Prevention — the deploy verification MUST be two-phase:
1. Poll ONLY the index (cache-busted) until it serves the new entry hash for
   at least 5 consecutive checks ~15s apart. Never request the new asset URL
   in this phase.
2. Only then fetch the entry JS (browser-like Accept-Encoding + UA) and
   require application/javascript, then run the smoke test.
Recovery if poisoned anyway (third-party traffic during the window): bump
expo.version and redeploy — a fresh hash gets a URL the race never touched.


## Known failure mode 2: deploying an e2e-instrumented dist (seen 2026-08-06)

The local Playwright runner exports to `apps/sudoku/dist-e2e` and injects test settings into HTML. Keep this directory out of uploads. A matching entry hash alone cannot verify the HTML.

1. Use a fresh web export and run `node ../../scripts/verify-expo-public-env.mjs dist` from `apps/sudoku` with the same public settings used for the export. This checks the bundled configuration and scans all exported HTML for test flags.
2. Verify First Light, New Game and Daily Challenge on a fresh profile. Start Killer and check the dismissible first-use guidance. Settings → How to play must open the guide.
3. Retain the prior working build. Upload the reviewed export to staging, verify its custom domain using the two phases above and repeat the account checks. After Neil approves, deploy the identical files to production and verify again.
