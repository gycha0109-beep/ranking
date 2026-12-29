-- Bounded public presentation projection. No catalog changes or owner/path metadata.
BEGIN;
CREATE FUNCTION public.v2_member_public_covers(p_versions uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF coalesce(cardinality(p_versions),0)>24 THEN RAISE EXCEPTION 'cover projection limit' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RETURN '{}'::jsonb; END IF;
 SELECT coalesce(jsonb_object_agg(v.id::text,v.cover_image_id),'{}'::jsonb) INTO result
 FROM private.v2_post_versions v
 JOIN private.v2_publication_reviews r ON r.version_id=v.id AND r.images_reviewed_at IS NOT NULL
 JOIN private.v2_member_media m ON m.id=v.cover_image_id AND m.state='ready'
 WHERE v.id=ANY(p_versions) AND private.v2_visible_version(v.id,false);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_member_public_covers(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_member_public_covers(uuid[]) TO anon,authenticated;
COMMIT;
