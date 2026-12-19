-- Disposable test database only; everything in this fixture rolls back.
BEGIN;
DO $$
BEGIN
 IF NOT has_function_privilege('service_role','public.v2_launch_analytics_report_v1(integer)','EXECUTE')
   OR has_function_privilege('anon','public.v2_launch_analytics_record_v1(text,text,text,text)','EXECUTE')
   OR has_function_privilege('authenticated','public.v2_launch_analytics_report_v1(integer)','EXECUTE')
   OR has_table_privilege('service_role','rw_v2_analytics.events','SELECT')
   OR has_schema_privilege('anon','rw_v2_analytics','USAGE')
 THEN RAISE EXCEPTION 'analytics grants exceed contract'; END IF;
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE a text:=repeat('a',64); b text:=repeat('b',64); report jsonb;
BEGIN
 IF NOT public.v2_launch_analytics_record_v1(a,'visit',NULL,'threads')
   OR public.v2_launch_analytics_record_v1(a,'visit',NULL,'threads') THEN RAISE EXCEPTION 'visitor deduplication'; END IF;
 PERFORM public.v2_launch_analytics_record_v1(b,'visit',NULL,'google');
 PERFORM public.v2_launch_analytics_record_v1(a,'article_view','RW001',NULL);
 PERFORM public.v2_launch_analytics_record_v1(a,'signup_requested',NULL,NULL);
 PERFORM public.v2_launch_analytics_record_v1(a,'signup_confirmed',NULL,NULL);
 PERFORM public.v2_launch_analytics_record_v1(a,'ranking_created',NULL,NULL);
 PERFORM public.v2_launch_analytics_record_v1(a,'link_copied','RW001',NULL);
 PERFORM public.v2_launch_analytics_record_v1(b,'civic_participation',NULL,NULL);
 BEGIN
  PERFORM public.v2_launch_analytics_record_v1(b,'article_view','test@example.com',NULL);
  RAISE EXCEPTION 'accepted private field';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 report:=public.v2_launch_analytics_report_v1(7);
 IF report->>'visitors'<>'2'
   OR report->'channels'->>'threads'<>'1'
   OR report->'conversions'->>'civic_participation'<>'1'
   OR report->'conversions'->>'signup_confirmed'<>'1'
   OR report->'popular'->0->>'article'<>'RW001'
 THEN RAISE EXCEPTION 'bad aggregation: %',report; END IF;
 IF report::text LIKE '%'||a||'%' THEN RAISE EXCEPTION 'raw pseudonym leaked'; END IF;
END $$;
RESET ROLE;

INSERT INTO rw_v2_analytics.events(visitor_hash,day,recorded_at,event,article,channel)
VALUES (repeat('a',64),(statement_timestamp() AT TIME ZONE 'UTC')::date-1,now()-interval '1 day','visit','','direct'),
       (repeat('e',64),(statement_timestamp() AT TIME ZONE 'UTC')::date-31,now()-interval '31 days','visit','','direct');
DO $$
BEGIN
 IF public.v2_launch_analytics_report_v1(30)->>'returning'<>'1' THEN RAISE EXCEPTION 'repeat-day reporting'; END IF;
 PERFORM rw_v2_analytics.purge_v1();
 IF EXISTS (SELECT 1 FROM rw_v2_analytics.events WHERE visitor_hash=repeat('e',64)) THEN RAISE EXCEPTION 'retention failed'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
BEGIN
 PERFORM public.v2_launch_analytics_forget_v1(repeat('a',64));
 IF public.v2_launch_analytics_record_v1(repeat('a',64),'visit',NULL,'direct') THEN RAISE EXCEPTION 'withdrawn visitor accepted'; END IF;
 IF public.v2_launch_analytics_report_v1(30)->>'visitors'<>'1' THEN RAISE EXCEPTION 'withdrawal not removed from aggregate'; END IF;
END $$;
RESET ROLE;
ROLLBACK;