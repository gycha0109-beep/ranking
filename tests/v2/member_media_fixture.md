# Member image isolated contract verification

Never apply these test fixtures to a connected or production Supabase database. The SQL fixture creates synthetic profiles, roles, storage metadata and a broad permissive storage policy on purpose to prove the restrictive bucket policy still blocks direct access. PostgreSQL 18 was used on loopback (55461), with a new disposable cluster. No actual Supabase storage bucket or deployed service was contacted.

Run from the repository root with an empty **new** PostgreSQL cluster:

```powershell
$root = Join-Path $env:TEMP ('rankingwiki-media-' + [guid]::NewGuid())
initdb -D $root --auth=trust --encoding=UTF8 --locale=C
pg_ctl -D $root -l (Join-Path $root 'postgres.log') -o '-p 55461 -h 127.0.0.1' -w start
$env:PGSSLMODE = 'disable'
$u = $env:USERNAME
psql -h 127.0.0.1 -p 55461 -U $u -d postgres -v ON_ERROR_STOP=1 -f tests/v2/member_media_fixture.sql -c 'SET check_function_bodies=off' -f supabase/migrations/20261212143538_v2_personal_ranking_storage.sql -c 'SET check_function_bodies=on' -f supabase/migrations/20261229131738_v2_member_media.sql -f supabase/migrations/20261229132748_v2_member_public_covers.sql -f supabase/migrations/20261229133628_v2_member_media_limits_cleanup.sql -f tests/v2/member_media_contract.sql
pg_ctl -D $root -w stop
node scripts/verify-v2-member-media.mjs
```

The original V2 migration is loaded after the synthetic prerequisites. Function-body checking is disabled for the historical baseline only because the fixture does not recreate unrelated later features; re-enabled for the new migration. The SQL transaction tests actual PostgreSQL role grants, draft/revision linkage, publication transitions, old-version isolation, review visibility, owner authorization, restrictive bucket policy, deletion and account cascade. The browser/backend mock separately checks valid WebP (lossy RGB, alpha and lossless), size, dimensions, media validation, same-origin/auth, idempotent retry, access before storage read, and cleanup. This is not an end-to-end actual Supabase Storage test; enable only after an isolated Supabase staging migration and binary storage smoke are verified.

## Activation and cleanup

`RW_V2_MEMBER_MEDIA=0` is the default. The private bucket and RPC migration must be applied before flag activation, under a separate deployment approval. The API receives canonical WebP (1 MiB, maximum 1600 pixels per side); identifiers are random immutable client UUIDs. Explicit owner deletion is permitted only for an unattached object. Superseded versions retain media for version integrity but are not anonymously readable. On account deletion, metadata is removed and object UUIDs are queued privately for service-role cleanup. The GC queue RPCs are deliberately not scheduled and no live deletion or cost is authorized here; operations must process it through the storage API, not direct SQL deletion of storage records.

Quota: 64 MiB per author and 700 MiB global, including pending reservations, ready data, deletions and queued GC; same-project untracked objects also count. Approved unlisted images are available to an opaque direct-link visitor but are not projected into public browse lists. Cleanup is explicit: unreferenced reservations idle 24 hours; ready images unused for 7 days; interrupted deletions after 10 minutes. All saved drafts and immutable versions are excluded.

The maintenance script is read-only by default; after a separately approved cleanup, use the exact existing project reference with `--apply` and `RW_V2_MEDIA_CLEANUP_CONFIRMED=1`. No new schedule is created. The existing authenticated topic-maintenance tick, only when media is enabled and there is spare time, can lease one stale object plus one account-GC object in a narrow hourly window; cleanup errors do not affect the topic result.

## Production activation checkpoint (not run by this fixture)

Use approved existing QA login on candidate deployment with flag=1 after schema/bucket readback; upload a tiny synthetic WebP and verify object count/bytes increase by one, owner fetch returns exact WebP, guest/other member cannot fetch pending, malformed input denied, idempotent replay does not create second object, owner can remove unattached object and read becomes 404. Then attach to synthetic draft, publish, verify pending remains private; use an existing authorized moderator (no role changes) to see photos and approve, verify public/unlisted detail, public-only cover projection, and hide revocation. If authorized review session unavailable, do not claim this live step complete. Do not create paid project or export secrets. Validate organization usage after smoke; flag-off rollback is immediate and preserves data. Empty-only guarded schema reversal is documented in docs/v2/member_media_rollback_empty.sql; never run it if any media/category metadata exists.
