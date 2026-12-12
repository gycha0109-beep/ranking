-- Disposable seeded topic fixture; all changes roll back.
BEGIN;
SELECT set_config('rw.auto.v',(SELECT published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SELECT set_config('rw.auto.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.auto.q',(SELECT question::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT NOT public.v2_declaration_available();
 BEGIN PERFORM public.v2_compare_taste('author-a'); RAISE EXCEPTION 'anonymous compare'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 ASSERT public.v2_compare_taste('author-a')->>'state'='unavailable';
 ASSERT public.v2_set_taste_consent(true);
 ASSERT public.v2_compare_taste('author-a')->>'state'='unavailable';
 BEGIN PERFORM public.v2_declare_question(current_setting('rw.auto.v')::uuid,current_setting('rw.auto.q')::jsonb); RAISE EXCEPTION 'disabled declaration'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE private.v2_author_question_policy SET enabled=true;
INSERT INTO public.items(id,title,slug,item_type,status,moderation_status) VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3','Game C','auto-fixture-c','game','active','clean');
SET LOCAL ROLE authenticated;
DO $$
DECLARE u text; p uuid; v uuid; e jsonb; q jsonb:=current_setting('rw.auto.q')::jsonb;
BEGIN
 FOREACH u IN ARRAY ARRAY['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'] LOOP
 PERFORM set_config('request.jwt.claim.sub',u,true);
 ASSERT public.v2_set_taste_consent(true);
 IF left(u,1)='b' THEN
  BEGIN PERFORM public.v2_declare_question(current_setting('rw.auto.v')::uuid,q); RAISE EXCEPTION 'declared other author'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END IF;
 FOR n IN 1..2 LOOP
 e:='[{"item_id":"11111111-1111-4111-8111-111111111111","label":"Game A"},{"item_id":"22222222-2222-4222-8222-222222222222","label":"Game B"},{"item_id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3","label":"Game C"}]';
 IF left(u,1)='b' AND n=2 THEN e:=jsonb_build_array(e->2,e->1,e->0); END IF;
 p:=public.v2_create_post('auto-'||n,'auto-'||n);
 PERFORM public.v2_save_draft(p,0,'Explicit taste fixture','Declared subjective open question, unrestricted in all six fields','','ko-KR','public',e);
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.auto.'||left(u,1)||n,v::text,true);
 PERFORM set_config('rw.auto.p'||left(u,1)||n,p::text,true);
 BEGIN PERFORM public.v2_declare_question(v,q); RAISE EXCEPTION 'pending declaration'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ DECLARE k text; BEGIN
 FOREACH k IN ARRAY ARRAY['a1','a2','b1','b2'] LOOP
 ASSERT public.v2_review_publication(current_setting('rw.auto.'||k)::uuid,true)='approved';
 END LOOP;
END $$;
DO $$
DECLARE u text; t uuid; q jsonb; v uuid;
BEGIN
 FOREACH u IN ARRAY ARRAY['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'] LOOP
 PERFORM set_config('request.jwt.claim.sub',u,true);
 FOR n IN 1..2 LOOP
 q:=jsonb_set(current_setting('rw.auto.q')::jsonb,'{intent}',to_jsonb('fixture preference '||n));
 v:=current_setting('rw.auto.'||left(u,1)||n)::uuid;
 BEGIN PERFORM public.v2_declare_question(v,jsonb_set(q,'{limits,period}','{"kind":"unknown"}')); RAISE EXCEPTION 'unknown allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 t:=public.v2_declare_question(v,q);
 ASSERT public.v2_declare_question(v,q)=t;
 IF left(u,1)='a' THEN PERFORM set_config('rw.auto.t'||n,t::text,true); ELSE ASSERT t=current_setting('rw.auto.t'||n)::uuid; END IF;
 PERFORM public.v2_select_topic_post(t,current_setting('rw.auto.p'||left(u,1)||n)::uuid);
 END LOOP;
 END LOOP;
END $$;
DO $$ DECLARE j jsonb:=public.v2_compare_taste('author-a'); BEGIN
 ASSERT j->>'state'='comparable';
 ASSERT (j->>'topics')::int=2;
 ASSERT (j->>'pairs')::int=6;
 ASSERT (j->>'agreement_percent')::numeric=50;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN ASSERT NOT public.v2_set_taste_consent(false); END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN ASSERT public.v2_compare_taste('author-a')->>'state'='unavailable'; END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN ASSERT public.v2_revoke_question(current_setting('rw.auto.b2')::uuid,'fixture correction'); END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 BEGIN PERFORM public.v2_declare_question(current_setting('rw.auto.b2')::uuid,jsonb_set(current_setting('rw.auto.q')::jsonb,'{intent}','"fixture preference 2"')); RAISE EXCEPTION 'revoked declaration allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.v2_author_question_declarations)=4;
 ASSERT (SELECT count(*) FROM private.v2_question_review_events WHERE reason='explicit author declaration')=4;
 ASSERT NOT EXISTS(SELECT 1 FROM private.v2_verified_questions WHERE version_id=current_setting('rw.auto.b2')::uuid);
END $$;
ROLLBACK;
SELECT 'V2 DECLARATION AND TASTE CONTRACT PASS' AS result;
