-- Run only against isolated database with existing V2 schema and synthetic fixture.
BEGIN;
INSERT INTO public.profiles(id) VALUES('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
INSERT INTO private.v2_author_profiles(user_id,handle) VALUES('00000000-0000-4000-8000-000000000001','media-writer'),('00000000-0000-4000-8000-000000000002','media-reviewer'),('00000000-0000-4000-8000-000000000003','media-other');
UPDATE private.v2_feature_gate SET enabled=true;
INSERT INTO public.items(id,status,moderation_status) VALUES('00000000-0000-4000-8000-000000000010','active','clean'),('00000000-0000-4000-8000-000000000011','active','clean');
SET ROLE service_role;
SELECT public.v2_media_reserve('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020',repeat('a',64),100,10,10);
SELECT public.v2_media_commit('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020',repeat('a',64));
SELECT public.v2_media_reserve('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021',repeat('b',64),101,11,11);
SELECT public.v2_media_commit('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021',repeat('b',64));
SELECT public.v2_media_reserve('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000022',repeat('c',64),100,10,10);
SELECT public.v2_media_commit('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000022',repeat('c',64));
DO $$BEGIN
 IF public.v2_media_reserve('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020',repeat('a',64),100,10,10)<>'ready' THEN RAISE EXCEPTION 'reserve retry failed'; END IF;
 BEGIN PERFORM public.v2_media_reserve('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000020',repeat('a',64),100,10,10); RAISE EXCEPTION 'cross-owner reserve allowed'; EXCEPTION WHEN unique_violation THEN NULL; END;
END$$;
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name) VALUES('rankingwiki-member-media','fixture.webp');
SET ROLE anon;
DO $$BEGIN
 IF public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'private media exposed'; END IF;
 IF EXISTS(SELECT FROM storage.objects WHERE bucket_id='rankingwiki-member-media') THEN RAISE EXCEPTION 'private bucket policy exposed'; END IF;
END$$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$BEGIN
 IF NOT public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'owner not allowed'; END IF;
 BEGIN PERFORM public.v2_media_reserve('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000023',repeat('c',64),100,10,10); RAISE EXCEPTION 'client reserve allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
SELECT public.v2_create_post('test-media','media-idempotency',NULL) AS post_id \gset
SELECT set_config('fixture.post',:'post_id',false);
DO $$BEGIN
 BEGIN PERFORM public.v2_save_draft_media(current_setting('fixture.post')::uuid,0,'x','x','','ko-KR','private','[]','00000000-0000-4000-8000-000000000022','[]',''); RAISE EXCEPTION 'foreign image attached'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (public.v2_get_my_draft(current_setting('fixture.post')::uuid)->>'revision')::integer<>0 THEN RAISE EXCEPTION 'failed attach modified draft'; END IF;
END$$;
SELECT public.v2_save_draft_media(:'post_id',0,'media test','criteria','body','ko-KR','public','[{"item_id":"00000000-0000-4000-8000-000000000010","label":"A"},{"item_id":"00000000-0000-4000-8000-000000000011","label":"B"}]','00000000-0000-4000-8000-000000000020','[null,"00000000-0000-4000-8000-000000000021"]','food') AS revision \gset
SELECT public.v2_get_my_draft(:'post_id')->>'cover_image_id' AS saved_cover \gset
SELECT public.v2_get_my_draft(:'post_id')->'entries'->1->>'image_id' AS saved_item \gset
SELECT public.v2_publish_post(:'post_id',:revision)->>'version_id' AS ver \gset
SELECT set_config('fixture.post',:'post_id',false);SELECT set_config('fixture.version',:'ver',false);
DO $$BEGIN IF public.v2_member_public_covers(ARRAY[current_setting('fixture.version')::uuid])<>'{}'::jsonb THEN RAISE EXCEPTION 'pending cover projected'; END IF; END$$;
DO $$BEGIN
 IF public.v2_get_my_draft(current_setting('fixture.post')::uuid)->>'category_hint'<>'food' THEN RAISE EXCEPTION 'draft category lost'; END IF;
 IF public.v2_get_my_draft(current_setting('fixture.post')::uuid)->>'cover_image_id'<>'00000000-0000-4000-8000-000000000020' THEN RAISE EXCEPTION 'cover lost'; END IF;
 IF public.v2_get_my_draft(current_setting('fixture.post')::uuid)->'entries'->1->>'image_id'<>'00000000-0000-4000-8000-000000000021' THEN RAISE EXCEPTION 'item image lost'; END IF;
