-- Real synthetic local topics; all modifications roll back.
BEGIN;
SELECT set_config('rw.visual.topic',(SELECT id::text FROM private.v2_topics WHERE question->>'intent'='overall preference'),true);
SELECT set_config('rw.visual.version',(SELECT p.published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
UPDATE public.items SET image_url='https://example.invalid/a.webp' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE public.items SET image_moderation_status='clean' WHERE id='11111111-1111-4111-8111-111111111111';
SET LOCAL ROLE anon;
DO $$
DECLARE v text:=current_setting('rw.visual.version'); t text:=current_setting('rw.visual.topic'); j jsonb;
BEGIN
 j:=public.v2_home_visuals(ARRAY[v::uuid],ARRAY[t::uuid]);
 ASSERT j->'posts'->v->0->>'image_url'='https://example.invalid/a.webp','approved image missing';
 ASSERT jsonb_array_length(j->'topics'->t->'items')=2;
 ASSERT jsonb_array_length(j->'topics'->t->'choices')=2;
 ASSERT (j->'topics'->t->>'first_choice_total')::integer=3;
 ASSERT (j->'topics'->t->'choices'->0->>'count')::integer=2;
 ASSERT NOT (j::text LIKE '%authorId%' OR j::text LIKE '%versionId%');
 ASSERT public.v2_home_visuals(ARRAY[gen_random_uuid()],ARRAY[gen_random_uuid()])='{"posts":{},"topics":{}}'::jsonb;
 BEGIN PERFORM public.v2_home_visuals(array_fill(v::uuid,ARRAY[25]),'{}'); RAISE EXCEPTION 'oversized request accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.items SET image_moderation_status='needs_review' WHERE id='11111111-1111-4111-8111-111111111111';
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT public.v2_home_visuals(ARRAY[current_setting('rw.visual.version')::uuid],'{}')->'posts'->current_setting('rw.visual.version')->0->'image_url'='null'::jsonb;
END $$;
RESET ROLE;
UPDATE private.v2_posts SET visibility='unlisted' WHERE published_version_id=current_setting('rw.visual.version')::uuid;
SET LOCAL ROLE anon;
DO $$
DECLARE j jsonb:=public.v2_home_visuals(ARRAY[current_setting('rw.visual.version')::uuid],ARRAY[current_setting('rw.visual.topic')::uuid]);
BEGIN
 ASSERT j->'posts'='{}'::jsonb;
 ASSERT j->'topics'->current_setting('rw.visual.topic')->'items'='[]'::jsonb;
 ASSERT j->'topics'->current_setting('rw.visual.topic')->'choices'='[]'::jsonb;
END $$;
RESET ROLE;
UPDATE private.v2_feature_gate SET enabled=false;
SET LOCAL ROLE anon;
DO $$ BEGIN ASSERT public.v2_home_visuals('{}','{}') IS NULL; END $$;
ROLLBACK;
SELECT 'V2 HOME VISUALS PASS' AS result;
