-- Run inside the seeded disposable topic fixture, before withdrawal. All interactions roll back.
BEGIN;
SELECT set_config('rw.social.version',(SELECT p.published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SELECT set_config('rw.social.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.social.rank',(SELECT public.v2_get_topic(id)->'ranking' FROM private.v2_topics WHERE question->>'intent'='overall preference')::text,true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT (public.v2_community_counts(current_setting('rw.social.version')::uuid)->>'likes')::int=0;
 BEGIN PERFORM public.v2_set_interaction(current_setting('rw.social.version')::uuid,'like',true); RAISE EXCEPTION 'anon allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE v uuid:=current_setting('rw.social.version')::uuid; c uuid;
BEGIN
 ASSERT public.v2_set_interaction(v,'like',true);
 ASSERT public.v2_set_interaction(v,'like',true);
 ASSERT public.v2_set_interaction(v,'save',true);
 ASSERT (public.v2_community_state(v)->>'liked')::boolean;
 ASSERT (public.v2_community_counts(v)->>'likes')::int=1;
 ASSERT public.v2_set_follow('author-a',true);
 ASSERT public.v2_set_follow('author-a',true);
 ASSERT (public.v2_follow_state('author-a')->>'following')::boolean;
 ASSERT jsonb_array_length(public.v2_community_feed('saved'))=1;
 ASSERT jsonb_array_length(public.v2_community_feed('following'))=2;
 ASSERT jsonb_array_length(public.v2_community_feed('recommended'))>=1;
 ASSERT public.v2_community_feed('recommended')->0->>'reason'='followed_author';
 c:=public.v2_create_comment(v,'Fixture comment','comment-one');
 ASSERT public.v2_create_comment(v,'Fixture comment','comment-one')=c;
 ASSERT jsonb_array_length(public.v2_list_comments(v))=0;
 ASSERT public.v2_my_comments(v)->0->>'state'='pending';
 ASSERT jsonb_array_length(public.v2_notifications())=0;
 BEGIN PERFORM public.v2_review_comment(c,'approved','unauthorized'); RAISE EXCEPTION 'moderator bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE 'select * from private.v2_comments'; RAISE EXCEPTION 'direct read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('rw.social.comment',c::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_comment_queue())=1;
 ASSERT public.v2_review_comment(current_setting('rw.social.comment')::uuid,'approved','fixture review');
 ASSERT public.v2_review_comment(current_setting('rw.social.comment')::uuid,'approved','fixture review');
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_list_comments(current_setting('rw.social.version')::uuid))=1;
 ASSERT (public.v2_community_counts(current_setting('rw.social.version')::uuid)->>'comments')::int=1;
 ASSERT public.v2_get_topic(current_setting('rw.social.topic')::uuid)->'ranking'=current_setting('rw.social.rank')::jsonb;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_notifications())=2;
 ASSERT public.v2_read_notifications()=2;
 ASSERT public.v2_read_notifications()=0;
 ASSERT NOT public.v2_delete_comment(current_setting('rw.social.comment')::uuid);
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 ASSERT public.v2_delete_comment(current_setting('rw.social.comment')::uuid);
 ASSERT NOT public.v2_set_interaction(current_setting('rw.social.version')::uuid,'like',false);
 ASSERT NOT public.v2_set_follow('author-a',false);
 ASSERT jsonb_array_length(public.v2_list_comments(current_setting('rw.social.version')::uuid))=0;
 ASSERT jsonb_array_length(public.v2_community_feed('following'))=0;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_notifications())=0;
 PERFORM public.v2_hide_post((SELECT (public.v2_get_public_post('author-a','games')->>'id')::uuid));
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_community_feed('saved'))=0;
 ASSERT public.v2_community_counts(current_setting('rw.social.version')::uuid) IS NULL;
END $$;
ROLLBACK;
SELECT 'V2 COMMUNITY CONTRACT PASS' AS result;
