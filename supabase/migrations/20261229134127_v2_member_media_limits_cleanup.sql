-- Free-plan capacity and explicit cleanup. No runtime subscription or scheduler mutation.
BEGIN;
ALTER TABLE private.v2_member_media_gc ADD COLUMN size_bytes integer NOT NULL DEFAULT 1048576 CHECK(size_bytes BETWEEN 1 AND 1048576), ADD COLUMN lease_at timestamptz;
ALTER TABLE private.v2_member_media_gc ALTER COLUMN size_bytes DROP DEFAULT;
CREATE OR REPLACE FUNCTION public.v2_media_reserve(p_owner uuid,p_id uuid,p_digest text,p_size integer,p_width integer,p_height integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE m private.v2_member_media%ROWTYPE; user_bytes bigint; global_bytes bigint;
BEGIN
 IF p_owner IS NULL OR p_id IS NULL OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 1048576 OR p_width IS NULL OR p_width NOT BETWEEN 1 AND 1600 OR p_height IS NULL OR p_height NOT BETWEEN 1 AND 1600 THEN RAISE EXCEPTION 'invalid image reservation' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT FROM public.profiles WHERE id=p_owner) OR NOT EXISTS(SELECT FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RAISE EXCEPTION 'unavailable account' USING ERRCODE='42501'; END IF;
 PERFORM private.assert_user_capability(p_owner,'engagement_write');
 PERFORM pg_advisory_xact_lock(hashtextextended('rwmedia:global-quota-v1',0));
 PERFORM pg_advisory_xact_lock(hashtextextended('rwmedia:'||p_owner::text,0));
 SELECT * INTO m FROM private.v2_member_media WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
  IF m.owner_id<>p_owner OR m.digest<>p_digest OR m.size_bytes<>p_size OR m.width<>p_width OR m.height<>p_height OR m.state='deleting' THEN RAISE EXCEPTION 'media request conflict' USING ERRCODE='23505'; END IF;
  IF m.state='reserved' THEN UPDATE private.v2_member_media SET lease_at=now() WHERE id=p_id; END IF;
  RETURN m.state;
 END IF;
 IF EXISTS(SELECT FROM private.v2_member_media_gc WHERE id=p_id) THEN RAISE EXCEPTION 'media request conflict' USING ERRCODE='23505'; END IF;
 -- Count all reserved, ready and deleting bytes, not only completed uploads.
 SELECT coalesce(sum(size_bytes),0) INTO user_bytes FROM private.v2_member_media WHERE owner_id=p_owner;
 IF user_bytes+p_size>67108864 THEN RAISE EXCEPTION 'member media user quota reached' USING ERRCODE='P1001'; END IF;
 -- One statement/snapshot counts pending GC and untracked physical storage too.
 SELECT coalesce(sum(bytes),0) INTO global_bytes FROM (
  SELECT size_bytes::bigint AS bytes FROM private.v2_member_media
  UNION ALL SELECT size_bytes::bigint FROM private.v2_member_media_gc
  UNION ALL SELECT CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,10}$' THEN (o.metadata->>'size')::bigint ELSE 1048576 END
   FROM storage.objects o
   WHERE NOT (o.bucket_id='rankingwiki-member-media' AND
     (EXISTS(SELECT FROM private.v2_member_media tracked WHERE o.name=tracked.id::text||'.webp')
      OR EXISTS(SELECT FROM private.v2_member_media_gc g WHERE o.name=g.id::text||'.webp')))
 ) usage;
 IF global_bytes+p_size>734003200 THEN RAISE EXCEPTION 'member media storage quota reached' USING ERRCODE='P1002'; END IF;
 IF (SELECT count(*) FROM private.v2_member_media WHERE owner_id=p_owner AND state='reserved')>=64 THEN RAISE EXCEPTION 'too many unfinished uploads' USING ERRCODE='22023'; END IF;
 INSERT INTO private.v2_member_media(id,owner_id,digest,size_bytes,width,height) VALUES(p_id,p_owner,p_digest,p_size,p_width,p_height);
 RETURN 'reserved';
END $$;
CREATE OR REPLACE FUNCTION private.v2_queue_deleted_media() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 INSERT INTO private.v2_member_media_gc(id,size_bytes) VALUES(OLD.id,OLD.size_bytes) ON CONFLICT DO NOTHING;
 RETURN OLD;
