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

## 2026-12-25 release verification checkpoint

- Existing production Vercel remains available at `https://ranking-rho-three.vercel.app`; Supabase production contains 600 documents and 3,704 candidate entries. Do not remove or overwrite its project or accounts.
- Production Supabase nickname guard exists. Analytics schema does not yet exist; the optional additive analytics migration and isolated SQL test passed in the loopback-only staging database (deduplication, grants, withdrawal, aggregation, retention). No production analytics records or changes have been made.
- Cloudflare authenticated account verified; intended Worker is `rankingwiki` only. Ads and affiliate links remain off pending actual account approval and real partner links.
- Local real Auth/mail fixture was missing the latest nickname migration. It was applied only to the loopback disposable database, and signup, duplicate nickname rejection, unconfirmed refusal, local email verification, real login/logout, public search, protected bookmark/recommendation, ranking create/reorder/publication request and reviewer approval for publication/comment all passed in a real browser and disposable database.
- Remote read-only preview must block mutations/auth and private routes, disable indexing, use the existing public content, and pass runtime resource checks before opening the live service.

- Read-only Worker deployment succeeded: `https://rankingwiki.gycha0109.workers.dev`, version `9ad79dc0-dd64-408e-977b-95ba44bdb511`. Actual public home/login/article/search/share/robots/sitemap responses were HTTP 200; POST and credential-bearing preview requests 404; HTML noindex and no-store. Dedicated KV created for rankingwiki only. Bundle 2,754.62 KiB compressed, 3,850 asset files.
- Account dashboard confirms Free plan ($0), 100,000 daily requests and 10 ms CPU per invocation. Actual preview CPU exceeded that target (first aggregate p50 118.691 ms, p99 149.379 ms; warmed observation still exceeded 10 ms). Keep read-only preview until profiling/optimization passes. Do not upgrade paid plan or change production auth/scheduler until verified.
- Existing GitHub integration connected `gycha0109-beep/ranking` to `rankingwiki` main; builds explicitly disabled pending optimized code and settings. Existing Vercel live URL and Supabase authentication redirect configuration are unchanged. Reuse the dedicated KV ID `478f30e2f656407ca60bf4cc07472322` on next deploy.
- Direct tail profiling on the deployed read-only version (milliseconds of CPU): home 133; login 25/23; article RW001 193/187; search 37/14; share PNG 326/476. Despite successful HTTP responses, these are not acceptable sustained Free usage. Static serving and dynamic import/API optimization are now separate isolated workstreams.
