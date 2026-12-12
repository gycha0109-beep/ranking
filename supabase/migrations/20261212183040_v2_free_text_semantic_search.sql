BEGIN;
-- Service-only free-text query retrieval, no stored user query or raw scores returned.
CREATE FUNCTION public.v2_search_embedding(p_model text,p_embedding extensions.vector(384),p_limit integer DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,private,public,extensions,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF p_embedding IS NULL OR extensions.vector_dims(p_embedding)<>384 OR extensions.vector_norm(p_embedding)<=0 THEN
 RAISE EXCEPTION 'invalid query embedding' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.v2_embedding_models WHERE model_key=p_model AND enabled) THEN RETURN '[]'::jsonb; END IF;
 WITH hits AS (
 SELECT p.*,1-(e.embedding OPERATOR(extensions.<=>) p_embedding) AS similarity
 FROM private.v2_version_embeddings e JOIN private.v2_discovery_posts() p ON p.version_id=e.version_id
 WHERE e.model_key=p_model AND e.input_hash=private.v2_embedding_hash(e.version_id)
 AND private.v2_embedding_eligible(e.version_id,p_model)
 ORDER BY e.embedding OPERATOR(extensions.<=>) p_embedding,p.id LIMIT 100
 ), diverse AS (
 SELECT *,row_number() OVER(PARTITION BY handle ORDER BY similarity DESC,id) AS author_position
 FROM hits WHERE similarity>=0.80
 )
 SELECT coalesce(jsonb_agg((to_jsonb(x)-ARRAY['similarity','author_position'])||jsonb_build_object('reason','semantic_candidate') ORDER BY similarity DESC,id),'[]'::jsonb)
 INTO result FROM (SELECT * FROM diverse WHERE author_position<=2 ORDER BY similarity DESC,id LIMIT least(greatest(coalesce(p_limit,24),1),24)) x;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_search_embedding(text,extensions.vector,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_search_embedding(text,extensions.vector,integer) TO service_role;
COMMIT;
