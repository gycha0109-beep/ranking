BEGIN;
-- Bounded public browse projections; never return account UUID, private drafts or raw embeddings.
CREATE FUNCTION public.v2_browse(p_query text DEFAULT '',p_limit integer DEFAULT 24) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 WITH terms AS (SELECT lower(left(coalesce(p_query,''),200)) AS q,least(greatest(coalesce(p_limit,24),1),50) AS lim),
 posts AS (
 SELECT p.id,a.handle,p.slug,v.id AS version_id,v.title,v.criteria_text,v.created_at AS published_at,
 (SELECT coalesce(jsonb_agg(e.authored_label ORDER BY e.position),'[]'::jsonb) FROM private.v2_post_entries e WHERE e.version_id=v.id AND e.position<=4) AS preview,
 (SELECT topic_id FROM private.v2_verified_questions WHERE version_id=v.id) AS topic_id
 FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id
 JOIN private.v2_post_versions v ON v.id=p.published_version_id CROSS JOIN terms x
 WHERE private.v2_visible_version(v.id,false) AND (x.q='' OR strpos(lower(v.title||' '||v.criteria_text),x.q)>0)
 ORDER BY v.created_at DESC,p.id DESC LIMIT (SELECT lim FROM terms)
 ), topics AS (
 SELECT t.id,t.question, t.created_at, m.n AS member_count,
 CASE WHEN s.result IS NULL THEN 'updating' WHEN s.result->>'state'='ranked' THEN 'live' ELSE 'provisional' END AS state,
 coalesce(s.result->'items','[]'::jsonb) AS ranking
 FROM private.v2_topics t CROSS JOIN terms x
 CROSS JOIN LATERAL (SELECT private.v2_topic_input(t.id) AS data) i
 CROSS JOIN LATERAL (SELECT jsonb_array_length(i.data->'members') AS n) m
 LEFT JOIN private.v2_topic_snapshots s ON s.topic_id=t.id AND s.input_hash=private.v2_topic_input_hash(i.data) AND s.algorithm_version='pairwise-shrinkage-v1-experimental'
 WHERE m.n>0 AND (x.q='' OR strpos(lower((t.question->>'subject')||' '||(t.question->>'intent')),x.q)>0)
 ORDER BY m.n DESC,t.created_at DESC,t.id LIMIT (SELECT lim FROM terms)
 )
 SELECT jsonb_build_object('posts',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.published_at DESC,p.id DESC) FROM posts p),'[]'::jsonb),
 'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'question',t.question,'member_count',t.member_count,'state',t.state,
 'preview',(SELECT coalesce(jsonb_agg(jsonb_build_object('label',i.title,'rank',r.item->'rank') ORDER BY r.ord),'[]'::jsonb)
 FROM jsonb_array_elements(t.ranking) WITH ORDINALITY r(item,ord) JOIN public.items i ON i.id=(r.item->>'id')::uuid
 WHERE r.ord<=3 AND r.item->>'status'='ranked' AND private.v2_item_eligible(i.id))) ORDER BY t.member_count DESC,t.created_at DESC,t.id) FROM topics t),'[]'::jsonb))
 WHERE EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
$$;
CREATE FUNCTION public.v2_my_handle() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor();
BEGIN RETURN (SELECT handle FROM private.v2_author_profiles WHERE user_id=u); END $$;
CREATE FUNCTION public.v2_suggest_items(p_query text,p_limit integer DEFAULT 10) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.title,x.id),'[]'::jsonb) FROM (
 SELECT i.id,i.title,i.item_type,i.slug FROM public.items i
 WHERE EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
 AND char_length(btrim(coalesce(p_query,''))) BETWEEN 1 AND 200
 AND private.v2_item_eligible(i.id) AND strpos(lower(i.title),lower(btrim(p_query)))>0
 ORDER BY i.title,i.id LIMIT least(greatest(coalesce(p_limit,10),1),20)
 ) x
$$;
CREATE FUNCTION public.v2_topic_item_labels(p_topic uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT coalesce(jsonb_object_agg(i.id::text,i.title),'{}'::jsonb)
 FROM public.items i WHERE private.v2_item_eligible(i.id) AND EXISTS(
 SELECT 1 FROM private.v2_current_topic_members(p_topic) m WHERE m.item_ids ? i.id::text)
$$;
REVOKE ALL ON FUNCTION public.v2_browse(text,integer),public.v2_my_handle(),public.v2_suggest_items(text,integer),public.v2_topic_item_labels(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_browse(text,integer),public.v2_suggest_items(text,integer),public.v2_topic_item_labels(uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_my_handle() TO authenticated;
CREATE OR REPLACE FUNCTION public.v2_get_public_post(p_handle text,p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp AS $$
  SELECT jsonb_build_object('id',p.id,'handle',a.handle,'slug',p.slug,'version_id',v.id,'version_no',v.version_no,
      'topic_id',(SELECT topic_id FROM private.v2_verified_questions WHERE version_id=v.id),'title',v.title,'criteria_text',v.criteria_text,'body',v.body,'locale',v.locale,'visibility',p.visibility,
      'forked_from_version_id',CASE WHEN private.v2_visible_version(p.forked_from_version_id,false) THEN p.forked_from_version_id ELSE NULL END,
      'entries',(SELECT jsonb_agg(jsonb_build_object('position',e.position,'item_id',coalesce(e.canonical_item_id,q.resolved_item_id),'label',e.authored_label,'note',e.note,'unresolved',e.canonical_item_id IS NULL AND q.resolved_item_id IS NULL) ORDER BY e.position)
        FROM private.v2_post_entries e LEFT JOIN private.v2_item_proposals q ON q.id=e.proposal_id WHERE e.version_id=v.id))
    FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_post_versions v ON v.id=p.published_version_id
    WHERE a.handle=p_handle AND p.slug=p_slug AND private.v2_visible_version(v.id,true)
$$;
COMMIT;
