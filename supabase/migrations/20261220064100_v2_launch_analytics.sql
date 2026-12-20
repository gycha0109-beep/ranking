BEGIN;

-- Independent, optional V2 launch analytics. No existing tables, grants,
-- reporting, users, or legacy measurement contracts are changed.
CREATE SCHEMA IF NOT EXISTS rw_v2_analytics;
REVOKE ALL ON SCHEMA rw_v2_analytics FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE rw_v2_analytics.events (
  visitor_hash text NOT NULL CHECK (visitor_hash ~ '^[[:xdigit:]]{64}$'),
  day date NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL CHECK (event IN ('visit','article_view','signup_requested','signup_confirmed','ranking_created','ranking_publish_requested','link_copied','civic_participation')),
  article text NOT NULL DEFAULT '' CHECK (article='' OR article ~ '^RW(00[1-9]|0[1-9][0-9]|[1-5][0-9]{2}|600)$'),
  channel text NOT NULL DEFAULT '' CHECK (channel IN ('','direct','google','naver','bing','threads','instagram','youtube','tiktok','community','other_referral')),
  CHECK (CASE WHEN event='visit' THEN channel<>'' ELSE channel='' END),
  CHECK (CASE WHEN event='article_view' THEN article<>'' WHEN event='link_copied' THEN TRUE ELSE article='' END),
  PRIMARY KEY (visitor_hash,day,event,article,channel)
);
-- Short-lived tombstones cover writes already in flight during withdrawal.
CREATE TABLE rw_v2_analytics.withdrawn (
  visitor_hash text PRIMARY KEY CHECK (visitor_hash ~ '^[a-f0-9]{64}$'),
  withdrawn_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE rw_v2_analytics.withdrawn ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE rw_v2_analytics.withdrawn FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX v2_launch_analytics_withdrawn_retention ON rw_v2_analytics.withdrawn(withdrawn_at);

CREATE INDEX v2_launch_analytics_retention ON rw_v2_analytics.events(recorded_at);
CREATE INDEX v2_launch_analytics_report_day ON rw_v2_analytics.events(day,event);
ALTER TABLE rw_v2_analytics.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE rw_v2_analytics.events FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.v2_launch_analytics_record_v1(p_visitor text,p_event text,p_article text,p_channel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('rw-v2-analytics:'||p_visitor,0));
  IF EXISTS(SELECT 1 FROM rw_v2_analytics.withdrawn WHERE visitor_hash=p_visitor) THEN RETURN FALSE; END IF;
  INSERT INTO rw_v2_analytics.events(visitor_hash,day,event,article,channel)
  VALUES(p_visitor,(pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date,p_event,COALESCE(p_article,''),COALESCE(p_channel,''))
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END
$$;

CREATE FUNCTION public.v2_launch_analytics_forget_v1(p_visitor text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('rw-v2-analytics:'||p_visitor,0));
  INSERT INTO rw_v2_analytics.withdrawn(visitor_hash) VALUES(p_visitor) ON CONFLICT DO NOTHING;
  DELETE FROM rw_v2_analytics.events WHERE visitor_hash=p_visitor;
END
$$;

-- Careful about percentages: this counts consented browsers with a recorded
-- visit, not accounts or unique people; counts are not paid/billed metrics.
CREATE FUNCTION public.v2_launch_analytics_report_v1(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
WITH eligible AS MATERIALIZED (
  SELECT visitor_hash, day, event, article, channel
  FROM rw_v2_analytics.events
  WHERE day >= (pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date
               - (LEAST(30,GREATEST(1,COALESCE(p_days,30)))-1)
    AND recorded_at >= pg_catalog.statement_timestamp() - interval '30 days'
), visitors AS (
  SELECT visitor_hash,count(DISTINCT day) AS visit_days
  FROM eligible WHERE event='visit' GROUP BY visitor_hash
), measured_events AS (
  SELECT event,count(DISTINCT e.visitor_hash) AS browsers
  FROM eligible e JOIN visitors v USING(visitor_hash)
  WHERE event<>'visit' GROUP BY event
), sources AS (
  SELECT channel,count(DISTINCT visitor_hash) AS browsers
  FROM eligible WHERE event='visit' GROUP BY channel
), popularity AS (
  SELECT article,count(DISTINCT visitor_hash) AS browsers,count(*) AS daily_reads
  FROM eligible WHERE event='article_view' GROUP BY article
  ORDER BY browsers DESC,daily_reads DESC,article LIMIT 50
)
SELECT pg_catalog.jsonb_build_object(
  'window_days',LEAST(30,GREATEST(1,COALESCE(p_days,30))),
  'visitors',(SELECT count(*) FROM visitors),
  'returning',(SELECT count(*) FROM visitors WHERE visit_days>=2),
  'channels',COALESCE((SELECT pg_catalog.jsonb_object_agg(channel,browsers) FROM sources),'{}'::jsonb),
  'conversions',COALESCE((SELECT pg_catalog.jsonb_object_agg(event,browsers) FROM measured_events),'{}'::jsonb),
  'popular',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(popularity) ORDER BY browsers DESC,daily_reads DESC,article) FROM popularity),'[]'::jsonb)
)
$$;

CREATE FUNCTION rw_v2_analytics.purge_v1()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  DELETE FROM rw_v2_analytics.events
   WHERE recorded_at < pg_catalog.statement_timestamp()-interval '29 days 23 hours';
  DELETE FROM rw_v2_analytics.withdrawn
   WHERE withdrawn_at < pg_catalog.statement_timestamp()-interval '30 days';
$$;

REVOKE ALL ON FUNCTION public.v2_launch_analytics_record_v1(text,text,text,text),
 public.v2_launch_analytics_forget_v1(text),public.v2_launch_analytics_report_v1(integer),
 rw_v2_analytics.purge_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.v2_launch_analytics_record_v1(text,text,text,text),
 public.v2_launch_analytics_forget_v1(text),public.v2_launch_analytics_report_v1(integer) TO service_role;

-- Reuse the operating Supabase pg_cron extension. A clean staging check must
-- demonstrate that this job can run under the migration owner, before opt-in.
SELECT cron.schedule('ranking-v2-launch-analytics-purge','5 * * * *',
  $job$SELECT rw_v2_analytics.purge_v1();$job$);

COMMIT;