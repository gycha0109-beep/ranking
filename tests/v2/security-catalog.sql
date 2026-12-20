-- Catalog audit on the disposable schema only. No mutations.
SELECT n.nspname AS schema_name,c.relname AS relation,c.relrowsecurity AS rls,
 has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS anon_access,
 has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS authenticated_access
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='private' AND c.relname LIKE 'v2\_%' ESCAPE '\' AND c.relkind IN ('r','p')
ORDER BY c.relname;
SELECT n.nspname AS schema_name,p.proname,p.prosecdef AS definer,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anon_exec,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS auth_exec,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS service_exec,
 coalesce(array_to_string(p.proconfig,';'),'') AS config
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('private','public') AND p.proname LIKE 'v2\_%' ESCAPE '\'
ORDER BY n.nspname,p.proname;
DO $$
BEGIN
 ASSERT NOT EXISTS(
 SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='private' AND c.relname LIKE 'v2\_%' ESCAPE '\' AND c.relkind IN ('r','p')
 AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 ),'V2 private relation privilege violation';
 ASSERT NOT EXISTS(
 SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname IN ('private','public') AND p.proname LIKE 'v2\_%' ESCAPE '\' OR n.nspname='v2_starter')
 AND p.prosecdef AND NOT EXISTS(SELECT 1 FROM unnest(coalesce(p.proconfig,ARRAY[]::text[])) c WHERE c LIKE 'search_path=%')
 ),'V2 definer missing search_path';
END $$;
SELECT 'V2 SECURITY CATALOG PASS' AS result;

-- Fail closed when a new endpoint widens the anonymous or worker boundary.
DO $$
DECLARE
 anonymous_read text[]:=ARRAY['v2_browse','v2_community_counts','v2_declaration_available','v2_get_item','v2_get_public_post','v2_get_topic','v2_home_visuals','v2_list_author_posts','v2_list_comments','v2_related_posts','v2_starter_citizen_topic','v2_starter_get','v2_starter_list_comments','v2_starter_post_origin','v2_starter_reader_posts','v2_starter_recommendation_count','v2_starter_reference_related','v2_starter_search','v2_starter_topic_sources','v2_suggest_items','v2_topic_item_labels'];
 workers text[]:=ARRAY['v2_author_labels','v2_signup_nickname_taken','v2_claim_semantic_job','v2_claim_topic_tick_v1','v2_commit_topic_snapshot','v2_complete_semantic_job','v2_fail_semantic_job','v2_find_semantic_candidates','v2_get_topic_work','v2_launch_analytics_forget_v1','v2_launch_analytics_record_v1','v2_launch_analytics_report_v1','v2_pending_topics','v2_question_sources','v2_reconcile_semantic_jobs','v2_release_question_claim','v2_search_embedding','v2_store_question_suggestion'];
