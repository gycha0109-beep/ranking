-- Starter article to already reviewed citizen question. This never contributes a vote.
BEGIN;
CREATE TABLE private.v2_starter_citizen_topics (
  starter_id text PRIMARY KEY REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE RESTRICT,
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 1000),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE private.v2_starter_citizen_topic_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  starter_id text NOT NULL REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE RESTRICT,
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision text NOT NULL CHECK(decision IN ('link','unlink')),
  reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 1000),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE private.v2_starter_citizen_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v2_starter_citizen_topic_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_starter_citizen_topics,private.v2_starter_citizen_topic_events FROM PUBLIC,anon,authenticated;
CREATE INDEX v2_starter_citizen_topics_topic ON private.v2_starter_citizen_topics(topic_id);
CREATE INDEX v2_starter_citizen_topic_events_starter ON private.v2_starter_citizen_topic_events(starter_id,reviewed_at DESC,id DESC);
CREATE INDEX v2_starter_citizen_topic_events_topic ON private.v2_starter_citizen_topic_events(topic_id);

CREATE FUNCTION private.v2_starter_active_topic_source(p_id text,p_topic uuid,p_exclude uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT EXISTS(
   SELECT 1 FROM private.v2_current_topic_members(p_topic) m
   JOIN private.v2_starter_post_sources s ON s.post_id=m.post_id
   WHERE s.starter_id=p_id AND m.selected AND jsonb_array_length(m.item_ids)>=2
     AND (p_exclude IS NULL OR m.author_id<>p_exclude)
 )
$f$;
REVOKE ALL ON FUNCTION private.v2_starter_active_topic_source(text,uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION v2_starter.visible_citizen_topic(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT jsonb_build_object('topic',CASE WHEN t.value IS NULL THEN NULL ELSE jsonb_build_object(
   'id',t.value->'id','question',t.value->'question','state',t.value->'state',
   'rankedAuthors',CASE WHEN t.value->>'state'='live' THEN t.value->'ranking'->'rankedAuthorCount' ELSE NULL END
 ) END)
 FROM v2_starter.documents d JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
 JOIN private.v2_feature_gate f ON f.singleton AND f.enabled
 LEFT JOIN private.v2_starter_citizen_topics a ON a.starter_id=d.id
 LEFT JOIN LATERAL (
   SELECT public.v2_get_topic(a.topic_id) AS value
   WHERE private.v2_starter_active_topic_source(d.id,a.topic_id)
 ) t ON true
 WHERE d.id=upper(p_id) AND length(p_id)=5 AND d.kind='참여'
$f$;

CREATE FUNCTION v2_starter.review_citizen_topic(p_mode text,p_id text,p_topic uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE u uuid:=private.v2_actor();
        starter text:=upper(p_id);
        old uuid;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF NOT EXISTS(SELECT 1 FROM v2_starter.documents d JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
    WHERE d.id=starter AND length(p_id)=5 AND d.kind='참여') THEN
   RAISE EXCEPTION 'participation starter unavailable' USING ERRCODE='P0002';
 END IF;
 IF p_mode='candidates' THEN
  IF p_topic IS NOT NULL OR p_reason IS NOT NULL THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object(
    'linked',(SELECT topic_id FROM private.v2_starter_citizen_topics WHERE starter_id=starter),
    'candidates',coalesce((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id)
      FROM (
        SELECT id,question FROM private.v2_topics WHERE id IN (
          SELECT DISTINCT q.topic_id FROM private.v2_starter_post_sources s
          JOIN private.v2_posts p ON p.id=s.post_id JOIN private.v2_verified_questions q ON q.version_id=p.published_version_id
          WHERE s.starter_id=starter AND private.v2_starter_active_topic_source(starter,q.topic_id,u)
        )
        ORDER BY id LIMIT 30
      ) t
    ),'[]'::jsonb)
  );
 END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('link','unlink') OR p_topic IS NULL OR p_reason IS NULL
     OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rwv2:starter-citizen:'||starter,0));
 SELECT topic_id INTO old FROM private.v2_starter_citizen_topics WHERE starter_id=starter;
 IF p_mode='link' THEN
  IF NOT private.v2_starter_active_topic_source(starter,p_topic,u) THEN
   RAISE EXCEPTION 'topic no longer eligible' USING ERRCODE='P0002';
  END IF;
  IF old=p_topic THEN RETURN jsonb_build_object('linked',old); END IF;
  IF old IS NOT NULL THEN RAISE EXCEPTION 'unlink reviewed topic first' USING ERRCODE='40001'; END IF;
  INSERT INTO private.v2_starter_citizen_topics(starter_id,topic_id,reviewer_id,reason)
  VALUES(starter,p_topic,u,btrim(p_reason));
  old:=p_topic;
 ELSE
  IF old IS DISTINCT FROM p_topic THEN RAISE EXCEPTION 'existing link changed' USING ERRCODE='40001'; END IF;
  DELETE FROM private.v2_starter_citizen_topics WHERE starter_id=starter;
  old:=NULL;
 END IF;
 INSERT INTO private.v2_starter_citizen_topic_events(starter_id,topic_id,reviewer_id,decision,reason)
 VALUES(starter,p_topic,u,p_mode,btrim(p_reason));
 RETURN jsonb_build_object('linked',old);
END $f$;
CREATE FUNCTION public.v2_starter_citizen_topic(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.visible_citizen_topic(p_id)
$f$;
CREATE FUNCTION public.v2_starter_review_citizen_topic(p_mode text,p_id text,p_topic uuid,p_reason text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.review_citizen_topic(p_mode,p_id,p_topic,p_reason)
$f$;
REVOKE ALL ON FUNCTION v2_starter.visible_citizen_topic(text),public.v2_starter_citizen_topic(text),
 v2_starter.review_citizen_topic(text,text,uuid,text),public.v2_starter_review_citizen_topic(text,text,uuid,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.visible_citizen_topic(text),public.v2_starter_citizen_topic(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.review_citizen_topic(text,text,uuid,text),public.v2_starter_review_citizen_topic(text,text,uuid,text) TO authenticated;
COMMIT;
