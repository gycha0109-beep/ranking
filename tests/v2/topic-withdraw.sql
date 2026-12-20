-- Verify actual worker output and withdraw/hide a contributor; disposable DB only.
BEGIN;
SELECT set_config('rw.test.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.test.post_d',(SELECT p.id::text FROM private.v2_posts p WHERE author_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'),true);
SELECT set_config('rw.test.old_hash',(SELECT input_hash FROM private.v2_topic_snapshots WHERE topic_id=current_setting('rw.test.topic')::uuid),true);
SELECT set_config('rw.test.old_result',(SELECT result::text FROM private.v2_topic_snapshots WHERE topic_id=current_setting('rw.test.topic')::uuid),true);
SET LOCAL ROLE anon;
DO $$
DECLARE j jsonb:=public.v2_get_topic(current_setting('rw.test.topic')::uuid);
BEGIN
 ASSERT j->>'state'='live';
 ASSERT (j->'ranking'->>'rankedAuthorCount')::integer=3;
 ASSERT j->'ranking'->'items'->0->>'id'='11111111-1111-4111-8111-111111111111';
 ASSERT (j->'ranking'->'items'->0->>'rank')::integer=1;
 ASSERT (j->'ranking'->'items'->1->>'rank')::integer=2;
 ASSERT jsonb_array_length(j->'posts')=3;
 ASSERT jsonb_array_length(public.v2_browse('RPG',24)->'posts')=4;
 ASSERT jsonb_array_length(public.v2_browse('RPG',24)->'topics')=2;
 ASSERT jsonb_array_length(public.v2_browse('not-found-fixture',24)->'posts')=0;
 ASSERT jsonb_array_length(public.v2_browse('not-found-fixture',24)->'topics')=0;
 ASSERT jsonb_array_length(public.v2_suggest_items('Game',10))=2;
 ASSERT jsonb_array_length(public.v2_suggest_items('Hidden',10))=0;
 ASSERT public.v2_topic_item_labels(current_setting('rw.test.topic')::uuid)->>'11111111-1111-4111-8111-111111111111'='Game A';
 ASSERT public.v2_get_public_post('author-a','games')->>'topic_id'=current_setting('rw.test.topic');
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
DO $$ BEGIN
 ASSERT public.v2_my_handle()='author-d';
 PERFORM public.v2_hide_post(current_setting('rw.test.post_d')::uuid);
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 ASSERT NOT public.v2_commit_topic_snapshot(current_setting('rw.test.topic')::uuid,current_setting('rw.test.old_hash'),current_setting('rw.test.old_result')::jsonb);
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE j jsonb:=public.v2_get_topic(current_setting('rw.test.topic')::uuid);
BEGIN
 ASSERT j->>'state'='updating';
 ASSERT j->>'ranking' IS NULL;
 ASSERT (j->>'memberCount')::integer=2;
 ASSERT jsonb_array_length(j->'posts')=2;
 ASSERT jsonb_array_length(public.v2_browse('RPG',24)->'posts')=3;
 ASSERT public.v2_get_public_post('author-d','games') IS NULL;
END $$;
RESET ROLE;
COMMIT;

-- Correction of a verified topic, with audit; rolled back to keep the subsequent worker fixture stable.
BEGIN;
SELECT set_config('rw.test.story_topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='story'),true);
SELECT set_config('rw.test.story_version',(SELECT version_id::text FROM private.v2_verified_questions WHERE topic_id=current_setting('rw.test.story_topic')::uuid),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT public.v2_revoke_question(current_setting('rw.test.story_version')::uuid,'review correction');
 ASSERT NOT public.v2_revoke_question(current_setting('rw.test.story_version')::uuid,'duplicate correction');
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT public.v2_get_topic(current_setting('rw.test.story_topic')::uuid) IS NULL;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.v2_question_review_events WHERE version_id=current_setting('rw.test.story_version')::uuid)=2;
END $$;
ROLLBACK;