-- Run after fixture and migration. All data changes roll back.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
  BEGIN PERFORM public.v2_set_author_handle('author-a'); RAISE EXCEPTION 'expected disabled gate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE private.v2_feature_gate SET enabled=true;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE p uuid; v uuid; r integer; q uuid; e jsonb; result jsonb;
BEGIN
  ASSERT public.v2_set_author_handle('author-a')='author-a';
  p:=public.v2_create_post('games','create-a');
  ASSERT public.v2_create_post('games','create-a')=p;
  BEGIN PERFORM public.v2_create_post('different','create-a'); RAISE EXCEPTION 'expected idempotency error'; EXCEPTION WHEN unique_violation THEN NULL; END;
  ASSERT public.v2_get_public_post('author-a','games') IS NULL;
  ASSERT (public.v2_get_my_draft(p)->>'revision')::int=0;
  q:=public.v2_propose_item('Indie C','game','2026');
  e:=jsonb_build_array(jsonb_build_object('item_id','11111111-1111-4111-8111-111111111111','label','Game A'),jsonb_build_object('item_id','22222222-2222-4222-8222-222222222222','label','Game B'),jsonb_build_object('proposal_id',q,'label','Indie C'));
  r:=public.v2_save_draft(p,0,'Best RPGs','My favorite RPGs','Personal view','ko-KR','public',e);
  ASSERT r=1;
  BEGIN PERFORM public.v2_save_draft(p,0,'Stale','criteria','','ko-KR','public',e); RAISE EXCEPTION 'expected stale'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.v2_save_draft(p,1,'Duplicate','criteria','','ko-KR','public',jsonb_build_array(e->0,e->0)); RAISE EXCEPTION 'expected duplicate'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.v2_save_draft(p,1,'Hidden','criteria','','ko-KR','public',jsonb_build_array(jsonb_build_object('item_id','33333333-3333-4333-8333-333333333333','label','Hidden'))); RAISE EXCEPTION 'expected hidden rejection'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result:=public.v2_publish_post(p,1); v:=(result->>'version_id')::uuid;
  ASSERT result->>'decision'='pending';
  ASSERT public.v2_publish_post(p,1)=result;
  ASSERT public.v2_get_public_post('author-a','games') IS NULL;
  BEGIN PERFORM public.v2_review_publication(v,true); RAISE EXCEPTION 'expected authorization failure'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('rw.test.post',p::text,true);
  PERFORM set_config('rw.test.version',v::text,true);
  PERFORM set_config('rw.test.entries',e::text,true);
  BEGIN EXECUTE 'SELECT * FROM private.v2_posts'; RAISE EXCEPTION 'expected direct read denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE p uuid:=current_setting('rw.test.post')::uuid;
BEGIN
  PERFORM public.v2_set_author_handle('author-b');
  BEGIN PERFORM public.v2_get_my_draft(p); RAISE EXCEPTION 'expected other draft denial'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM public.v2_create_post('fork','fork-b',current_setting('rw.test.version')::uuid); RAISE EXCEPTION 'expected pending source denial'; EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$
BEGIN
  ASSERT jsonb_array_length(public.v2_list_pending_publications(30))=1;
  ASSERT public.v2_get_review_candidate(current_setting('rw.test.version')::uuid)->>'title'='Best RPGs';
  ASSERT public.v2_review_publication(current_setting('rw.test.version')::uuid,true)='approved';
  ASSERT public.v2_review_publication(current_setting('rw.test.version')::uuid,true)='approved';
  ASSERT jsonb_array_length(public.v2_list_pending_publications(30))=0;
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE j jsonb:=public.v2_get_public_post('author-a','games');
BEGIN
  ASSERT j->>'title'='Best RPGs';
  ASSERT jsonb_array_length(public.v2_list_author_posts('author-a'))=1;
  ASSERT jsonb_array_length(j->'entries')=3;
  ASSERT (j->'entries'->2->>'unresolved')::boolean;
  BEGIN PERFORM public.v2_get_my_draft(current_setting('rw.test.post')::uuid); RAISE EXCEPTION 'expected anonymous denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE p uuid;
BEGIN
  p:=public.v2_fork_post(current_setting('rw.test.post')::uuid,current_setting('rw.test.version')::uuid,'fork','fork-b');
  ASSERT jsonb_array_length(public.v2_list_my_posts())=1;
  ASSERT (public.v2_get_my_draft(p)->>'title')='Best RPGs';
  ASSERT jsonb_array_length(public.v2_get_my_draft(p)->'entries')=3;
  ASSERT public.v2_get_public_post('author-b','fork') IS NULL;
  ASSERT (public.v2_get_my_draft(p)->'entries'->2->>'proposal_id')<>(current_setting('rw.test.entries')::jsonb->2->>'proposal_id');
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE p uuid:=current_setting('rw.test.post')::uuid; v uuid; r int; e jsonb:=current_setting('rw.test.entries')::jsonb;
BEGIN
  r:=public.v2_save_draft(p,1,'Updated','criteria','','ko-KR','public',e);
  v:=(public.v2_publish_post(p,r)->>'version_id')::uuid;
  ASSERT v<>current_setting('rw.test.version')::uuid;
  ASSERT public.v2_get_public_post('author-a','games')->>'title'='Best RPGs';
  PERFORM set_config('rw.test.version2',v::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT public.v2_review_publication(current_setting('rw.test.version2')::uuid,true)='approved';
 ASSERT public.v2_get_public_post('author-a','games')->>'title'='Updated';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT title FROM private.v2_post_versions WHERE id=current_setting('rw.test.version')::uuid)='Best RPGs';
  ASSERT (SELECT count(*) FROM private.v2_outbox WHERE post_id=current_setting('rw.test.post')::uuid)=4;
  UPDATE public.items SET status='hidden' WHERE id='11111111-1111-4111-8111-111111111111';
  ASSERT public.v2_get_public_post('author-a','games') IS NULL;
  UPDATE public.items SET status='active' WHERE id='11111111-1111-4111-8111-111111111111';
END $$;
INSERT INTO public.user_sanctions(id,target_user_id,sanction_type,starts_at,ends_at) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','account_suspension',now(),now()+interval '1 day');
INSERT INTO public.user_sanction_states VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','active');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
  ASSERT public.v2_get_public_post('author-a','games') IS NULL;
  BEGIN PERFORM public.v2_create_post('other','other-key'); RAISE EXCEPTION 'expected suspension denial'; EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  PERFORM public.v2_hide_post(current_setting('rw.test.post')::uuid);
END $$;
RESET ROLE;
UPDATE public.user_sanction_states SET state='revoked';
DO $$ BEGIN
  ASSERT public.v2_get_public_post('author-a','games') IS NULL;
  ASSERT (SELECT lifecycle FROM private.v2_posts WHERE id=current_setting('rw.test.post')::uuid)='hidden';
  ASSERT (SELECT count(*) FROM private.v2_outbox WHERE post_id=current_setting('rw.test.post')::uuid)=5;
END $$;
ROLLBACK;
SELECT 'V2 STORAGE CONTRACT PASS' AS result;
