# V2 Docker load verification — 2026-12-13

Scope: disposable Supabase PostgreSQL 17.6 fixture on the home Docker host. No hosted database, production credentials or real customer records. Existing Postiz/MyeongHa containers untouched.

## Measured
- Synthetic seed: 10,004 public posts, 100,008 ranked entries, 102 topics. 10,000 new authors, 100 groups of 100 members and 10 canonical items per new post. Seed writes directly to fixture tables for scale; not a publication-throughput test.
- Original browse timed out at 15 seconds. Adding the published-version index alone reduced a single DB read to 10,630.895 ms. Set-based live visibility and bounded topic input construction reduced the equivalent query to 89.356 ms (same fixture, exact JSON equality to indexed original).
- pgbench 17.6: 8 connections, 4 threads, target 20 transactions/s, 12 seconds, anonymous browse RPC with limit 24. 234 completed, 0 failed, 0 skipped, actual 19.38/s, mean 120.541 ms, p95 188.515 ms, max 297.494 ms. Latency includes rate scheduling; database-only, not HTTP/browser, not a long-duration or mixed write test.
- Existing aggregate worker: 20 topics completed in 13.414 s before optimization; another 20-topic batch completed in 9.862 s after the index, both zero failures. Not a controlled identical-batch comparison or proof of production refresh SLA.
- No stale cache is introduced: browse computes current approval, item/proposal eligibility and account sanctions against the live DB; only selected display topics have input JSON/hashes calculated. Snapshot input format and public JSON preserved. Full local historical replay, exact old/new browse comparisons for 15 query/limit combinations, hidden-post and hidden-item cases, disabled feature gate, security catalog and Supabase security advisor passed.

## Reproduction
Use only the disposable replay project seeded by the existing topic fixture, before withdrawal. Run tests/v2/load-seed.sql against the exact disposable container (asserts four baseline posts/users); then run pgbench -n -c 8 -j 4 -R 20 -T 12 -L 2000 -l -f tests/v2/browse.pgbench inside its database container. Parse log latency in microseconds using nearest-rank p95. The regular replay includes browse-equivalence.sql without loading 10k rows.

## Remaining
- HTTP p95, mixed publish/read load, more diverse candidate and topic cardinalities, longer-duration testing, independent semantic validation and production restore still outstanding.
- Synthetic full custom-format archive was created (1,531,283 bytes) and copied out before disposing of the local test stack. Full restore to a second database in the same cluster failed because the restricted postgres role cannot assign supabase_admin ownership; no-owner/no-acl restore then failed on pg_cron database restriction and, when cron was excluded, managed Realtime function parameter privileges. No restore success claimed. Do not strip managed roles/ACLs or elevate the application role to force a pass. Next restore rehearsal must use a separately provisioned Supabase-compatible target with its managed schemas/roles/extensions initialized and the supported logical backup/restore procedure; independently validate data and permissions. No hosted backup or restore was executed.
