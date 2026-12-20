-- Requires full-schema-prestate.sql in the same transaction. Synthetic only.
UPDATE private.v2_feature_gate SET enabled=true;
SELECT set_config('rw.test.model','intfloat/multilingual-e5-small@614241f622f53c4eeff9890bdc4f31cfecc418b3',true);
SELECT set_config('rw.test.vec','[1,'||repeat('0,',382)||'0]',true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE p uuid; v uuid; e jsonb;
BEGIN
  PERFORM public.v2_set_author_handle('author-a');
  p:=public.v2_create_post('rpg-one','rpg-one');
  e:='[{"item_id":"11111111-1111-4111-8111-111111111111","label":"Game A"},{"item_id":"22222222-2222-4222-8222-222222222222","label":"Game B"}]';
  PERFORM public.v2_save_draft(p,0,'Favorite RPG','All-time personal preference','','ko-KR','public',e);
  v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
  PERFORM set_config('rw.test.post_a',p::text,true);
  PERFORM set_config('rw.test.version_a',v::text,true);
  p:=public.v2_create_post('unlisted','unlisted');
  PERFORM public.v2_save_draft(p,0,'Private link','Not searchable','','ko-KR','unlisted',e);
  v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
  PERFORM set_config('rw.test.unlisted',v::text,true);
  BEGIN PERFORM public.v2_reconcile_semantic_jobs(current_setting('rw.test.model')); RAISE EXCEPTION 'expected denied'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE p uuid; v uuid; e jsonb;
BEGIN
  PERFORM public.v2_set_author_handle('author-b');
  e:='[{"item_id":"22222222-2222-4222-8222-222222222222","label":"Game B"},{"item_id":"11111111-1111-4111-8111-111111111111","label":"Game A"}]';
  p:=public.v2_create_post('rpg-two','rpg-two');
  PERFORM public.v2_save_draft(p,0,'Best role-playing games','Personal favorites','','ko-KR','public',e);
  v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
  PERFORM set_config('rw.test.post_b',p::text,true);
  PERFORM set_config('rw.test.version_b',v::text,true);
  p:=public.v2_create_post('pending','pending');
  PERFORM public.v2_save_draft(p,0,'Pending post','Pending review','','ko-KR','public',e);
  PERFORM public.v2_publish_post(p,1);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
  ASSERT public.v2_review_publication(current_setting('rw.test.version_a')::uuid,true)='approved';
  ASSERT public.v2_review_publication(current_setting('rw.test.version_b')::uuid,true)='approved';
  ASSERT public.v2_review_publication(current_setting('rw.test.unlisted')::uuid,true)='approved';
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
  ASSERT public.v2_reconcile_semantic_jobs(current_setting('rw.test.model'))=0;
  ASSERT public.v2_claim_semantic_job(current_setting('rw.test.model')) IS NULL;
END $$;
RESET ROLE;
UPDATE private.v2_embedding_models SET enabled=true WHERE model_key=current_setting('rw.test.model');
SET LOCAL ROLE service_role;
DO $$
DECLARE j jsonb; m text:=current_setting('rw.test.model'); v extensions.vector:=current_setting('rw.test.vec')::extensions.vector;
BEGIN
  ASSERT public.v2_reconcile_semantic_jobs(m)=2;
  ASSERT public.v2_reconcile_semantic_jobs(m)=0;
  j:=public.v2_claim_semantic_job(m);
  ASSERT j IS NOT NULL;
  ASSERT j->>'version_id' IN (current_setting('rw.test.version_a'),current_setting('rw.test.version_b'));
  ASSERT NOT public.v2_complete_semantic_job((j->>'id')::uuid,gen_random_uuid(),v,v);
  BEGIN
    PERFORM public.v2_complete_semantic_job((j->>'id')::uuid,(j->>'lease_token')::uuid,'[1,0]'::extensions.vector,v);
    RAISE EXCEPTION 'expected dimension rejection';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT public.v2_complete_semantic_job((j->>'id')::uuid,(j->>'lease_token')::uuid,v,v);
  ASSERT NOT public.v2_complete_semantic_job((j->>'id')::uuid,(j->>'lease_token')::uuid,v,v);
  j:=public.v2_claim_semantic_job(m);
  ASSERT j IS NOT NULL;
  ASSERT public.v2_fail_semantic_job((j->>'id')::uuid,(j->>'lease_token')::uuid,'temporary_failure');
  ASSERT public.v2_claim_semantic_job(m) IS NULL;
  PERFORM set_config('rw.test.retry_job',j->>'id',true);
END $$;
RESET ROLE;
UPDATE private.v2_semantic_jobs SET available_at=now() WHERE id=current_setting('rw.test.retry_job')::uuid;
SET LOCAL ROLE service_role;
DO $$
DECLARE j jsonb; m text:=current_setting('rw.test.model'); v extensions.vector:=current_setting('rw.test.vec')::extensions.vector;
BEGIN
  j:=public.v2_claim_semantic_job(m);
  ASSERT j->>'id'=current_setting('rw.test.retry_job');
  ASSERT (j->>'attempts')::int=2;
  ASSERT public.v2_complete_semantic_job((j->>'id')::uuid,(j->>'lease_token')::uuid,v,v);
  ASSERT (SELECT count(*) FROM public.v2_find_semantic_candidates(current_setting('rw.test.version_a')::uuid,m))=1;
  ASSERT (SELECT similarity FROM public.v2_find_semantic_candidates(current_setting('rw.test.version_a')::uuid,m))>0.9999;
  ASSERT (SELECT count(*) FROM public.v2_find_semantic_candidates(current_setting('rw.test.unlisted')::uuid,m))=0;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
  PERFORM public.v2_hide_post(current_setting('rw.test.post_b')::uuid);
  BEGIN PERFORM public.v2_claim_semantic_job(current_setting('rw.test.model')); RAISE EXCEPTION 'expected denied'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.v2_find_semantic_candidates(current_setting('rw.test.version_a')::uuid,current_setting('rw.test.model')))=0;
  PERFORM public.v2_reconcile_semantic_jobs(current_setting('rw.test.model'));
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM private.v2_version_embeddings)=1;
  ASSERT NOT EXISTS(SELECT 1 FROM private.v2_semantic_suggestions);
  ASSERT (SELECT state FROM private.v2_semantic_jobs WHERE version_id=current_setting('rw.test.version_b')::uuid)='cancelled';
END $$;
ROLLBACK;
SELECT 'V2 SEMANTIC CONTRACT PASS' AS result;
