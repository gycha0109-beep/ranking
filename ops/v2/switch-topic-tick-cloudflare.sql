-- Switch the single existing job only after verified Cloudflare runtime and approved cutover.
-- After retiring Vercel, recover the Cloudflare version with the same active scheduler settings;
-- if necessary, pause only this single job until Cloudflare is restored. Never target a deleted Vercel project.
-- Requires already enabled pg_cron, pg_net, pgcrypto (extensions) and Supabase Vault.
-- Before running, verify the existing 64-lowercase-hex Job key in the Vault secret
-- named rankingwiki_v2_topic_tick_hmac_v1 has been copied securely to RW_V2_TOPIC_SCHEDULE_SECRET in
-- the rankingwiki Cloudflare runtime secret only. No credential literal belongs in SQL, shells, or logs.
-- This records only a signed timestamp in the pg_net queue, never the Vault key.
BEGIN;
DO $guard$ BEGIN
 IF (select count(*) from cron.job where jobname='rankingwiki-v2-citizen-rebuild-v1' and active and command like '%https://ranking-rho-three.vercel.app%') <> 1 THEN RAISE EXCEPTION 'existing Vercel schedule not found'; END IF;
 IF (select count(*) from vault.decrypted_secrets where name='rankingwiki_v2_topic_tick_hmac_v1' and decrypted_secret ~ '^[a-f0-9]{64}$') <> 1 THEN RAISE EXCEPTION 'existing scheduler key not ready'; END IF;
END $guard$;
select cron.alter_job((select jobid from cron.job where jobname='rankingwiki-v2-citizen-rebuild-v1' and active and command like '%https://ranking-rho-three.vercel.app%'),command := $job$
  with current_tick as (
    select floor(extract(epoch from statement_timestamp()))::bigint::text as seconds
  ),
  source_key as (
    select decrypted_secret from vault.decrypted_secrets
    where name='rankingwiki_v2_topic_tick_hmac_v1' and decrypted_secret ~ '^[a-f0-9]{64}$'
  )
  select net.http_post(
    url:='https://rankingwiki.gycha0109.workers.dev/api/private/v2-topic-tick',
    body:='{}'::jsonb,
    headers:=pg_catalog.jsonb_build_object(
      'Content-Type','application/json',
      'X-RankingWiki-Tick-At',current_tick.seconds,
      'X-RankingWiki-Tick-Signature',
      pg_catalog.encode(extensions.hmac(
        pg_catalog.convert_to('rankingwiki:v2:topic-tick:v1'||chr(10)||'https://rankingwiki.gycha0109.workers.dev'||chr(10)||current_tick.seconds,'UTF8'),
        pg_catalog.decode(source_key.decrypted_secret,'hex'),'sha256'),'hex')
    ), timeout_milliseconds:=29000
  )
  from current_tick cross join source_key
  where (select count(*) from source_key)=1;
$job$);
COMMIT;