END $$;
CREATE OR REPLACE FUNCTION public.v2_media_remove_begin(p_owner uuid,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 PERFORM 1 FROM private.v2_member_media WHERE owner_id=p_owner AND id=p_id AND (state<>'reserved' OR lease_at<now()-interval '2 minutes') FOR UPDATE;
 IF NOT FOUND OR private.v2_media_attached(p_id) THEN RETURN false; END IF;
 UPDATE private.v2_member_media SET state='deleting',lease_at=now() WHERE id=p_id;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.v2_media_visible(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=auth.uid(); m private.v2_member_media%ROWTYPE;
BEGIN
 SELECT * INTO m FROM private.v2_member_media WHERE id=p_id AND state='ready';
 IF NOT FOUND OR NOT EXISTS(SELECT FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RETURN false; END IF;
 IF EXISTS(SELECT FROM private.v2_post_versions v JOIN private.v2_publication_reviews r ON r.version_id=v.id WHERE (v.cover_image_id=p_id OR v.image_ids ? p_id::text) AND r.images_reviewed_at IS NOT NULL AND private.v2_visible_version(v.id,true)) THEN RETURN true; END IF;
 IF u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RETURN false; END IF;
 IF m.owner_id=u THEN RETURN true; END IF;
 IF NOT EXISTS(SELECT FROM private.v2_post_versions v JOIN private.v2_posts p ON p.latest_version_id=v.id JOIN private.v2_publication_reviews r ON r.version_id=v.id WHERE (v.cover_image_id=p_id OR v.image_ids ? p_id::text) AND p.lifecycle='active' AND r.decision='pending') THEN RETURN false; END IF;
 BEGIN
  PERFORM private.assert_admin_capability('moderation_review');
  RETURN true;
 EXCEPTION WHEN insufficient_privilege THEN RETURN false; END;
END $$;
CREATE OR REPLACE FUNCTION public.v2_get_public_post(p_handle text,p_slug text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE core jsonb; v private.v2_post_versions%ROWTYPE; show_media boolean;
BEGIN
 core:=private.v2_get_public_post(p_handle,p_slug);
 IF core IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO v FROM private.v2_post_versions WHERE id=(core->>'version_id')::uuid;
 show_media:=private.v2_visible_version(v.id,true) AND EXISTS(SELECT FROM private.v2_publication_reviews WHERE version_id=v.id AND images_reviewed_at IS NOT NULL);
 RETURN private.v2_media_json(core,CASE WHEN show_media THEN v.cover_image_id END,CASE WHEN show_media THEN v.image_ids ELSE '[]'::jsonb END,v.category_hint);
END $$;
CREATE OR REPLACE FUNCTION public.v2_save_draft_media(p_post uuid,p_revision integer,p_title text,p_criteria text,p_body text,p_locale text,p_visibility text,p_entries jsonb,p_cover_image_id uuid,p_image_ids jsonb,p_category_hint text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result integer; image uuid; e jsonb; previous private.v2_post_drafts%ROWTYPE;
BEGIN
 IF p_image_ids IS NULL OR jsonb_typeof(p_image_ids)<>'array' OR jsonb_array_length(p_image_ids)<>jsonb_array_length(p_entries) OR char_length(p_category_hint)>80 OR p_category_hint IS NULL THEN RAISE EXCEPTION 'invalid media fields' USING ERRCODE='22023'; END IF;
 -- Lock the post first, matching existing publish and save ordering.
 PERFORM 1 FROM private.v2_posts WHERE id=p_post AND author_id=u AND lifecycle='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO previous FROM private.v2_post_drafts WHERE post_id=p_post;
 FOR e IN SELECT value FROM jsonb_array_elements(p_image_ids) LOOP
  IF jsonb_typeof(e) NOT IN ('string','null') THEN RAISE EXCEPTION 'invalid media id' USING ERRCODE='22023'; END IF;
 END LOOP;
 -- Deterministic locks protect simultaneous attach and deletion.
 FOR image IN SELECT DISTINCT x FROM (SELECT p_cover_image_id AS x UNION ALL SELECT value::uuid FROM jsonb_array_elements_text(p_image_ids) UNION ALL SELECT previous.cover_image_id UNION ALL SELECT value::uuid FROM jsonb_array_elements_text(previous.image_ids)) t WHERE x IS NOT NULL ORDER BY x LOOP
  PERFORM 1 FROM private.v2_member_media WHERE id=image AND owner_id=u AND state='ready' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable media' USING ERRCODE='22023'; END IF;
  UPDATE private.v2_member_media SET lease_at=now() WHERE id=image;
 END LOOP;
 result:=private.v2_save_draft(p_post,p_revision,p_title,p_criteria,p_body,p_locale,p_visibility,p_entries);
 UPDATE private.v2_post_drafts SET cover_image_id=p_cover_image_id,image_ids=p_image_ids,category_hint=btrim(p_category_hint) WHERE post_id=p_post;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.v2_media_remove_finish(p_owner uuid,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE removed boolean;
BEGIN
 DELETE FROM private.v2_member_media WHERE owner_id=p_owner AND id=p_id AND state='deleting' AND NOT private.v2_media_attached(p_id);
 removed:=FOUND;
 IF removed THEN DELETE FROM private.v2_member_media_gc WHERE id=p_id; END IF;
 RETURN removed;
END $$;

-- Only unreferenced media can expire; saved drafts and all immutable versions remain protected.
CREATE FUNCTION private.v2_member_media_expired(m private.v2_member_media) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,private,pg_temp AS $$
 SELECT ((m.state='reserved' AND m.lease_at<now()-interval '24 hours')
 OR (m.state='ready' AND m.lease_at<now()-interval '7 days')
 OR (m.state='deleting' AND m.lease_at<now()-interval '10 minutes'))
 AND NOT private.v2_media_attached(m.id)
$$;
CREATE FUNCTION public.v2_media_cleanup_preview() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
 SELECT jsonb_build_object('unattached_count',(SELECT count(*) FROM private.v2_member_media m WHERE private.v2_member_media_expired(m)),
 'unattached_bytes',(SELECT coalesce(sum(m.size_bytes),0) FROM private.v2_member_media m WHERE private.v2_member_media_expired(m)),
 'account_gc_count',(SELECT count(*) FROM private.v2_member_media_gc WHERE lease_at IS NULL OR lease_at<now()-interval '10 minutes'),
 'account_gc_bytes',(SELECT coalesce(sum(size_bytes),0) FROM private.v2_member_media_gc WHERE lease_at IS NULL OR lease_at<now()-interval '10 minutes'))
$$;
CREATE FUNCTION public.v2_media_cleanup_claim(p_limit integer DEFAULT 10) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE media jsonb; gc jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'cleanup batch limit' USING ERRCODE='22023'; END IF;
 WITH picked AS (
  SELECT m.id FROM private.v2_member_media m WHERE private.v2_member_media_expired(m) ORDER BY m.lease_at,m.id LIMIT p_limit FOR UPDATE SKIP LOCKED
 ), claimed AS (
  UPDATE private.v2_member_media m SET state='deleting',lease_at=now() FROM picked p WHERE p.id=m.id AND NOT private.v2_media_attached(m.id) RETURNING m.id
 )
 SELECT coalesce(jsonb_agg(id),'[]') INTO media FROM claimed;
 WITH picked AS (
  SELECT g.id FROM private.v2_member_media_gc g WHERE g.lease_at IS NULL OR g.lease_at<now()-interval '10 minutes' ORDER BY g.queued_at,g.id LIMIT p_limit FOR UPDATE SKIP LOCKED
 ), claimed AS (
  UPDATE private.v2_member_media_gc g SET lease_at=now() FROM picked p WHERE p.id=g.id RETURNING g.id
 )
 SELECT coalesce(jsonb_agg(id),'[]') INTO gc FROM claimed;
 RETURN jsonb_build_object('media',media,'gc',gc);
END $$;
CREATE FUNCTION public.v2_media_cleanup_finish(p_id uuid,p_account_gc boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE removed boolean;
BEGIN
 IF p_account_gc THEN
  DELETE FROM private.v2_member_media_gc WHERE id=p_id AND lease_at IS NOT NULL;
 ELSE
  DELETE FROM private.v2_member_media WHERE id=p_id AND state='deleting' AND NOT private.v2_media_attached(p_id);
  removed:=FOUND;
  IF removed THEN DELETE FROM private.v2_member_media_gc WHERE id=p_id; END IF;
  RETURN removed;
 END IF;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION private.v2_member_media_expired(private.v2_member_media) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v2_media_cleanup_preview(),public.v2_media_cleanup_claim(integer),public.v2_media_cleanup_finish(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_media_cleanup_preview(),public.v2_media_cleanup_claim(integer),public.v2_media_cleanup_finish(uuid,boolean) TO service_role;
-- Preserve original live service-role grants; public read authorization remains unchanged.
GRANT EXECUTE ON FUNCTION public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_get_my_draft(uuid),public.v2_get_public_post(text,text),public.v2_get_review_candidate(uuid),public.v2_review_publication(uuid,boolean) TO service_role;
COMMIT;
