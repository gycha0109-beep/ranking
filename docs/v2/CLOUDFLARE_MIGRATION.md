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
## Free-tier article and share acceleration (isolated candidate)

Workers Free permits only 10ms CPU per HTTP invocation. Successful HTTP status is not sufficient; a temporary rollover allowance can mask CPU overages. Remote preview metrics before optimization measured warmed article render about 187-193ms and share image render about 326-476ms. The isolated snapshot candidate is opt-in with `RW_CF_ARTICLE_SNAPSHOTS=1`.

1. Build the exact release with the intended canonical origin, publication/index flags, and public anonymous Supabase configuration. Do not use a fixture or test credentials for a production build.
2. Start the built app on a loopback-only renderer using the same settings. Set `RW_SNAPSHOT_RENDER_ORIGIN` to that local origin and run `node scripts/capture-cloudflare-article-snapshots.mjs` to capture all 600 approved editorial article pages and 1200x630 share images (or pass explicit lowercase RW IDs for an isolated test). It reads only the public database RPC, verifies live publication both before and after capture, and stores artifacts inside the exact Worker build output with their matching digest, canonical site, DB origin, and release mode.
3. Stop the renderer. Inspect the actual files and rerun the built preview. The generated artifacts are intentionally not committed to Git and must travel with the same compiled assets; do not run a new build after capture. Deploy this output only after authorization and isolated verification.
4. The Worker always checks current publication via the public RPC before serving an anonymous snapshot. Withdrawal returns 404, upstream failure returns 503, changed content falls back to current rendering, and unknown/disabled/other-origin snapshots never activate. Direct access to snapshot storage is denied; authenticated, RSC, query-bearing, and mutation requests stay on the live handler. Responses are private/no-store to avoid cross-user caching or hiding withdrawals.
5. `node tests/v2-cloudflare-article-snapshot.test.mjs` verifies policy boundaries. `node scripts/verify-v2-cloudflare-preview.mjs` performs an actual Worker build, captures 3 representative local fixture pages and PNGs, restarts the built app, verifies snapshot hits and direct storage denial, then simulates withdrawal. The fixture-generated files must never be deployed. Remote warmed CPU profile and full authenticated regression remain launch gates.

- Actual 3-article optimized read-only revision `62281bed-66e5-43e5-8ddd-c46155340f0d` served real published RW001/249/600 article HTML and PNG with snapshot hits, noindex/private no-store, raw asset path and write guard 404. Measured actual route CPU (article/share) 4/2, 2/2, 4/1 ms versus previous ~187-193/326-476ms. All six pass 10ms. Need exact integrated build and 600 real snapshots, plus dynamic public/member/login API optimization and regression before cutover.

### Parallel capture and CI secret isolation

The capture command uses three concurrent article jobs by default; `RW_SNAPSHOT_CONCURRENCY=1` through `4` are supported. Only HTTP 429 and 5xx responses are retried (at most three total attempts, with bounded backoff). Other failures and publication digest mismatches abort the batch. All successful files are staged outside the deployable assets directory, each manifest is written last, and the completed batch replaces the old directory only after every capture has settled. A failed batch is never published. `node tests/v2-cloudflare-snapshot-capture.test.mjs` verifies the concurrency bounds, retries, publication change failure, unavailable-record exclusion, and preservation of the previously complete batch.

The build output stores the Supabase service role binding as a secret descriptor, not a value. For prebuilt CI deployment, the public-only loopback renderer needs the real public database URL and public anonymous key. If the local preview requires a value for the configured secret binding, provide the public anonymous key only in that renderer process environment as a nonprivileged substitute; do not export a substitute to the build/deploy shell or configure it on the remote Worker. Current cf CLI prebuilt uploads preserve existing stored secret bindings. Verify the production Worker has the correct preexisting secret before cutover; do not upload a local fixture.

- Integrated dynamic-module refactor passed actual local browser/Supabase auth, duplicate nickname, verification mail, login/logout, protected ranking/bookmark/recommendation/comment/moderator regressions. Existing production Brevo custom SMTP is enabled; no actual external mail sent by this isolation run.
- Integrated preview deployed `ebbcd050-2df5-4058-bef0-6fe9bd7c7af3`. Public snapshot routes remain 1–3 ms CPU. Vinext full server HTML startup and API dispatch still exceeded 10ms (home 156–387, login 14–135, starter API 11–133, browse 14–248, sitemap 136). Next isolated work: safe static public shells and framework-independent public dispatch preserving actual publication and auth boundaries. Keep production unchanged until reverified.
