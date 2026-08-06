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

> **Production trap — run `pnpm deploy:web` from the `main` branch.** The
> script passes no `--branch` flag, so wrangler infers the branch from git,
> and Cloudflare files any non-main branch as a **preview** deployment:
> the command "succeeds" but `sudoku.cynnix.com` does not update. The stage
> script pins `--branch=stage` explicitly; the production script relies on
> your checkout. Until `--branch=main` is added to `deploy:web` (and asserted
> by the epic11 gate test), check your branch before deploying production.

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
