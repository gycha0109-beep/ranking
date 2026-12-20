BEGIN;
SELECT set_config('rw.query.v',(SELECT published_version_id::text FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id WHERE a.handle='author-a' AND p.slug='games'),true);
SELECT set_config('rw.query.model','dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50',true);
SELECT set_config('rw.query.vec','[1,'||repeat('0,',382)||'0]',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.v2_search_embedding(current_setting('rw.query.model'),current_setting('rw.query.vec')::extensions.vector); RAISE EXCEPTION 'anon allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 ASSERT public.v2_search_embedding(current_setting('rw.query.model'),current_setting('rw.query.vec')::extensions.vector)='[]'::jsonb;
END $$;
RESET ROLE;
UPDATE private.v2_embedding_models SET enabled=true WHERE model_key=current_setting('rw.query.model');
INSERT INTO private.v2_version_embeddings(version_id,model_key,input_hash,embedding,query_embedding)
SELECT v,current_setting('rw.query.model'),private.v2_embedding_hash(v),current_setting('rw.query.vec')::extensions.vector,current_setting('rw.query.vec')::extensions.vector
FROM (SELECT current_setting('rw.query.v')::uuid AS v) x;
SET LOCAL ROLE service_role;
DO $$ DECLARE j jsonb; BEGIN
 j:=public.v2_search_embedding(current_setting('rw.query.model'),current_setting('rw.query.vec')::extensions.vector);
 ASSERT jsonb_array_length(j)=1;
 ASSERT j->0->>'version_id'=current_setting('rw.query.v');
 ASSERT j->0->>'reason'='semantic_candidate';
 ASSERT NOT (j->0 ? 'similarity' OR j->0 ? 'embedding' OR j->0 ? 'author_id');
 BEGIN PERFORM public.v2_search_embedding(current_setting('rw.query.model'),'[1,0]'::extensions.vector); RAISE EXCEPTION 'bad dimension'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 PERFORM public.v2_hide_post((public.v2_get_public_post('author-a','games')->>'id')::uuid);
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 ASSERT public.v2_search_embedding(current_setting('rw.query.model'),current_setting('rw.query.vec')::extensions.vector)='[]'::jsonb;
END $$;
ROLLBACK;
SELECT 'V2 FREE TEXT SEARCH CONTRACT PASS' AS result;
