BEGIN;
-- Presentation-only projection. Existing browse/ranking contracts are unchanged.
CREATE FUNCTION private.v2_visual_item(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public,private,pg_temp AS $$
 SELECT jsonb_build_object('id',i.id,'label',i.title,'image_url',
  CASE WHEN i.image_moderation_status IN ('clean','suggestive')
    AND (i.image_url ~ '^https://[^/?#[:space:]@]+/' OR i.image_url ~ '^/v2-demo/[a-z0-9-]+[.]webp$')
  THEN i.image_url ELSE NULL END)
 FROM public.items i WHERE i.id=p_id AND private.v2_item_eligible(i.id)
$$;
CREATE FUNCTION public.v2_home_visuals(p_versions uuid[] DEFAULT '{}',p_topics uuid[] DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE post_data jsonb; topic_data jsonb:='{}'; t uuid; input jsonb; snap jsonb; cards jsonb; choices jsonb; total integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled) THEN RETURN NULL; END IF;
 IF coalesce(cardinality(p_versions),0)>24 OR coalesce(cardinality(p_topics),0)>6 THEN
  RAISE EXCEPTION 'visual projection limit' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(jsonb_object_agg(v.id::text,coalesce((
  SELECT jsonb_agg(jsonb_build_object('label',e.authored_label,'rank',e.position,'image_url',
   private.v2_visual_item(coalesce(e.canonical_item_id,q.resolved_item_id))->'image_url') ORDER BY e.position)
  FROM private.v2_post_entries e LEFT JOIN private.v2_item_proposals q ON q.id=e.proposal_id AND q.state='resolved'
  WHERE e.version_id=v.id AND e.position<=3),'[]'::jsonb)),'{}'::jsonb)
 INTO post_data FROM private.v2_post_versions v
 WHERE v.id=ANY(p_versions) AND private.v2_visible_version(v.id,false);
 FOR t IN SELECT DISTINCT x FROM unnest(p_topics) x WHERE x IS NOT NULL LOOP
  input:=private.v2_topic_input(t);
  IF jsonb_array_length(input->'members')=0 THEN CONTINUE; END IF;
  SELECT s.result INTO snap FROM private.v2_topic_snapshots s WHERE s.topic_id=t
    AND s.input_hash=private.v2_topic_input_hash(input) AND s.algorithm_version='pairwise-shrinkage-v1-experimental';
  SELECT coalesce(jsonb_agg(private.v2_visual_item((r.item->>'id')::uuid)||jsonb_build_object('rank',r.item->'rank') ORDER BY r.ord),'[]'::jsonb)
  INTO cards FROM jsonb_array_elements(coalesce(snap->'items','[]'::jsonb)) WITH ORDINALITY r(item,ord)
  WHERE r.ord<=3 AND r.item->>'status'='ranked' AND private.v2_item_eligible((r.item->>'id')::uuid);
  -- First authored position only; unresolved first choices are not inferred from lower positions.
  WITH counts AS (
   SELECT coalesce(e.canonical_item_id,q.resolved_item_id) AS item_id,count(*)::integer AS n
   FROM jsonb_array_elements(input->'members') m
   JOIN private.v2_post_entries e ON e.version_id=(m->>'versionId')::uuid AND e.position=1
   LEFT JOIN private.v2_item_proposals q ON q.id=e.proposal_id AND q.state='resolved'
   WHERE (m->>'selected')::boolean AND private.v2_item_eligible(coalesce(e.canonical_item_id,q.resolved_item_id))
   GROUP BY 1
  ), top_choices AS (SELECT * FROM counts ORDER BY n DESC,item_id LIMIT 2)
  SELECT coalesce((SELECT sum(n) FROM counts),0),
    coalesce((SELECT jsonb_agg(private.v2_visual_item(item_id)||jsonb_build_object('count',n) ORDER BY n DESC,item_id) FROM top_choices),'[]'::jsonb)
  INTO total,choices;
  topic_data:=topic_data||jsonb_build_object(t::text,jsonb_build_object('items',cards,'choices',CASE WHEN total>=3 AND jsonb_array_length(choices)>=2 THEN choices ELSE '[]'::jsonb END,'first_choice_total',total));
 END LOOP;
 RETURN jsonb_build_object('posts',post_data,'topics',topic_data);
END $$;
REVOKE ALL ON FUNCTION private.v2_visual_item(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_home_visuals(uuid[],uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_home_visuals(uuid[],uuid[]) TO anon,authenticated,service_role;
COMMIT;
