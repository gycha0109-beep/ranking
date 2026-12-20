-- Requires full-schema-prestate.sql and benchmark input/suggestion set_config in the same transaction.
UPDATE private.v2_feature_gate SET enabled=true;
SELECT set_config('rw.test.provider','gemini-3.5-flash-lite@question-extract-v1',true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE p uuid; v uuid; case_data jsonb:=current_setting('rw.test.case')::jsonb; e jsonb;
BEGIN
 PERFORM public.v2_set_author_handle('author-a');
 p:=public.v2_create_post('ai-question','ai-question');
 e:='[{"item_id":"11111111-1111-4111-8111-111111111111","label":"Game A"},{"item_id":"22222222-2222-4222-8222-222222222222","label":"Game B"}]';
 PERFORM public.v2_save_draft(p,0,case_data->>'title',case_data->>'criteria','','ko-KR','public',e);
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.test.version',v::text,true);
 PERFORM set_config('rw.test.post',p::text,true);
 BEGIN PERFORM public.v2_question_sources(current_setting('rw.test.provider')); RAISE EXCEPTION 'unauthorized source'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_get_question_review(v); RAISE EXCEPTION 'unauthorized reviewer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT public.v2_review_publication(current_setting('rw.test.version')::uuid,true)='approved';
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM public.v2_question_sources(current_setting('rw.test.provider')))=0;
END $$;
RESET ROLE;
UPDATE private.v2_question_providers SET enabled=true WHERE provider=current_setting('rw.test.provider');
SET LOCAL ROLE service_role;
DO $$
DECLARE j jsonb; v uuid:=current_setting('rw.test.version')::uuid; s jsonb:=current_setting('rw.test.suggestion')::jsonb; provider text:=current_setting('rw.test.provider');
BEGIN
 SELECT x INTO j FROM public.v2_question_sources(provider) x;
 ASSERT j->>'version_id'=v::text;
 ASSERT (SELECT count(*) FROM public.v2_question_sources(provider))=0;
 ASSERT NOT public.v2_store_question_suggestion(v,provider,j->>'input_hash',gen_random_uuid(),s);
 BEGIN
  PERFORM public.v2_store_question_suggestion(v,provider,j->>'input_hash',(j->>'lease_token')::uuid,jsonb_set(s,'{evidence,subject}','"not found in source"'));
  RAISE EXCEPTION 'accepted fabricated evidence';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.v2_store_question_suggestion(v,provider,j->>'input_hash',(j->>'lease_token')::uuid,jsonb_set(s,'{question,verified}','true'));
  RAISE EXCEPTION 'accepted model verified flag';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 ASSERT public.v2_store_question_suggestion(v,provider,j->>'input_hash',(j->>'lease_token')::uuid,s);
 ASSERT NOT public.v2_store_question_suggestion(v,provider,j->>'input_hash',(j->>'lease_token')::uuid,s);
 ASSERT (SELECT count(*) FROM public.v2_question_sources(provider))=0;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$
DECLARE j jsonb:=public.v2_get_question_review(current_setting('rw.test.version')::uuid);
BEGIN
 ASSERT j->>'topic_id' IS NULL;
 ASSERT j->'suggestions'->0->'suggestion'=current_setting('rw.test.suggestion')::jsonb;
 BEGIN
  PERFORM public.v2_confirm_question(current_setting('rw.test.version')::uuid,j->'suggestions'->0->'suggestion'->'question');
  RAISE EXCEPTION 'unknown constraints permitted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
UPDATE private.v2_author_question_policy SET enabled=true;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ DECLARE j jsonb; BEGIN
 j:=public.v2_my_question_suggestion(current_setting('rw.test.version')::uuid);
 ASSERT j->>'state'='suggested';
 ASSERT j->'suggestion'=current_setting('rw.test.suggestion')::jsonb;
 BEGIN PERFORM public.v2_declare_question(current_setting('rw.test.version')::uuid,j->'suggestion'->'question'); RAISE EXCEPTION 'unknown accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.v2_question_review_queue(); RAISE EXCEPTION 'unauthorized queue'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 BEGIN PERFORM public.v2_my_question_suggestion(current_setting('rw.test.version')::uuid); RAISE EXCEPTION 'other owner accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_question_review_queue())=1;
 ASSERT (public.v2_question_review_queue()->0->>'has_suggestion')::boolean;
END $$;
RESET ROLE;
UPDATE private.v2_question_providers SET enabled=false WHERE provider=current_setting('rw.test.provider');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN ASSERT public.v2_my_question_suggestion(current_setting('rw.test.version')::uuid)->>'state'='pending'; END $$;
RESET ROLE;
UPDATE private.v2_question_providers SET enabled=true WHERE provider=current_setting('rw.test.provider');
UPDATE private.v2_semantic_suggestions SET input_hash='stale' WHERE version_id=current_setting('rw.test.version')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN ASSERT public.v2_my_question_suggestion(current_setting('rw.test.version')::uuid)->>'state'='pending'; END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.v2_semantic_suggestions)=1;
 ASSERT (SELECT count(*) FROM private.v2_verified_questions)=0;
 ASSERT (SELECT count(*) FROM private.v2_topics)=0;
END $$;
ROLLBACK;
SELECT 'V2 QUESTION CONTRACT PASS (actual saved model output)' AS result;
