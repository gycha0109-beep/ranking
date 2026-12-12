-- Append to full-schema-prestate.sql; COMMIT is only for disposable replay fixture.
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','d@fixture.invalid','{"display_name":"Author D"}');
UPDATE private.v2_feature_gate SET enabled=true;
SELECT set_config('rw.test.q','{"subject":"RPG game","intent":"overall preference","direction":"higher","method":"subjective","candidates":"open","limits":{"scope":{"kind":"any"},"platform":{"kind":"any"},"market":{"kind":"any"},"budget":{"kind":"any"},"period":{"kind":"any"},"edition":{"kind":"any"}}}',true);
SELECT set_config('rw.test.e','[{"item_id":"11111111-1111-4111-8111-111111111111","label":"Game A"},{"item_id":"22222222-2222-4222-8222-222222222222","label":"Game B"}]',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE u text; h text; p uuid; v uuid; e jsonb:=current_setting('rw.test.e')::jsonb; q jsonb:=current_setting('rw.test.q')::jsonb;
BEGIN
 FOREACH u IN ARRAY ARRAY['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','dddddddd-dddd-4ddd-8ddd-dddddddddddd'] LOOP
  h:='author-'||left(u,1);
  PERFORM set_config('request.jwt.claim.sub',u,true);
  PERFORM public.v2_set_author_handle(h);
  p:=public.v2_create_post('games',h);
  PERFORM public.v2_save_draft(p,0,'Favorite RPG games','Any platform, era, edition, market, budget and scope. Open candidates, overall personal preference.','', 'ko-KR','public',CASE WHEN left(u,1)='b' THEN jsonb_build_array(e->1,e->0) ELSE e END);
  v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
  PERFORM set_config('rw.test.post_'||left(u,1),p::text,true);
  PERFORM set_config('rw.test.version_'||left(u,1),v::text,true);
  BEGIN PERFORM public.v2_confirm_question(v,q); RAISE EXCEPTION 'unauthorized approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
 p:=public.v2_create_post('story','story');
 PERFORM public.v2_save_draft(p,0,'RPG stories','Rank by story only','','ko-KR','public',e);
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.test.story',v::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$
DECLARE v uuid; t uuid; q jsonb:=current_setting('rw.test.q')::jsonb; u text;
BEGIN
 FOREACH u IN ARRAY ARRAY['a','b','d'] LOOP
  v:=current_setting('rw.test.version_'||u)::uuid;
  ASSERT public.v2_review_publication(v,true)='approved';
  IF u='a' THEN
   BEGIN PERFORM public.v2_confirm_question(v,jsonb_set(q,'{limits,period}','{"kind":"unknown"}')); RAISE EXCEPTION 'accepted unknown'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   t:=public.v2_confirm_question(v,q);
   ASSERT public.v2_confirm_question(v,q)=t;
   PERFORM set_config('rw.test.topic',t::text,true);
  ELSE
   ASSERT public.v2_confirm_question(v,jsonb_set(q,'{subject}','"RPG GAME"'))=t;
  END IF;
 END LOOP;
 v:=current_setting('rw.test.story')::uuid;
 ASSERT public.v2_review_publication(v,true)='approved';
 ASSERT public.v2_confirm_question(v,jsonb_set(q,'{intent}','"story"'))<>t;
 BEGIN PERFORM public.v2_confirm_question(v,q); RAISE EXCEPTION 'rewrote verified question'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
DO $$
DECLARE u text; t uuid:=current_setting('rw.test.topic')::uuid;
BEGIN
 FOREACH u IN ARRAY ARRAY['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','dddddddd-dddd-4ddd-8ddd-dddddddddddd'] LOOP
  PERFORM set_config('request.jwt.claim.sub',u,true);
  PERFORM public.v2_select_topic_post(t,current_setting('rw.test.post_'||left(u,1))::uuid);
 END LOOP;
 BEGIN PERFORM public.v2_select_topic_post(t,current_setting('rw.test.post_a')::uuid); RAISE EXCEPTION 'selected other author'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_get_topic_work(t); RAISE EXCEPTION 'worker permission leak'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE j jsonb:=public.v2_get_topic(current_setting('rw.test.topic')::uuid);
BEGIN
 ASSERT j->>'state'='updating';
 ASSERT (j->>'memberCount')::integer=3;
 ASSERT jsonb_array_length(j->'relatedTopicIds')=1;
 ASSERT j->>'ranking' IS NULL;
 ASSERT NOT (j::text LIKE '%authorId%');
END $$;
RESET ROLE;
COMMIT;