BEGIN
 ASSERT NOT EXISTS (
 SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='private' AND p.proname LIKE 'v2\_%' ESCAPE '\'
 AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
 ),'Private helper execution exposed';
 ASSERT NOT EXISTS (
 SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname LIKE 'v2\_%' ESCAPE '\'
 AND (has_function_privilege('anon',p.oid,'EXECUTE') <> (p.proname=ANY(anonymous_read))
 OR has_function_privilege('authenticated',p.oid,'EXECUTE') <> (NOT p.proname=ANY(workers))
 OR NOT has_function_privilege('service_role',p.oid,'EXECUTE'))
 ),'Unexpected public RPC grants';
 -- All fourteen starter RPC signatures must exist; only authenticated wrappers may write.
 ASSERT (
   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname LIKE 'v2\_starter\_%' ESCAPE '\'
   AND NOT p.prosecdef
   AND (p.oid IN (
     'public.v2_starter_get(text)'::regprocedure,'public.v2_starter_search(text,text,text,integer,integer)'::regprocedure,
     'public.v2_starter_reference_related(text)'::regprocedure,
     'public.v2_starter_reader_posts(text)'::regprocedure,'public.v2_starter_post_origin(uuid)'::regprocedure,
     'public.v2_starter_recommendation_count(text)'::regprocedure,'public.v2_starter_list_comments(text)'::regprocedure,'public.v2_starter_citizen_topic(text)'::regprocedure,'public.v2_starter_topic_sources(uuid)'::regprocedure
   ) AND p.provolatile = 's' OR p.oid IN ('public.v2_starter_create_post(text,text,text)'::regprocedure,
     'public.v2_starter_bookmarks(text,text,boolean,integer,integer)'::regprocedure,
     'public.v2_starter_recommendation(text,boolean)'::regprocedure,
     'public.v2_starter_actor_comments(text,text,text,text)'::regprocedure,
     'public.v2_starter_review_citizen_topic(text,text,uuid,text)'::regprocedure) AND p.provolatile = 'v')
 )=14 AND (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname LIKE 'v2\_starter\_%' ESCAPE '\')=14,
 'Starter RPC signature or volatility changed';
 ASSERT NOT EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='v2_starter'
   AND (has_function_privilege('anon',p.oid,'EXECUTE') <> (p.oid IN (
     'v2_starter.visible_reader_posts(text)'::regprocedure,'v2_starter.visible_origin(uuid)'::regprocedure,
     'v2_starter.recommendation_count(text)'::regprocedure,'v2_starter.visible_comments(text)'::regprocedure,'v2_starter.visible_citizen_topic(text)'::regprocedure,'v2_starter.visible_topic_sources(uuid)'::regprocedure
   )) OR has_function_privilege('authenticated',p.oid,'EXECUTE') <> (p.oid IN (
     'v2_starter.visible_reader_posts(text)'::regprocedure,'v2_starter.visible_origin(uuid)'::regprocedure,
     'v2_starter.recommendation_count(text)'::regprocedure,'v2_starter.visible_comments(text)'::regprocedure,'v2_starter.visible_citizen_topic(text)'::regprocedure,'v2_starter.visible_topic_sources(uuid)'::regprocedure,
     'v2_starter.create_from_article(text,text,text)'::regprocedure,
     'v2_starter.actor_bookmarks(text,text,boolean,integer,integer)'::regprocedure,
     'v2_starter.actor_recommendation(text,boolean)'::regprocedure,
     'v2_starter.actor_comments(text,text,text,text)'::regprocedure,
     'v2_starter.review_citizen_topic(text,text,uuid,text)'::regprocedure
   )))
 ),'Unexpected starter helper grants';
 ASSERT NOT has_schema_privilege('anon','v2_starter','CREATE') AND NOT has_schema_privilege('authenticated','v2_starter','CREATE'),
 'Untrusted role may create objects in the starter schema';
 ASSERT NOT has_schema_privilege('anon','public','CREATE') AND NOT has_schema_privilege('authenticated','public','CREATE')
 AND NOT has_schema_privilege('anon','private','CREATE') AND NOT has_schema_privilege('authenticated','private','CREATE'),
 'Untrusted role may create objects in a definer search path';
END $$;
SELECT 'V2 RPC BOUNDARY PASS' AS result;

-- Optional launch analytics must remain service RPC only when the migration is present.
DO $analytics$
BEGIN
 IF to_regnamespace('rw_v2_analytics') IS NOT NULL THEN
  ASSERT (
   SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='rw_v2_analytics' AND c.relname IN ('events','withdrawn')
   AND c.relkind='r' AND c.relrowsecurity
   AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   AND NOT has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  )=2, 'Launch analytics relation access is not server RPC-only';
  ASSERT (
   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.oid IN (
     'public.v2_launch_analytics_record_v1(text,text,text,text)'::regprocedure,
     'public.v2_launch_analytics_forget_v1(text)'::regprocedure,
     'public.v2_launch_analytics_report_v1(integer)'::regprocedure
   ) AND p.prosecdef
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
   AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND has_function_privilege('service_role',p.oid,'EXECUTE')
  )=3, 'Launch analytics RPC boundary changed';
 END IF;
END $analytics$;

DO $tick$
BEGIN
 IF to_regnamespace('v2_topic_tick_private') IS NOT NULL THEN
  ASSERT NOT has_schema_privilege('anon','v2_topic_tick_private','USAGE')
     AND NOT has_schema_privilege('authenticated','v2_topic_tick_private','USAGE')
     AND NOT has_schema_privilege('service_role','v2_topic_tick_private','USAGE'),
    'Topic scheduler private state is not isolated';
  ASSERT NOT has_function_privilege('anon','public.v2_claim_topic_tick_v1(bigint)','EXECUTE')
     AND NOT has_function_privilege('authenticated','public.v2_claim_topic_tick_v1(bigint)','EXECUTE')
     AND has_function_privilege('service_role','public.v2_claim_topic_tick_v1(bigint)','EXECUTE'),
    'Topic scheduler RPC boundary changed';
 END IF;
END $tick$;
