$ErrorActionPreference='Stop'
$name='rw-topic-scheduler-test-'+[guid]::NewGuid().ToString('N').Substring(0,10)
$repo=Split-Path -Parent $PSScriptRoot
$pw='rw-local-synthetic-only-topic-tick'
docker run --pull never -d --network none --label rw.isolated=topic-scheduler -e POSTGRES_PASSWORD=$pw --name $name postgres:17-alpine | Out-Null
if($LASTEXITCODE){throw 'cannot start disposable PostgreSQL'}
try{
  $ready=$false
  for($i=0;$i -lt 35;$i++){
    docker exec $name pg_isready -h 127.0.0.1 -U postgres -q
    if(!$LASTEXITCODE){$ready=$true;break}
    Start-Sleep 1
  }
  if(!$ready){throw 'disposable PostgreSQL did not become ready'}
  $before=@'
create role anon;
create role authenticated;
create role service_role;
create schema extensions;
create extension pgcrypto with schema extensions;
create schema vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values ('rankingwiki_v2_topic_tick_hmac_v1',repeat('ac',32));
create schema net;
create table net.requests(url text,body jsonb,headers jsonb,timeout_milliseconds int);
create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds int) returns bigint language sql as $$ insert into net.requests values(url,body,headers,timeout_milliseconds) returning 1::bigint $$;
create schema cron;
create table cron.job(jobname text,schedule text,command text);
create function cron.schedule(name text, schedule text, command text) returns bigint language sql as $$ insert into cron.job values(name,schedule,command) returning 1::bigint $$;
'@
  $after=@'
do $$
declare now_at bigint := floor(extract(epoch from statement_timestamp()))::bigint; cmd text;
begin
 if has_function_privilege('anon','public.v2_claim_topic_tick_v1(bigint)','EXECUTE') or has_function_privilege('authenticated','public.v2_claim_topic_tick_v1(bigint)','EXECUTE') then raise exception 'unexpected access';end if;
 if has_schema_privilege('service_role','v2_topic_tick_private','usage') then raise exception 'private schema exposed';end if;
 if not has_function_privilege('service_role','public.v2_claim_topic_tick_v1(bigint)','EXECUTE') then raise exception 'issuer missing';end if;
 if public.v2_claim_topic_tick_v1(now_at-1000) or public.v2_claim_topic_tick_v1(now_at+1000) then raise exception 'expired/future accepted';end if;
 if not public.v2_claim_topic_tick_v1(now_at) then raise exception 'valid tick rejected';end if;
 if public.v2_claim_topic_tick_v1(now_at) then raise exception 'replayed tick accepted';end if;
 select command into strict cmd from cron.job where jobname='rankingwiki-v2-citizen-rebuild-v1' and schedule='*/5 * * * *';
 execute cmd;
 if (select count(*) from net.requests where url='https://ranking-rho-three.vercel.app/api/private/v2-topic-tick' and body='{}' and timeout_milliseconds=29000
 and headers::text not like '%'||repeat('ac',32)||'%' and headers->>'X-RankingWiki-Tick-Signature' ~ '^[a-f0-9]{64}$')<>1
 then raise exception 'wrong target, body or secret handling'; end if;
 insert into vault.decrypted_secrets values ('rankingwiki_v2_topic_tick_hmac_v1',repeat('bc',32));
 execute cmd;
 if (select count(*) from net.requests)<>1 then raise exception 'ambiguous key dispatched';end if;
end $$;
select 'PASS scheduler schedule, safe queue, ACL, duplicate and expired tick';
'@
  $parts=@($before, (Get-Content -Raw (Join-Path $repo 'ops/v2/install-topic-tick-disabled.sql')),(Get-Content -Raw (Join-Path $repo 'ops/v2/enable-topic-tick-after-approval.sql')),$after)
  $parts -join [Environment]::NewLine | docker exec -e PGPASSWORD=$pw -i $name psql -h 127.0.0.1 -U postgres -d postgres -Atq -v ON_ERROR_STOP=1
  if($LASTEXITCODE){throw 'isolated scheduler SQL failed'}
}finally{
 $isolation=docker inspect --format '{{.HostConfig.NetworkMode}}:{{index .Config.Labels "rw.isolated"}}' $name
 if($isolation -eq 'none:topic-scheduler'){docker rm -f $name | Out-Null}
}
