BEGIN;
SELECT set_config('rw.rf1.v',(SELECT published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.v2_rf1_inputs(); RAISE EXCEPTION 'anonymous input access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$
DECLARE j jsonb; v uuid:=current_setting('rw.rf1.v')::uuid;
BEGIN
 ASSERT public.v2_set_interaction(v,'save',true);
 ASSERT public.v2_set_follow('author-a',true);
 j:=public.v2_rf1_inputs();
 ASSERT jsonb_array_length(j->'signals')=1;
 ASSERT jsonb_array_length(j->'signals'->0->'items')=2;
 ASSERT jsonb_array_length(j->'candidates')=3;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'candidates') x WHERE x->>'version_id'=v::text OR x ? 'author_id');
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'candidates') x WHERE x->>'title'='RPG stories' AND (x->>'followed')::boolean AND (x->>'overlap')::int=2);
 ASSERT NOT public.v2_set_interaction(v,'save',false);
 ASSERT jsonb_array_length(public.v2_rf1_inputs()->'signals')=0;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 ASSERT jsonb_array_length(public.v2_rf1_inputs()->'signals')=0;
 PERFORM public.v2_hide_post((public.v2_get_public_post('author-a','games')->>'id')::uuid);
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_rf1_inputs()->'candidates') x WHERE x->>'version_id'=current_setting('rw.rf1.v'));
END $$;
ROLLBACK;
SELECT 'V2 RF1 INPUT CONTRACT PASS' AS result;
