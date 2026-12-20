-- Starter recommendations are article-level reactions, never votes or citizen rankings.
BEGIN;
CREATE TABLE private.v2_starter_recommendations (
  starter_id text NOT NULL REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(starter_id,actor_id)
);
CREATE INDEX v2_starter_recommendations_actor ON private.v2_starter_recommendations(actor_id);
ALTER TABLE private.v2_starter_recommendations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_starter_recommendations FROM PUBLIC,anon,authenticated;

-- Public payload is a count only. Suppress reactions from suspended profiles
-- using the same rule as personal-ranking recommendations.
CREATE FUNCTION v2_starter.recommendation_count(p_id text) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT (SELECT count(*) FROM private.v2_starter_recommendations r
   WHERE r.starter_id=d.id AND private.v2_community_active(r.actor_id))
 FROM v2_starter.documents d
 JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
 JOIN private.v2_feature_gate v ON v.singleton AND v.enabled
 WHERE length(p_id)=5 AND d.id=upper(p_id)
$f$;
CREATE FUNCTION v2_starter.actor_recommendation(p_id text,p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE u uuid:=private.v2_actor();
        starter text:=upper(p_id);
BEGIN
 IF p_id IS NULL OR length(p_id)<>5 OR starter !~ '^RW[0-9]{3}$' THEN
   RAISE EXCEPTION 'invalid article' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM v2_starter.documents d JOIN v2_starter.read_gate g ON g.singleton AND g.enabled WHERE d.id=starter) THEN
   RAISE EXCEPTION 'starter article unavailable' USING ERRCODE='P0002';
 END IF;
 IF p_enabled IS TRUE THEN
   INSERT INTO private.v2_starter_recommendations(starter_id,actor_id) VALUES(starter,u) ON CONFLICT DO NOTHING;
 ELSIF p_enabled IS FALSE THEN
   DELETE FROM private.v2_starter_recommendations WHERE starter_id=starter AND actor_id=u;
 END IF;
 RETURN jsonb_build_object('recommended',EXISTS(
   SELECT 1 FROM private.v2_starter_recommendations WHERE starter_id=starter AND actor_id=u
 ),'count',v2_starter.recommendation_count(starter));
END $f$;

CREATE FUNCTION public.v2_starter_recommendation_count(p_id text) RETURNS bigint
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.recommendation_count(p_id)
$f$;
CREATE FUNCTION public.v2_starter_recommendation(p_id text,p_enabled boolean) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.actor_recommendation(p_id,p_enabled)
$f$;
REVOKE ALL ON FUNCTION v2_starter.recommendation_count(text),
  public.v2_starter_recommendation_count(text),v2_starter.actor_recommendation(text,boolean),
  public.v2_starter_recommendation(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.recommendation_count(text),public.v2_starter_recommendation_count(text)
  TO anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.actor_recommendation(text,boolean),public.v2_starter_recommendation(text,boolean)
  TO authenticated;
COMMIT;
