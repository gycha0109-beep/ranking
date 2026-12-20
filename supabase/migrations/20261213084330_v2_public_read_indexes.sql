BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS v2_posts_published_version_idx
 ON private.v2_posts(published_version_id) WHERE published_version_id IS NOT NULL;

-- Read live visibility in one set-based pass; no stale public cache.
-- Keep the same member order, normalized entries, snapshot hash and public DTO.
CREATE OR REPLACE FUNCTION public.v2_browse(p_query text DEFAULT '',p_limit integer DEFAULT 24) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 WITH terms AS (SELECT lower(left(coalesce(p_query,''),200)) AS q,least(greatest(coalesce(p_limit,24),1),50) AS lim),
 eligible AS MATERIALIZED (
 SELECT id,title FROM public.items WHERE status='active' AND moderation_status IN ('clean','suggestive')
 ), visible AS MATERIALIZED (
 SELECT p.id,p.author_id,p.slug,p.published_version_id AS version_id
 FROM private.v2_posts p JOIN private.v2_publication_reviews r ON r.version_id=p.published_version_id
 WHERE p.lifecycle='active' AND p.visibility='public' AND r.decision='approved'
 AND EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
 AND NOT EXISTS(SELECT 1 FROM private.v2_post_entries e LEFT JOIN eligible i ON i.id=e.canonical_item_id
 WHERE e.version_id=p.published_version_id AND e.canonical_item_id IS NOT NULL AND i.id IS NULL)
 AND NOT EXISTS(SELECT 1 FROM private.v2_post_entries e JOIN private.v2_item_proposals pr ON pr.id=e.proposal_id
 LEFT JOIN eligible i ON i.id=pr.resolved_item_id
 WHERE e.version_id=p.published_version_id AND (pr.state='rejected' OR (pr.state='resolved' AND i.id IS NULL)))
 AND NOT EXISTS(SELECT 1 FROM public.user_sanctions s JOIN public.user_sanction_states ss ON ss.sanction_id=s.id
 WHERE s.target_user_id=p.author_id AND ss.state='active' AND s.sanction_type='account_suspension'
 AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()))
 ), post_limit AS MATERIALIZED (
 SELECT p.id,a.handle,p.slug,v.id AS version_id,v.title,v.criteria_text,v.created_at AS published_at,
 q.topic_id
 FROM visible p JOIN private.v2_author_profiles a ON a.user_id=p.author_id
 JOIN private.v2_post_versions v ON v.id=p.version_id LEFT JOIN private.v2_verified_questions q ON q.version_id=v.id
 CROSS JOIN terms x WHERE x.q='' OR strpos(lower(v.title||' '||v.criteria_text),x.q)>0
 ORDER BY v.created_at DESC,p.id DESC LIMIT (SELECT lim FROM terms)
 ), posts AS (
 SELECT p.*,(SELECT coalesce(jsonb_agg(e.authored_label ORDER BY e.position),'[]'::jsonb)
 FROM private.v2_post_entries e WHERE e.version_id=p.version_id AND e.position<=4) AS preview FROM post_limit p
 ), topic_limit AS MATERIALIZED (
 SELECT t.id,t.question,t.created_at,count(*) AS member_count
 FROM private.v2_topics t JOIN private.v2_verified_questions q ON q.topic_id=t.id
 JOIN visible p ON p.version_id=q.version_id CROSS JOIN terms x
 WHERE x.q='' OR strpos(lower((t.question->>'subject')||' '||(t.question->>'intent')),x.q)>0
 GROUP BY t.id,t.question,t.created_at
 ORDER BY count(*) DESC,t.created_at DESC,t.id LIMIT (SELECT lim FROM terms)
 ), members AS MATERIALIZED (
 SELECT t.id AS topic_id,p.id AS post_id,p.version_id,p.author_id,c.post_id IS NOT NULL AS selected
 FROM topic_limit t JOIN private.v2_verified_questions q ON q.topic_id=t.id JOIN visible p ON p.version_id=q.version_id
 LEFT JOIN private.v2_topic_choices c ON c.topic_id=t.id AND c.author_id=p.author_id AND c.post_id=p.id
 ), entry_order AS (
 SELECT m.version_id,i.id AS item_id,min(e.position) AS first_position
 FROM members m JOIN private.v2_post_entries e ON e.version_id=m.version_id
 LEFT JOIN private.v2_item_proposals pr ON pr.id=e.proposal_id AND pr.state='resolved'
 JOIN eligible i ON i.id=coalesce(e.canonical_item_id,pr.resolved_item_id)
 GROUP BY m.version_id,i.id
 ), item_lists AS (
 SELECT version_id,jsonb_agg(item_id ORDER BY first_position) AS item_ids FROM entry_order GROUP BY version_id
 ), inputs AS (
 SELECT m.topic_id,jsonb_build_object('members',jsonb_agg(jsonb_build_object(
 'postId',m.post_id,'versionId',m.version_id,'authorId',m.author_id,'selected',m.selected,
 'itemIds',coalesce(l.item_ids,'[]'::jsonb)) ORDER BY m.post_id)) AS data
 FROM members m LEFT JOIN item_lists l ON l.version_id=m.version_id GROUP BY m.topic_id
 ), topics AS (
 SELECT t.*,CASE WHEN s.result IS NULL THEN 'updating' WHEN s.result->>'state'='ranked' THEN 'live' ELSE 'provisional' END AS state,
 coalesce(s.result->'items','[]'::jsonb) AS ranking
 FROM topic_limit t JOIN inputs i ON i.topic_id=t.id LEFT JOIN private.v2_topic_snapshots s
 ON s.topic_id=t.id AND s.input_hash=private.v2_topic_input_hash(i.data) AND s.algorithm_version='pairwise-shrinkage-v1-experimental'
 )
 SELECT jsonb_build_object('posts',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.published_at DESC,p.id DESC) FROM posts p),'[]'::jsonb),
 'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'question',t.question,'member_count',t.member_count,'state',t.state,
 'preview',(SELECT coalesce(jsonb_agg(jsonb_build_object('label',i.title,'rank',r.item->'rank') ORDER BY r.ord),'[]'::jsonb)
 FROM jsonb_array_elements(t.ranking) WITH ORDINALITY r(item,ord) JOIN eligible i ON i.id=(r.item->>'id')::uuid
 WHERE r.ord<=3 AND r.item->>'status'='ranked')) ORDER BY t.member_count DESC,t.created_at DESC,t.id) FROM topics t),'[]'::jsonb))
 WHERE EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
$$;
COMMIT;
