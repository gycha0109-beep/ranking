BEGIN;
-- Read-only discovery projections. Similarity is retrieval evidence, never a merge decision.
CREATE FUNCTION private.v2_discovery_posts() RETURNS TABLE(id uuid,handle text,slug text,version_id uuid,title text,criteria_text text,published_at timestamptz,preview jsonb,topic_id uuid)
LANGUAGE sql STABLE SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT p.id,a.handle,p.slug,v.id,v.title,v.criteria_text,v.created_at,
 (SELECT coalesce(jsonb_agg(e.authored_label ORDER BY e.position),'[]'::jsonb) FROM private.v2_post_entries e WHERE e.version_id=v.id AND e.position<=4),
 (SELECT q.topic_id FROM private.v2_verified_questions q WHERE q.version_id=v.id)
 FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id
 JOIN private.v2_post_versions v ON v.id=p.published_version_id
 WHERE private.v2_visible_version(v.id,false)
$$;
CREATE FUNCTION private.v2_discovery_items(v uuid) RETURNS TABLE(item_id uuid,rank_position integer)
LANGUAGE sql STABLE SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT coalesce(e.canonical_item_id,p.resolved_item_id),min(e.position)::integer
 FROM private.v2_post_entries e LEFT JOIN private.v2_item_proposals p ON p.id=e.proposal_id AND p.state='resolved'
 WHERE e.version_id=v AND private.v2_item_eligible(coalesce(e.canonical_item_id,p.resolved_item_id))
 GROUP BY coalesce(e.canonical_item_id,p.resolved_item_id)
$$;
CREATE FUNCTION public.v2_related_posts(p_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,extensions,pg_temp AS $$
 WITH src AS (SELECT * FROM private.v2_discovery_posts() WHERE version_id=p_version),
 model AS (SELECT e.* FROM private.v2_version_embeddings e JOIN private.v2_embedding_models m ON m.model_key=e.model_key AND m.enabled
 WHERE e.version_id=p_version AND e.input_hash=private.v2_embedding_hash(p_version)
 ORDER BY (e.model_key LIKE 'dragonkue/%') DESC,e.model_key LIMIT 1),
 pool AS (
 SELECT p.*, (s.topic_id IS NOT NULL AND s.topic_id=p.topic_id) AS same_topic,
 (SELECT count(*) FROM private.v2_discovery_items(p.version_id) i JOIN private.v2_discovery_items(p_version) j USING(item_id)) AS overlap,
 (SELECT 1-(e.embedding OPERATOR(extensions.<=>) m.query_embedding) FROM model m JOIN private.v2_version_embeddings e ON e.model_key=m.model_key AND e.version_id=p.version_id
 WHERE e.input_hash=private.v2_embedding_hash(p.version_id)) AS similarity
 FROM src s CROSS JOIN private.v2_discovery_posts() p WHERE p.version_id<>p_version
 ), scored AS (
 SELECT *,CASE WHEN same_topic THEN 'same_question' WHEN overlap>0 THEN 'shared_items' ELSE 'semantic_candidate' END AS reason,
 CASE WHEN same_topic THEN 3 ELSE 0 END+least(overlap,5)*0.25+coalesce(similarity,0) AS score
 FROM pool WHERE same_topic OR overlap>0 OR similarity>=0.80
 ), diverse AS (
 SELECT *,row_number() OVER(PARTITION BY handle ORDER BY score DESC,published_at DESC,id) AS author_position FROM scored
 )
 SELECT coalesce(jsonb_agg(to_jsonb(x)-ARRAY['same_topic','overlap','similarity','score','author_position'] ORDER BY score DESC,published_at DESC,id),'[]'::jsonb)
 FROM (SELECT * FROM diverse WHERE author_position<=2 ORDER BY score DESC,published_at DESC,id LIMIT 12) x
$$;
CREATE FUNCTION public.v2_get_item(p_item uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT jsonb_build_object('id',i.id,'title',i.title,'slug',i.slug,'item_type',i.item_type,
 'posts',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.published_at DESC,x.id),'[]'::jsonb)
 FROM (SELECT p.*,e.rank_position AS "position" FROM private.v2_discovery_posts() p CROSS JOIN LATERAL private.v2_discovery_items(p.version_id) e
 WHERE e.item_id=i.id ORDER BY p.published_at DESC,p.id LIMIT 24) x),
 'topics',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.rank,x.id),'[]'::jsonb)
 FROM (SELECT t.id,t.question,(r.item->>'rank')::integer AS rank,(r.item->>'support')::integer AS support
 FROM private.v2_topics t JOIN private.v2_topic_snapshots s ON s.topic_id=t.id AND s.algorithm_version='pairwise-shrinkage-v1-experimental'
 AND s.input_hash=private.v2_topic_input_hash(private.v2_topic_input(t.id))
 CROSS JOIN LATERAL jsonb_array_elements(s.result->'items') r(item)
 WHERE r.item->>'id'=i.id::text AND r.item->>'status'='ranked' ORDER BY rank,t.id LIMIT 24) x))
 FROM public.items i WHERE i.id=p_item AND private.v2_item_eligible(i.id) AND EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
