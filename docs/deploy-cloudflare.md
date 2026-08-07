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
3. **Delete the two old Netlify sites afterwards.** They still serve stale
   builds on these domains until DNS points at Pages, and keeping them around
   invites confusion.

## Deploying

From the repo root:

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

> **Account id trap.** `C:\Utils\cursor\tigertech-io\infra\cf.env` holds a
> `CLOUDFLARE_ACCOUNT_ID` for the **Tiger Tech** account; both sudoku Pages
> projects live in **CYNNIX Inc.**
> (`2e917780b2539b13956c38c3bc7ba802`). Using the file's id verbatim fails
> with "The Pages project ... does not exist". Take only the API token from
> that file (it reaches both accounts) and set the account id explicitly.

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
at a URL the race never touched — bump `expo.version` in apps/sudoku/app.json
(a legitimate release marker that changes bundle bytes), rebuild, redeploy.

ROOT CAUSE FOUND (2026-08-06, second occurrence): the poisoner is any request
for the NEW asset URL during the custom domain's propagation window — including
the deploy verification itself. While the domain still flaps between the old
and new deployments, a request for the new entry JS can route to the OLD
deployment, which answers with the SPA HTML fallback, and the immutable header
cements it. The first occurrence was self-inflicted by the post-deploy check.

Prevention — the deploy verification MUST be two-phase:
1. Poll ONLY the index (cache-busted) until it serves the new entry hash for
   at least 5 consecutive checks ~15s apart. Never request the new asset URL
   in this phase.
2. Only then fetch the entry JS (browser-like Accept-Encoding + UA) and
   require application/javascript, then run the smoke test.
Recovery if poisoned anyway (third-party traffic during the window): bump
expo.version and redeploy — a fresh hash gets a URL the race never touched.


## Known failure mode 2: deploying an e2e-instrumented dist (seen 2026-08-06)

Running the Playwright e2e suite REBUILDS apps/sudoku/dist through
e2e/start-server.mjs, which injects `__E2E_EXPO_PUBLIC_*` globals into every
exported HTML file. The JS entry hash is IDENTICAL to a clean build of the
same source (the instrumentation is HTML-only), so a hash comparison or a
JS-bundle probe will happily pass on the poisoned artifact. Deploying it
shipped test instrumentation to staging — and because the onboarding gate
treats those globals as "this is a test run", the first-launch intro was
silently suppressed for every real visitor.

Rules:
1. NEVER deploy a dist that an e2e run may have touched. Always `rm -rf dist`
   and export fresh AFTER the last e2e run, immediately before deploying.
2. The pre-deploy check MUST scan EVERY .html file in dist for
   `__E2E_EXPO_PUBLIC` (not just index.html, and not just the JS bundle).
3. Post-deploy, the smoke must positively assert the intro appears for a fresh
   profile (introShown), not merely that the menu is reachable — the menu
   being reachable is exactly what the suppressed state looks like.
