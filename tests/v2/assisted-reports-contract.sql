-- Run after topic-seed + candidate migration, disposable database only.
BEGIN;
SELECT set_config('rw.report.v',(SELECT p.published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.v2_submit_report('post',current_setting('rw.report.v')::uuid,'spam',''); RAISE EXCEPTION 'anon report accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ DECLARE r uuid; BEGIN
 r:=public.v2_submit_report('post',current_setting('rw.report.v')::uuid,'spam','fixture');
 ASSERT public.v2_submit_report('post',current_setting('rw.report.v')::uuid,'spam','fixture')=r;
 PERFORM set_config('rw.report.id',r::text,true);
 BEGIN PERFORM public.v2_report_queue(); RAISE EXCEPTION 'unauthorized queue'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_resolve_report(r,'hidden','fixture'); RAISE EXCEPTION 'unauthorized hide'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_my_question_suggestion(current_setting('rw.report.v')::uuid); RAISE EXCEPTION 'other author suggestion'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 BEGIN PERFORM public.v2_submit_report('post',current_setting('rw.report.v')::uuid,'spam',''); RAISE EXCEPTION 'self report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 ASSERT public.v2_get_public_post('author-a','games') IS NOT NULL;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_report_queue())=1;
 ASSERT public.v2_resolve_report(current_setting('rw.report.id')::uuid,'hidden','reviewed fixture');
 ASSERT public.v2_resolve_report(current_setting('rw.report.id')::uuid,'hidden','retry');
 ASSERT public.v2_get_public_post('author-a','games') IS NULL;
 ASSERT jsonb_array_length(public.v2_report_queue())=0;
END $$;
RESET ROLE;
DO $$ BEGIN ASSERT (SELECT count(*) FROM private.v2_reports WHERE state='hidden')=1; END $$;
ROLLBACK;
SELECT 'V2 REPORT CONTRACT PASS' AS result;
