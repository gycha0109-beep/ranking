-- Real seeded authors, moderator, current topic and existing snapshots. Roll back all changes.
BEGIN;
SELECT set_config('rw.proposal.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.proposal.question',(SELECT question::text FROM private.v2_topics WHERE id=current_setting('rw.proposal.topic')::uuid),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE q uuid; p uuid; v uuid; orphan uuid;
BEGIN
 q:=public.v2_propose_item('Game A alternate name','game','same edition');
 orphan:=public.v2_propose_item('Private draft only','game','');
 p:=public.v2_create_post('proposal-test','proposal-test');
 ASSERT public.v2_save_draft(p,0,'Alias fixture','Overall preference','','ko-KR','public',
 jsonb_build_array(jsonb_build_object('proposal_id',q,'label','Game A alternate name'),jsonb_build_object('item_id','22222222-2222-4222-8222-222222222222','label','Game B')))=1;
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.proposal.id',q::text,true);
 PERFORM set_config('rw.proposal.orphan',orphan::text,true);
 PERFORM set_config('rw.proposal.post',p::text,true);
 PERFORM set_config('rw.proposal.version',v::text,true);
 BEGIN PERFORM public.v2_item_proposal_queue(); RAISE EXCEPTION 'ordinary user queue access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_review_item_proposal(q,'resolved','11111111-1111-4111-8111-111111111111','same item'); RAISE EXCEPTION 'ordinary user review'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$
DECLARE q uuid:=current_setting('rw.proposal.id')::uuid; v uuid:=current_setting('rw.proposal.version')::uuid;
BEGIN
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_item_proposal_queue()) x WHERE x->>'id'=q::text);
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_item_proposal_queue()) x WHERE x->>'id'=current_setting('rw.proposal.orphan'));
 BEGIN PERFORM public.v2_review_item_proposal(current_setting('rw.proposal.orphan')::uuid,'rejected',NULL,'not public'); RAISE EXCEPTION 'private proposal reviewed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.v2_review_item_proposal(q,'resolved','33333333-3333-4333-8333-333333333333','hidden'); RAISE EXCEPTION 'hidden item accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 ASSERT public.v2_review_publication(v,true)='approved';
 ASSERT public.v2_confirm_question(v,current_setting('rw.proposal.question')::jsonb)=current_setting('rw.proposal.topic')::uuid;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
SELECT public.v2_select_topic_post(current_setting('rw.proposal.topic')::uuid,current_setting('rw.proposal.post')::uuid);
RESET ROLE;
SELECT set_config('rw.proposal.hash',private.v2_topic_input_hash(private.v2_topic_input(current_setting('rw.proposal.topic')::uuid)),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$
DECLARE q uuid:=current_setting('rw.proposal.id')::uuid;
BEGIN
 ASSERT public.v2_review_item_proposal(q,'resolved','11111111-1111-4111-8111-111111111111','same item and edition')='resolved';
 ASSERT public.v2_review_item_proposal(q,'resolved','11111111-1111-4111-8111-111111111111','same item and edition')='resolved';
 BEGIN PERFORM public.v2_review_item_proposal(q,'resolved','22222222-2222-4222-8222-222222222222','different'); RAISE EXCEPTION 'review overwritten'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_item_proposal_queue()) x WHERE x->>'id'=q::text);
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.v2_item_proposal_reviews WHERE proposal_id=current_setting('rw.proposal.id')::uuid)=1;
 ASSERT private.v2_topic_input_hash(private.v2_topic_input(current_setting('rw.proposal.topic')::uuid))<>current_setting('rw.proposal.hash');
 ASSERT EXISTS(SELECT 1 FROM private.v2_current_topic_members(current_setting('rw.proposal.topic')::uuid) m
 WHERE m.post_id=current_setting('rw.proposal.post')::uuid AND m.selected AND jsonb_array_length(m.item_ids)=2);
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT public.v2_get_public_post('author-a','proposal-test')->'entries'->0->>'item_id'='11111111-1111-4111-8111-111111111111';
 ASSERT public.v2_get_topic(current_setting('rw.proposal.topic')::uuid)->>'state'='updating';
 ASSERT public.v2_get_topic(current_setting('rw.proposal.topic')::uuid)->'ranking'='null'::jsonb;
 BEGIN PERFORM public.v2_item_proposal_queue(); RAISE EXCEPTION 'anon review queue'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE q uuid; p uuid; v uuid;
BEGIN
 q:=public.v2_propose_item('Misleading item','game','');
 p:=public.v2_create_post('rejection-test','rejection-test');
 PERFORM public.v2_save_draft(p,0,'Rejection fixture','Overall preference','','ko-KR','public',
 jsonb_build_array(jsonb_build_object('proposal_id',q,'label','Misleading item'),jsonb_build_object('item_id','22222222-2222-4222-8222-222222222222','label','Game B')));
 v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
 PERFORM set_config('rw.reject.id',q::text,true);
 PERFORM set_config('rw.reject.version',v::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 ASSERT public.v2_review_publication(current_setting('rw.reject.version')::uuid,true)='approved';
 ASSERT public.v2_review_item_proposal(current_setting('rw.reject.id')::uuid,'rejected',NULL,'Not a valid item')='rejected';
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT public.v2_get_public_post('author-b','rejection-test') IS NULL;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_browse('Rejection fixture',24)->'posts') x WHERE x->>'slug'='rejection-test');
END $$;
ROLLBACK;
SELECT 'V2 PROPOSAL REVIEW PASS' AS result;
