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

-- Additional comment reporting, no automatic hiding, bounded reporter rate.
BEGIN;
SELECT set_config('rw.report.v',(SELECT p.published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ DECLARE c uuid; BEGIN
 c:=public.v2_create_comment(current_setting('rw.report.v')::uuid,'reportable fixture comment','report-comment-one');
 PERFORM set_config('rw.report.comment',c::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 BEGIN PERFORM public.v2_submit_report('comment',current_setting('rw.report.comment')::uuid,'abuse',''); RAISE EXCEPTION 'pending comment report accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN ASSERT public.v2_review_comment(current_setting('rw.report.comment')::uuid,'approved','fixture'); END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ DECLARE r uuid; BEGIN
 r:=public.v2_submit_report('comment',current_setting('rw.report.comment')::uuid,'abuse','fixture');
 ASSERT public.v2_submit_report('comment',current_setting('rw.report.comment')::uuid,'abuse','fixture')=r;
 PERFORM set_config('rw.report.comment_id',r::text,true);
 ASSERT jsonb_array_length(public.v2_list_comments(current_setting('rw.report.v')::uuid))=1;
END $$;
RESET ROLE;
INSERT INTO private.v2_comments(version_id,actor_id,request_key,body,state)
SELECT current_setting('rw.report.v')::uuid,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','rate-fixture-'||i,'rate fixture','approved' FROM generate_series(1,10) i;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c uuid; n integer:=0; BEGIN
 FOR c IN SELECT (x->>'id')::uuid FROM jsonb_array_elements(public.v2_list_comments(current_setting('rw.report.v')::uuid)) x WHERE x->>'body'='rate fixture' LOOP
  n:=n+1;
  IF n<=9 THEN PERFORM public.v2_submit_report('comment',c,'spam','fixture');
  ELSE
   BEGIN PERFORM public.v2_submit_report('comment',c,'spam','fixture'); RAISE EXCEPTION 'rate limit bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;
 END LOOP;
 ASSERT n=10;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_report_queue())=10;
 ASSERT public.v2_resolve_report(current_setting('rw.report.comment_id')::uuid,'hidden','fixture review');
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_list_comments(current_setting('rw.report.v')::uuid)) x WHERE x->>'id'=current_setting('rw.report.comment'));
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT state FROM private.v2_comments WHERE id=current_setting('rw.report.comment')::uuid)='hidden';
 ASSERT (SELECT count(*) FROM private.v2_reports)=10;
END $$;
ROLLBACK;
SELECT 'V2 COMMENT REPORT AND THROTTLE PASS' AS result;
