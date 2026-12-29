-- Member media only: private object bucket, immutable version attachments, no catalog mutation.
BEGIN;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('rankingwiki-member-media','rankingwiki-member-media',false,1048576,ARRAY['image/webp'])
ON CONFLICT(id) DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM storage.buckets WHERE id='rankingwiki-member-media' AND NOT public AND file_size_limit=1048576 AND allowed_mime_types=ARRAY['image/webp']::text[]) THEN
  RAISE EXCEPTION 'Unexpected existing member-media bucket';
 END IF;
END $$;
-- Explicit restrictive guard remains effective even if another permissive policy is introduced.
CREATE POLICY rankingwiki_member_media_private ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING (bucket_id<>'rankingwiki-member-media') WITH CHECK (bucket_id<>'rankingwiki-member-media');
CREATE TABLE private.v2_member_media(
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 1048576),
 width integer NOT NULL CHECK(width BETWEEN 1 AND 1600),
 height integer NOT NULL CHECK(height BETWEEN 1 AND 1600),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','ready','deleting')),
 created_at timestamptz NOT NULL DEFAULT now(),
 lease_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.v2_member_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_member_media FROM PUBLIC,anon,authenticated;
CREATE INDEX v2_member_media_owner_idx ON private.v2_member_media(owner_id,state);
ALTER TABLE private.v2_post_drafts ADD COLUMN cover_image_id uuid REFERENCES private.v2_member_media(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 ADD COLUMN image_ids jsonb NOT NULL DEFAULT '[]', ADD COLUMN category_hint text NOT NULL DEFAULT '' CHECK(char_length(category_hint)<=80);
ALTER TABLE private.v2_post_versions ADD COLUMN cover_image_id uuid REFERENCES private.v2_member_media(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 ADD COLUMN image_ids jsonb NOT NULL DEFAULT '[]', ADD COLUMN category_hint text NOT NULL DEFAULT '' CHECK(char_length(category_hint)<=80);
CREATE INDEX v2_draft_cover_idx ON private.v2_post_drafts(cover_image_id) WHERE cover_image_id IS NOT NULL;
CREATE INDEX v2_version_cover_idx ON private.v2_post_versions(cover_image_id) WHERE cover_image_id IS NOT NULL;
CREATE INDEX v2_draft_media_idx ON private.v2_post_drafts USING gin(image_ids);
CREATE INDEX v2_version_media_idx ON private.v2_post_versions USING gin(image_ids);
ALTER TABLE private.v2_publication_reviews ADD COLUMN images_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL, ADD COLUMN images_reviewed_at timestamptz;

CREATE TABLE private.v2_member_media_gc(id uuid PRIMARY KEY,queued_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE private.v2_member_media_gc ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_member_media_gc FROM PUBLIC,anon,authenticated;
-- Backend-only reserve/commit. Object path derives from generated ID only.
CREATE FUNCTION public.v2_media_reserve(p_owner uuid,p_id uuid,p_digest text,p_size integer,p_width integer,p_height integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE m private.v2_member_media%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT FROM public.profiles WHERE id=p_owner) OR NOT EXISTS(SELECT FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RAISE EXCEPTION 'unavailable account' USING ERRCODE='42501'; END IF;
 PERFORM private.assert_user_capability(p_owner,'engagement_write');
 PERFORM pg_advisory_xact_lock(hashtextextended('rwmedia:'||p_owner::text,0));
 SELECT * INTO m FROM private.v2_member_media WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
  IF m.owner_id<>p_owner OR m.digest<>p_digest OR m.size_bytes<>p_size OR m.width<>p_width OR m.height<>p_height OR m.state='deleting' THEN RAISE EXCEPTION 'media request conflict' USING ERRCODE='23505'; END IF;
  IF m.state='reserved' THEN UPDATE private.v2_member_media SET lease_at=now() WHERE id=p_id; END IF;
  RETURN m.state;
 END IF;
 IF EXISTS(SELECT FROM private.v2_member_media_gc WHERE id=p_id) THEN RAISE EXCEPTION 'media request conflict' USING ERRCODE='23505'; END IF;
 IF (SELECT count(*) FROM private.v2_member_media WHERE owner_id=p_owner AND state='reserved')>=64 THEN RAISE EXCEPTION 'too many unfinished uploads' USING ERRCODE='22023'; END IF;
 INSERT INTO private.v2_member_media(id,owner_id,digest,size_bytes,width,height) VALUES(p_id,p_owner,p_digest,p_size,p_width,p_height);
 RETURN 'reserved';
END $$;
CREATE FUNCTION public.v2_media_commit(p_owner uuid,p_id uuid,p_digest text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
BEGIN
 UPDATE private.v2_member_media SET state='ready' WHERE id=p_id AND owner_id=p_owner AND digest=p_digest AND state IN ('reserved','ready');
 RETURN FOUND;
END $$;

CREATE FUNCTION private.v2_media_attached(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,private,pg_temp AS $$
 SELECT EXISTS(SELECT FROM private.v2_post_drafts WHERE cover_image_id=p_id OR image_ids ? p_id::text)
 OR EXISTS(SELECT FROM private.v2_post_versions WHERE cover_image_id=p_id OR image_ids ? p_id::text)
$$;
CREATE FUNCTION public.v2_media_remove_begin(p_owner uuid,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 PERFORM 1 FROM private.v2_member_media WHERE owner_id=p_owner AND id=p_id AND (state<>'reserved' OR lease_at<now()-interval '2 minutes') FOR UPDATE;
 IF NOT FOUND OR private.v2_media_attached(p_id) THEN RETURN false; END IF;
 UPDATE private.v2_member_media SET state='deleting' WHERE id=p_id;
 RETURN true;
END $$;
CREATE FUNCTION public.v2_media_remove_finish(p_owner uuid,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 DELETE FROM private.v2_member_media WHERE owner_id=p_owner AND id=p_id AND state='deleting' AND NOT private.v2_media_attached(p_id);
 RETURN FOUND;
END $$;

CREATE FUNCTION private.v2_queue_deleted_media() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 IF OLD.state<>'deleting' THEN INSERT INTO private.v2_member_media_gc(id) VALUES(OLD.id) ON CONFLICT DO NOTHING; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER v2_queue_deleted_media AFTER DELETE ON private.v2_member_media FOR EACH ROW EXECUTE FUNCTION private.v2_queue_deleted_media();
CREATE FUNCTION public.v2_media_gc_candidates() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
 SELECT coalesce(jsonb_agg(q.id),'[]') FROM (SELECT id FROM private.v2_member_media_gc ORDER BY queued_at,id LIMIT 100) q
$$;
CREATE FUNCTION public.v2_media_gc_finish(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 DELETE FROM private.v2_member_media_gc WHERE id=p_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION private.v2_queue_deleted_media(),public.v2_media_gc_candidates(),public.v2_media_gc_finish(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_media_gc_candidates(),public.v2_media_gc_finish(uuid) TO service_role;

-- Public visibility is evaluated on every request, not from object URLs.
CREATE FUNCTION public.v2_media_visible(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=auth.uid(); m private.v2_member_media%ROWTYPE;
BEGIN
 SELECT * INTO m FROM private.v2_member_media WHERE id=p_id AND state='ready';
 IF NOT FOUND OR NOT EXISTS(SELECT FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RETURN false; END IF;
 IF EXISTS(SELECT FROM private.v2_post_versions v JOIN private.v2_publication_reviews r ON r.version_id=v.id WHERE (v.cover_image_id=p_id OR v.image_ids ? p_id::text) AND r.images_reviewed_at IS NOT NULL AND private.v2_visible_version(v.id,false)) THEN RETURN true; END IF;
 IF u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RETURN false; END IF;
 IF m.owner_id=u THEN RETURN true; END IF;
 IF NOT EXISTS(SELECT FROM private.v2_post_versions v JOIN private.v2_posts p ON p.latest_version_id=v.id JOIN private.v2_publication_reviews r ON r.version_id=v.id WHERE (v.cover_image_id=p_id OR v.image_ids ? p_id::text) AND p.lifecycle='active' AND r.decision='pending') THEN RETURN false; END IF;
 BEGIN
  PERFORM private.assert_admin_capability('moderation_review');
  RETURN true;
 EXCEPTION WHEN insufficient_privilege THEN RETURN false; END;
END $$;

-- Preserve all existing authorization, ranking, canonical identity and revision logic.
ALTER FUNCTION public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb) SET SCHEMA private;
ALTER FUNCTION public.v2_get_my_draft(uuid) SET SCHEMA private;
ALTER FUNCTION public.v2_get_public_post(text,text) SET SCHEMA private;
ALTER FUNCTION public.v2_get_review_candidate(uuid) SET SCHEMA private;
ALTER FUNCTION public.v2_review_publication(uuid,boolean) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),private.v2_get_my_draft(uuid),private.v2_get_public_post(text,text),private.v2_get_review_candidate(uuid),private.v2_review_publication(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.v2_save_draft_media(p_post uuid,p_revision integer,p_title text,p_criteria text,p_body text,p_locale text,p_visibility text,p_entries jsonb,p_cover_image_id uuid,p_image_ids jsonb,p_category_hint text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result integer; image uuid; e jsonb;
BEGIN
 IF p_image_ids IS NULL OR jsonb_typeof(p_image_ids)<>'array' OR jsonb_array_length(p_image_ids)<>jsonb_array_length(p_entries) OR char_length(p_category_hint)>80 OR p_category_hint IS NULL THEN RAISE EXCEPTION 'invalid media fields' USING ERRCODE='22023'; END IF;
 -- Lock the post first, matching existing publish and save ordering.
 PERFORM 1 FROM private.v2_posts WHERE id=p_post AND author_id=u AND lifecycle='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(p_image_ids) LOOP
  IF jsonb_typeof(e) NOT IN ('string','null') THEN RAISE EXCEPTION 'invalid media id' USING ERRCODE='22023'; END IF;
 END LOOP;
 -- Deterministic locks protect simultaneous attach and deletion.
 FOR image IN SELECT DISTINCT x FROM (SELECT p_cover_image_id AS x UNION ALL SELECT value::uuid FROM jsonb_array_elements_text(p_image_ids)) t WHERE x IS NOT NULL ORDER BY x LOOP
  PERFORM 1 FROM private.v2_member_media WHERE id=image AND owner_id=u AND state='ready' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable media' USING ERRCODE='22023'; END IF;
 END LOOP;
 result:=private.v2_save_draft(p_post,p_revision,p_title,p_criteria,p_body,p_locale,p_visibility,p_entries);
 UPDATE private.v2_post_drafts SET cover_image_id=p_cover_image_id,image_ids=p_image_ids,category_hint=btrim(p_category_hint) WHERE post_id=p_post;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_save_draft(p_post uuid,p_revision integer,p_title text,p_criteria text,p_body text,p_locale text,p_visibility text,p_entries jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); d private.v2_post_drafts%ROWTYPE;
BEGIN
 PERFORM 1 FROM private.v2_posts WHERE id=p_post AND author_id=u AND lifecycle='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO d FROM private.v2_post_drafts WHERE post_id=p_post;
 IF d.cover_image_id IS NOT NULL OR EXISTS(SELECT FROM jsonb_array_elements_text(d.image_ids) WHERE value IS NOT NULL) THEN RAISE EXCEPTION 'image-aware editor required' USING ERRCODE='22023'; END IF;
 RETURN public.v2_save_draft_media(p_post,p_revision,p_title,p_criteria,p_body,p_locale,p_visibility,p_entries,NULL,
  coalesce((SELECT jsonb_agg(NULL::text) FROM jsonb_array_elements(p_entries)),'[]'),d.category_hint);
END $$;

CREATE FUNCTION private.v2_copy_version_media() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE d private.v2_post_drafts%ROWTYPE;
BEGIN
 SELECT * INTO d FROM private.v2_post_drafts WHERE post_id=NEW.post_id;
 IF FOUND THEN
  NEW.cover_image_id:=d.cover_image_id; NEW.image_ids:=d.image_ids; NEW.category_hint:=d.category_hint;
  IF NEW.cover_image_id IS NOT NULL OR EXISTS(SELECT FROM jsonb_array_elements_text(NEW.image_ids) WHERE value IS NOT NULL) OR NEW.category_hint<>'' THEN
   NEW.content_hash:=encode(sha256(convert_to(jsonb_build_object('core_hash',NEW.content_hash,'cover',NEW.cover_image_id,'images',NEW.image_ids,'category_hint',NEW.category_hint)::text,'UTF8')),'hex');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER v2_copy_member_media BEFORE INSERT ON private.v2_post_versions FOR EACH ROW EXECUTE FUNCTION private.v2_copy_version_media();

CREATE FUNCTION private.v2_media_json(p_core jsonb,p_cover uuid,p_images jsonb,p_category text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN p_core IS NULL THEN NULL ELSE p_core||jsonb_build_object('cover_image_id',p_cover,'category_hint',p_category,'entries',
   coalesce((SELECT jsonb_agg(e||jsonb_build_object('image_id',p_images->((ord-1)::integer)) ORDER BY ord) FROM jsonb_array_elements(p_core->'entries') WITH ORDINALITY t(e,ord)),'[]')) END
$$;
CREATE FUNCTION public.v2_get_my_draft(p_post uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE core jsonb; d private.v2_post_drafts%ROWTYPE;
BEGIN
 core:=private.v2_get_my_draft(p_post);
 SELECT * INTO d FROM private.v2_post_drafts WHERE post_id=p_post;
 RETURN private.v2_media_json(core-'image_ids',d.cover_image_id,d.image_ids,d.category_hint);
END $$;
CREATE FUNCTION public.v2_get_public_post(p_handle text,p_slug text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE core jsonb; v private.v2_post_versions%ROWTYPE; show_media boolean;
BEGIN
 core:=private.v2_get_public_post(p_handle,p_slug);
 IF core IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO v FROM private.v2_post_versions WHERE id=(core->>'version_id')::uuid;
 show_media:=private.v2_visible_version(v.id,false) AND EXISTS(SELECT FROM private.v2_publication_reviews WHERE version_id=v.id AND images_reviewed_at IS NOT NULL);
 RETURN private.v2_media_json(core,CASE WHEN show_media THEN v.cover_image_id END,CASE WHEN show_media THEN v.image_ids ELSE '[]'::jsonb END,v.category_hint);
END $$;
CREATE FUNCTION public.v2_get_review_candidate(p_version uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE core jsonb; v private.v2_post_versions%ROWTYPE;
BEGIN
 core:=private.v2_get_review_candidate(p_version);
 SELECT * INTO v FROM private.v2_post_versions WHERE id=p_version;
 RETURN private.v2_media_json(core,v.cover_image_id,v.image_ids,v.category_hint);
END $$;
CREATE FUNCTION public.v2_review_publication_media(p_version uuid,p_approve boolean,p_images_reviewed boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); v private.v2_post_versions%ROWTYPE; result text;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT * INTO v FROM private.v2_post_versions WHERE id=p_version;
 IF p_approve AND (v.cover_image_id IS NOT NULL OR EXISTS(SELECT FROM jsonb_array_elements_text(v.image_ids) WHERE value IS NOT NULL)) AND p_images_reviewed IS DISTINCT FROM true THEN RAISE EXCEPTION 'image inspection required' USING ERRCODE='22023'; END IF;
 result:=private.v2_review_publication(p_version,p_approve);
 IF result='approved' AND p_images_reviewed THEN UPDATE private.v2_publication_reviews SET images_reviewed_by=u,images_reviewed_at=now() WHERE version_id=p_version AND images_reviewed_at IS NULL; END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_review_publication(p_version uuid,p_approve boolean) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT public.v2_review_publication_media(p_version,p_approve,false)
$$;

REVOKE ALL ON FUNCTION public.v2_media_reserve(uuid,uuid,text,integer,integer,integer),public.v2_media_commit(uuid,uuid,text),public.v2_media_remove_begin(uuid,uuid),public.v2_media_remove_finish(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_media_reserve(uuid,uuid,text,integer,integer,integer),public.v2_media_commit(uuid,uuid,text),public.v2_media_remove_begin(uuid,uuid),public.v2_media_remove_finish(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.v2_media_attached(uuid),private.v2_copy_version_media(),private.v2_media_json(jsonb,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v2_media_visible(uuid),public.v2_save_draft_media(uuid,integer,text,text,text,text,text,jsonb,uuid,jsonb,text),public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_get_my_draft(uuid),public.v2_get_public_post(text,text),public.v2_get_review_candidate(uuid),public.v2_review_publication_media(uuid,boolean,boolean),public.v2_review_publication(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_media_visible(uuid),public.v2_get_public_post(text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_save_draft_media(uuid,integer,text,text,text,text,text,jsonb,uuid,jsonb,text),public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_get_my_draft(uuid),public.v2_get_review_candidate(uuid),public.v2_review_publication_media(uuid,boolean,boolean),public.v2_review_publication(uuid,boolean) TO authenticated;
COMMIT;
