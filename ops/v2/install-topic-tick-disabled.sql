-- Manual post-approval installation only. No cron job, secret, or contact on installation.
-- Existing shared schemas, legacy cron jobs and production rows remain untouched.
begin;
create schema v2_topic_tick_private;
revoke all on schema v2_topic_tick_private from public, anon, authenticated, service_role;
create table v2_topic_tick_private.slots(slot bigint primary key);
revoke all on table v2_topic_tick_private.slots from public, anon, authenticated, service_role;

create function public.v2_claim_topic_tick_v1(p_at bigint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare now_at bigint := floor(extract(epoch from statement_timestamp()))::bigint;
begin
  if p_at is null or p_at>now_at+15 or p_at<now_at-90 then return false; end if;
  insert into v2_topic_tick_private.slots(slot) values(p_at/300) on conflict do nothing;
  if not found then return false; end if;
  delete from v2_topic_tick_private.slots where slot < (now_at/300)-288;
  return true;
end $$;
revoke all on function public.v2_claim_topic_tick_v1(bigint) from public, anon, authenticated, service_role;
grant execute on function public.v2_claim_topic_tick_v1(bigint) to service_role;
commit;