END$$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
DO $$BEGIN IF public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'other member read pending'; END IF; END$$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$BEGIN
 IF NOT public.v2_media_visible('00000000-0000-4000-8000-000000000021') THEN RAISE EXCEPTION 'reviewer not allowed'; END IF;
 IF public.v2_get_review_candidate(current_setting('fixture.version')::uuid)->'entries'->1->>'image_id'<>'00000000-0000-4000-8000-000000000021' THEN RAISE EXCEPTION 'review entry media missing'; END IF;
 BEGIN PERFORM public.v2_review_publication(current_setting('fixture.version')::uuid,true); RAISE EXCEPTION 'unchecked approval succeeded'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.v2_review_publication_media(current_setting('fixture.version')::uuid,true,true)<>'approved' THEN RAISE EXCEPTION 'review approval failed'; END IF;
END$$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SET ROLE anon;
DO $$BEGIN
 IF NOT public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'approved cover not visible'; END IF;
 IF public.v2_member_public_covers(ARRAY[current_setting('fixture.version')::uuid])<>jsonb_build_object(current_setting('fixture.version'),'00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'approved cover mapping wrong'; END IF;
 BEGIN PERFORM public.v2_member_public_covers(array_fill(current_setting('fixture.version')::uuid,ARRAY[25])); RAISE EXCEPTION 'cover RPC limit bypassed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.v2_get_public_post('media-writer','test-media')->'entries'->1->>'image_id'<>'00000000-0000-4000-8000-000000000021' THEN RAISE EXCEPTION 'approved entry image lost'; END IF;
END$$;
RESET ROLE;
SET ROLE service_role;
DO $$BEGIN IF public.v2_media_remove_begin('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'attached media deletable'; END IF; END$$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT public.v2_save_draft_media(:'post_id',:revision,'new draft','criteria','body','ko-KR','public','[{"item_id":"00000000-0000-4000-8000-000000000010","label":"A"},{"item_id":"00000000-0000-4000-8000-000000000011","label":"B"}]',NULL,'[null,null]','food') AS rev2 \gset
-- Updating draft does not alter published immutable image associations.
DO $$BEGIN IF public.v2_get_public_post('media-writer','test-media')->>'cover_image_id'<>'00000000-0000-4000-8000-000000000020' THEN RAISE EXCEPTION 'published cover mutated'; END IF; END$$;
-- Separately approved unlisted version must not appear in public browse covers.
SELECT public.v2_create_post('test-unlisted','media-unlisted',NULL) AS unlisted_post \gset
SELECT public.v2_save_draft_media(:'unlisted_post',0,'unlisted','criteria','','ko-KR','unlisted','[{"item_id":"00000000-0000-4000-8000-000000000010","label":"A"},{"item_id":"00000000-0000-4000-8000-000000000011","label":"B"}]','00000000-0000-4000-8000-000000000020','[null,null]','') AS unlisted_revision \gset
SELECT public.v2_publish_post(:'unlisted_post',:unlisted_revision)->>'version_id' AS unlisted_version \gset
SELECT set_config('fixture.unlisted',:'unlisted_version',false);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SELECT public.v2_review_publication_media(:'unlisted_version',true,true);
DO $$BEGIN IF public.v2_member_public_covers(ARRAY[current_setting('fixture.unlisted')::uuid])<>'{}'::jsonb THEN RAISE EXCEPTION 'unlisted cover projected'; END IF; END$$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT public.v2_hide_post(:'post_id');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SET ROLE anon;
DO $$BEGIN
 IF NOT public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'approved unlisted direct image missing'; END IF;
 IF public.v2_get_public_post('media-writer','test-unlisted')->>'cover_image_id'<>'00000000-0000-4000-8000-000000000020' THEN RAISE EXCEPTION 'unlisted direct cover missing'; END IF;
 IF public.v2_member_public_covers(ARRAY[current_setting('fixture.unlisted')::uuid])<>'{}'::jsonb THEN RAISE EXCEPTION 'unlisted cover projected'; END IF;
END$$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT public.v2_hide_post(:'unlisted_post');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SET ROLE anon;
DO $$BEGIN IF public.v2_media_visible('00000000-0000-4000-8000-000000000020') THEN RAISE EXCEPTION 'hidden media exposed'; END IF; IF public.v2_member_public_covers(ARRAY[current_setting('fixture.version')::uuid,current_setting('fixture.unlisted')::uuid])<>'{}'::jsonb THEN RAISE EXCEPTION 'hidden/unlisted cover projected'; END IF; END$$;
RESET ROLE;
SET ROLE service_role;
DO $$BEGIN
 IF public.v2_media_remove_begin('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000022') THEN RAISE EXCEPTION 'foreign media delete allowed'; END IF;
 IF NOT public.v2_media_remove_begin('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000022') OR NOT public.v2_media_remove_finish('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000022') THEN RAISE EXCEPTION 'unused media removal failed'; END IF;
END$$;
RESET ROLE;
-- Expiration never claims an attached draft or immutable version, even when old.
UPDATE private.v2_member_media SET lease_at=now()-interval '30 days';
INSERT INTO private.v2_member_media(id,owner_id,digest,size_bytes,width,height,state,lease_at) VALUES
 ('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000003',repeat('a',64),100,10,10,'ready',now()-interval '8 days'),
 ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000003',repeat('b',64),100,10,10,'reserved',now()-interval '25 hours'),
 ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000003',repeat('c',64),100,10,10,'ready',now()-interval '1 day');
SET ROLE service_role;
DO $$DECLARE c jsonb;
BEGIN
 IF public.v2_media_cleanup_preview()->>'unattached_count'<>'2' THEN RAISE EXCEPTION 'cleanup preview included attached or recent media'; END IF;
 c:=public.v2_media_cleanup_claim(10);
 IF jsonb_array_length(c->'media')<>2 OR NOT c->'media' ? '00000000-0000-4000-8000-000000000030' OR NOT c->'media' ? '00000000-0000-4000-8000-000000000031' THEN RAISE EXCEPTION 'cleanup claim wrong'; END IF;
 IF jsonb_array_length(public.v2_media_cleanup_claim(10)->'media')<>0 THEN RAISE EXCEPTION 'cleanup lease duplicate'; END IF;
 IF NOT public.v2_media_cleanup_finish('00000000-0000-4000-8000-000000000030',false) OR NOT public.v2_media_cleanup_finish('00000000-0000-4000-8000-000000000031',false) THEN RAISE EXCEPTION 'cleanup finish failed'; END IF;
END$$;
RESET ROLE;
-- 64 MiB ready+reserved author bytes; the full boundary permits idempotent retry but not a new byte.
DELETE FROM private.v2_member_media WHERE id='00000000-0000-4000-8000-000000000032';
INSERT INTO private.v2_member_media(id,owner_id,digest,size_bytes,width,height,state)
 SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000003',repeat('a',64),1048576,10,10,'ready' FROM generate_series(1,63);
SET ROLE service_role;
DO $$BEGIN
 IF public.v2_media_reserve('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000040',repeat('a',64),1048576,10,10)<>'reserved' THEN RAISE EXCEPTION 'exact user limit failed'; END IF;
 IF public.v2_media_reserve('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000040',repeat('a',64),1048576,10,10)<>'reserved' THEN RAISE EXCEPTION 'retry at full quota failed'; END IF;
 BEGIN PERFORM public.v2_media_reserve('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000041',repeat('b',64),1,10,10); RAISE EXCEPTION 'user quota bypass'; EXCEPTION WHEN SQLSTATE 'P1001' THEN NULL; END;
END$$;
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('fixture-other','existing.bin','{"size":734003200}');
SET ROLE service_role;
DO $$BEGIN
 BEGIN PERFORM public.v2_media_reserve('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000042',repeat('b',64),1,10,10); RAISE EXCEPTION 'global storage quota bypass'; EXCEPTION WHEN SQLSTATE 'P1002' THEN NULL; END;
END$$;
RESET ROLE;
DELETE FROM storage.objects WHERE bucket_id='fixture-other';
-- Retained account GC is measured in the global quota, and is separately claimed.
DELETE FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000001';
SET CONSTRAINTS ALL IMMEDIATE;
DO $$BEGIN IF EXISTS(SELECT FROM private.v2_member_media WHERE owner_id='00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'author deletion regression'; END IF; IF (SELECT count(*) FROM private.v2_member_media_gc WHERE id IN ('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000021'))<>2 THEN RAISE EXCEPTION 'account media cleanup not queued'; END IF; END$$;
SET ROLE service_role;
DO $$DECLARE c jsonb; i uuid;
BEGIN
 c:=public.v2_media_cleanup_claim(10);
 IF jsonb_array_length(c->'gc')<>3 THEN RAISE EXCEPTION 'account GC claim wrong'; END IF;
 IF jsonb_array_length(public.v2_media_cleanup_claim(10)->'gc')<>0 THEN RAISE EXCEPTION 'account GC lease duplicate'; END IF;
 FOR i IN SELECT value::uuid FROM jsonb_array_elements_text(c->'gc') LOOP IF NOT public.v2_media_cleanup_finish(i,true) THEN RAISE EXCEPTION 'GC finish failed'; END IF; END LOOP;
END$$;
RESET ROLE;
ROLLBACK;
