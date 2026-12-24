# RankingWiki Cloudflare migration ? pre-release

Baseline: main at 81a1ab44edebb06ea2a0e49c972bd38b92811fed. The migration keeps the existing Next.js commands, Vercel deployment, Supabase data, and V2 content. Do not deploy the local test fixture or connect it to live data.

## Local validation

- `npm ci` with the checked-in lockfile, then `node scripts/verify-v2-cloudflare-preview.mjs`. It builds using vinext and runs a loopback-only mock Supabase read API and the built Worker.
- The fixture verifies the home, login page (not an authenticated session), 3 representative database-shaped articles, public browse API, preview noindex, legacy-route exclusion and generated PNG.
- `npm run deploy:vinext -- --dry-run --skip-build` validates deployment configuration without making remote changes.
- The KV adapter supplies persistent invalidation storage; this does not add a shared full-page cache. Keep authenticated responses private, and retest cache boundaries with real accounts.
- Static public V2 media and compiled assets can bypass the Worker. Existing image assets are served unoptimized (no paid Images binding).
- The existing Next build and actual Supabase login, write, moderation, aggregation, and edge CPU/size limits must pass before cutover. Local mock timings are not measurements of Cloudflare billing CPU.

## Release gates

1. Authenticate the Cloudflare CLI for the intended existing account; the connector account was readable, but local cf reported not logged in.
2. Create a dedicated KV namespace for RankingWiki only (or let cf provision it), and supply the public URL, public Supabase URL and anon key at build time, as well as Worker bindings. Use only the existing appropriate database and never commit or print keys. Supply SUPABASE_SERVICE_ROLE_KEY as a Worker secret. Analytics stays disabled unless specifically configured; its secret is required only when enabled.
3. Use an isolated backend for preview, with RW_DEPLOYMENT_ENV=preview and indexing disabled. Confirm real auth and data flows before switching the canonical URL. No test fixture should be uploaded to a public Worker.
4. The existing signed topic scheduler is intentionally disabled on Cloudflare pending adaptation of its Vercel-only host contract and DB schedule. Do not duplicate schedules or relax authentication.
5. After the authenticated, isolated release test, coordinate the final HTTPS canonical origin, auth callback allowlist, search engine registration, and scheduler. Set RW_DEPLOYMENT_ENV=production only in the approved production deployment; keep the existing Vercel deployment until the Cloudflare cutover is verified.

The default Cloudflare configuration leaves V2 publication, indexing, analytics, and scheduling disabled. The fixture must remain local. No live deployment, production DB changes or paid resources have been created by this branch.
