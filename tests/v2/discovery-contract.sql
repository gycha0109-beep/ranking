BEGIN;
SELECT set_config('rw.disc.v',(SELECT published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SELECT set_config('rw.disc.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.disc.model','intfloat/multilingual-e5-small@614241f622f53c4eeff9890bdc4f31cfecc418b3',true);
INSERT INTO public.items(id,title,slug,item_type,status,moderation_status) VALUES
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','Other Game A','discovery-fixture-a','game','active','clean'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2','Other Game B','discovery-fixture-b','game','active','clean');
SET LOCAL ROLE anon;
DO $$
DECLARE i jsonb:=public.v2_get_item('11111111-1111-4111-8111-111111111111');
BEGIN
 ASSERT i->>'title'='Game A';
 ASSERT jsonb_array_length(i->'posts')=4;
 ASSERT jsonb_array_length(i->'topics')=1;
 ASSERT (i->'topics'->0->>'rank')::int=1;
 ASSERT public.v2_get_item('33333333-3333-4333-8333-333333333333') IS NULL;
 ASSERT jsonb_array_length(public.v2_related_posts(current_setting('rw.disc.v')::uuid))=3;
 BEGIN PERFORM public.v2_my_taste(); RAISE EXCEPTION 'anonymous taste'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_topic_prefill(current_setting('rw.disc.topic')::uuid); RAISE EXCEPTION 'anonymous prefill'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE t jsonb:=public.v2_my_taste(); f jsonb:=public.v2_topic_prefill(current_setting('rw.disc.topic')::uuid); p uuid; v uuid;
BEGIN
 ASSERT (t->>'topic_count')::int=1;
 ASSERT jsonb_array_length(t->'items')=2;
 ASSERT t->'items'->0->>'title'='Game B';
 ASSERT (t->'items'->0->>'first_places')::int=1;
 ASSERT f->'entries'->0->>'label'='Game A';
 ASSERT f->'entries'->1->>'label'='Game B';
 ASSERT jsonb_array_length(f->'entries')=2;
 p:=public.v2_create_post('other-games','discovery-test');
 PERFORM public.v2_save_draft(p,0,'Other role-playing titles','Test same meaning with different entries','','ko-KR','public','[{"item_id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1","label":"Other Game A"},{"item_id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2","label":"Other Game B"}]');
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.disc.other',v::text,true);
 PERFORM set_config('rw.disc.otherpost',p::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN ASSERT public.v2_review_publication(current_setting('rw.disc.other')::uuid,true)='approved'; END $$;
RESET ROLE;
UPDATE private.v2_embedding_models SET enabled=true WHERE model_key=current_setting('rw.disc.model');
INSERT INTO private.v2_version_embeddings(version_id,model_key,input_hash,embedding,query_embedding)
SELECT v,current_setting('rw.disc.model'),private.v2_embedding_hash(v),('[1,'||repeat('0,',382)||'0]')::extensions.vector,('[1,'||repeat('0,',382)||'0]')::extensions.vector
FROM unnest(ARRAY[current_setting('rw.disc.v')::uuid,current_setting('rw.disc.other')::uuid]) v;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_related_posts(current_setting('rw.disc.v')::uuid)) x WHERE x->>'version_id'=current_setting('rw.disc.other') AND x->>'reason'='semantic_candidate');
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_related_posts(current_setting('rw.disc.v')::uuid)) x WHERE x ? 'similarity' OR x ? 'author_id');
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 PERFORM public.v2_hide_post(current_setting('rw.disc.otherpost')::uuid);
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_related_posts(current_setting('rw.disc.v')::uuid)) x WHERE x->>'version_id'=current_setting('rw.disc.other'));
 PERFORM public.v2_select_topic_post(current_setting('rw.disc.topic')::uuid,NULL);
 ASSERT (public.v2_my_taste()->>'topic_count')::int=0;
 BEGIN PERFORM public.v2_topic_prefill(current_setting('rw.disc.topic')::uuid); RAISE EXCEPTION 'stale prefill'; EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'V2 DISCOVERY CONTRACT PASS' AS result;
