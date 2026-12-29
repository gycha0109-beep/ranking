-- Emergency schema reversal ONLY BEFORE member-media data/metadata is used.
-- First set RW_V2_MEMBER_MEDIA=0 in deployed app; restore previous deployment.
-- Never run this against active media. The empty, private Storage bucket and its
-- restrictive policy deliberately remain (no Storage SQL deletion).
-- If any guard fails, retain additive schema and flag=0; do not bypass.
BEGIN;
LOCK TABLE private.v2_member_media, private.v2_member_media_gc, private.v2_post_drafts, private.v2_post_versions IN ACCESS EXCLUSIVE MODE;
DO $$BEGIN
 IF EXISTS(SELECT FROM private.v2_member_media) OR EXISTS(SELECT FROM private.v2_member_media_gc)
 OR EXISTS(SELECT FROM storage.objects WHERE bucket_id='rankingwiki-member-media')
 OR EXISTS(SELECT FROM private.v2_post_drafts d WHERE d.cover_image_id IS NOT NULL OR d.category_hint<>'' OR EXISTS(SELECT FROM jsonb_array_elements_text(d.image_ids) e WHERE e.value IS NOT NULL))
 OR EXISTS(SELECT FROM private.v2_post_versions v WHERE v.cover_image_id IS NOT NULL OR v.category_hint<>'' OR EXISTS(SELECT FROM jsonb_array_elements_text(v.image_ids) e WHERE e.value IS NOT NULL))
 THEN RAISE EXCEPTION 'member media in use; data-preserving flag-only rollback required'; END IF;
END$$;
DROP FUNCTION public.v2_member_public_covers(uuid[]);
DROP FUNCTION public.v2_media_cleanup_preview(),public.v2_media_cleanup_claim(integer),public.v2_media_cleanup_finish(uuid,boolean);
DROP FUNCTION public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_save_draft_media(uuid,integer,text,text,text,text,text,jsonb,uuid,jsonb,text);
DROP FUNCTION public.v2_get_my_draft(uuid),public.v2_get_public_post(text,text),public.v2_get_review_candidate(uuid),public.v2_review_publication(uuid,boolean),public.v2_review_publication_media(uuid,boolean,boolean);
DROP FUNCTION public.v2_media_reserve(uuid,uuid,text,integer,integer,integer),public.v2_media_commit(uuid,uuid,text),public.v2_media_remove_begin(uuid,uuid),public.v2_media_remove_finish(uuid,uuid),public.v2_media_visible(uuid),public.v2_media_gc_candidates(),public.v2_media_gc_finish(uuid);
DROP TRIGGER v2_copy_member_media ON private.v2_post_versions;
DROP TRIGGER v2_queue_deleted_media ON private.v2_member_media;
DROP FUNCTION private.v2_copy_version_media(),private.v2_queue_deleted_media(),private.v2_media_json(jsonb,uuid,jsonb,text),private.v2_member_media_expired(private.v2_member_media),private.v2_media_attached(uuid);
ALTER TABLE private.v2_post_drafts DROP COLUMN cover_image_id,DROP COLUMN image_ids,DROP COLUMN category_hint;
ALTER TABLE private.v2_post_versions DROP COLUMN cover_image_id,DROP COLUMN image_ids,DROP COLUMN category_hint;
ALTER TABLE private.v2_publication_reviews DROP COLUMN images_reviewed_by,DROP COLUMN images_reviewed_at;
DROP TABLE private.v2_member_media,private.v2_member_media_gc;
ALTER FUNCTION private.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb) SET SCHEMA public;
ALTER FUNCTION private.v2_get_my_draft(uuid) SET SCHEMA public;
ALTER FUNCTION private.v2_get_public_post(text,text) SET SCHEMA public;
ALTER FUNCTION private.v2_get_review_candidate(uuid) SET SCHEMA public;
ALTER FUNCTION private.v2_review_publication(uuid,boolean) SET SCHEMA public;
GRANT EXECUTE ON FUNCTION public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_get_my_draft(uuid),public.v2_get_review_candidate(uuid),public.v2_review_publication(uuid,boolean) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v2_get_public_post(text,text) TO anon,authenticated,service_role;
COMMIT;