$$;
-- Private self-view only. Explicit author-selected current rankings, not inferred personal traits.
CREATE FUNCTION public.v2_my_taste() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 WITH chosen AS (
 SELECT t.id AS topic_id,t.question,p.published_version_id AS version_id
 FROM private.v2_topic_choices c JOIN private.v2_posts p ON p.id=c.post_id AND p.author_id=u
 JOIN private.v2_verified_questions q ON q.version_id=p.published_version_id AND q.topic_id=c.topic_id
 JOIN private.v2_topics t ON t.id=c.topic_id
 WHERE c.author_id=u AND private.v2_visible_version(p.published_version_id,false)
 ), entries AS (
 SELECT c.topic_id,c.question,e.item_id,e.rank_position FROM chosen c CROSS JOIN LATERAL private.v2_discovery_items(c.version_id) e
 ), eligible AS (
 SELECT * FROM entries e WHERE EXISTS(SELECT 1 FROM entries x WHERE x.topic_id=e.topic_id GROUP BY x.topic_id HAVING count(*)>=2)
 )
 SELECT jsonb_build_object('topic_count',(SELECT count(DISTINCT topic_id) FROM eligible),
 'subjects',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.count DESC,x.subject),'[]'::jsonb)
 FROM (SELECT question->>'subject' AS subject,count(DISTINCT topic_id) AS count FROM eligible GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 12) x),
 'items',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.appearances DESC,x.first_places DESC,x.title,x.id),'[]'::jsonb)
 FROM (SELECT i.id,i.title,count(*) AS appearances,count(*) FILTER(WHERE e.rank_position=1) AS first_places
 FROM eligible e JOIN public.items i ON i.id=e.item_id GROUP BY i.id,i.title ORDER BY appearances DESC,first_places DESC,i.title,i.id LIMIT 20) x))
 INTO result;
 RETURN result;
END $$;
-- Prefill from the actual current snapshot, with no implicit publication or contribution.
CREATE FUNCTION public.v2_topic_prefill(p_topic uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); t jsonb; e jsonb; n integer;
BEGIN
 t:=public.v2_get_topic(p_topic);
 IF t IS NULL OR t->>'state'<>'live' THEN RAISE EXCEPTION 'current ranking unavailable' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('item_id',x.id,'label',x.title,'note','') ORDER BY x.ord),'[]'::jsonb),count(*)
 INTO e,n FROM (
 SELECT i.id,i.title,r.ord FROM jsonb_array_elements(t->'ranking'->'items') WITH ORDINALITY r(item,ord)
 JOIN public.items i ON i.id=(r.item->>'id')::uuid
 WHERE r.item->>'status'='ranked' AND private.v2_item_eligible(i.id)
 ORDER BY r.ord LIMIT 31) x;
 IF n NOT BETWEEN 2 AND 30 THEN RAISE EXCEPTION 'ranking outside editor capacity' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('title',left((t->'question'->>'subject')||' · '||(t->'question'->>'intent'),200),
 'criteria_text',left((t->'question'->>'intent')||E'\n'||(t->'question'->'limits')::text,2000),
 'entries',e,'topic_id',p_topic);
END $$;
REVOKE ALL ON FUNCTION private.v2_discovery_posts(),private.v2_discovery_items(uuid),public.v2_related_posts(uuid),public.v2_get_item(uuid),public.v2_my_taste(),public.v2_topic_prefill(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_related_posts(uuid),public.v2_get_item(uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_my_taste(),public.v2_topic_prefill(uuid) TO authenticated;
COMMIT;
