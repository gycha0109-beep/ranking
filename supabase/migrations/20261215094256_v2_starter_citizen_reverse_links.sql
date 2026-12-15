-- Show only independently approved and still qualifying source articles on a public citizen topic.
BEGIN;
CREATE FUNCTION v2_starter.visible_topic_sources(p_topic uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.id),'[]'::jsonb)
 FROM (
   SELECT d.id,d.title
   FROM private.v2_starter_citizen_topics a
   JOIN v2_starter.documents d ON d.id=a.starter_id AND d.kind='참여'
   JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
   JOIN private.v2_feature_gate f ON f.singleton AND f.enabled
   WHERE a.topic_id=p_topic AND private.v2_starter_active_topic_source(d.id,a.topic_id)
   ORDER BY d.id LIMIT 12
 ) z
$f$;
CREATE FUNCTION public.v2_starter_topic_sources(p_topic uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.visible_topic_sources(p_topic)
$f$;
REVOKE ALL ON FUNCTION v2_starter.visible_topic_sources(uuid),public.v2_starter_topic_sources(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.visible_topic_sources(uuid),public.v2_starter_topic_sources(uuid) TO anon,authenticated;
COMMIT;
