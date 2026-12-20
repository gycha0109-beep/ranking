-- Explicit reader-origin link. This is not a review decision, topic assignment, vote, or aggregate.
BEGIN;
CREATE TABLE private.v2_starter_post_sources (
  post_id uuid PRIMARY KEY REFERENCES private.v2_posts(id) ON DELETE CASCADE,
  starter_id text NOT NULL REFERENCES v2_starter.documents(id) ON DELETE RESTRICT,
  linked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX v2_starter_post_sources_article ON private.v2_starter_post_sources(starter_id,post_id);
ALTER TABLE private.v2_starter_post_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_starter_post_sources FROM PUBLIC, anon, authenticated;

-- Elevated implementation stays in the unexposed catalog schema. Authorization
-- stays in the existing V2 actor and publishing functions, not in client claims.
CREATE FUNCTION v2_starter.create_from_article(p_id text,p_slug text,p_request_key text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $write$
DECLARE u uuid:=private.v2_actor();
        starter text:=upper(p_id);
        saved_source text;
        new_post uuid;
BEGIN
  IF p_id IS NULL OR length(p_id)<>5 OR starter !~ '^RW[0-9]{3}$' THEN
    RAISE EXCEPTION 'invalid starter article' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM v2_starter.documents d
      JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
      WHERE d.id=starter AND d.kind IN ('편집','참여')) THEN
    RAISE EXCEPTION 'starter article unavailable' USING ERRCODE='P0002';
  END IF;
  -- Identical lock key to v2_create_post so retries and ordinary drafts serialize.
  PERFORM pg_advisory_xact_lock(hashtextextended('rwv2:create:'||u::text,0));
  SELECT s.starter_id INTO saved_source
    FROM private.v2_create_requests q LEFT JOIN private.v2_starter_post_sources s ON s.post_id=q.post_id
    WHERE q.author_id=u AND q.request_key=p_request_key;
  IF FOUND AND saved_source IS DISTINCT FROM starter THEN
    RAISE EXCEPTION 'idempotency conflict' USING ERRCODE='23505';
  END IF;
  new_post:=public.v2_create_post(p_slug,p_request_key,NULL);
  INSERT INTO private.v2_starter_post_sources(post_id,starter_id) VALUES (new_post,starter)
    ON CONFLICT(post_id) DO NOTHING;
  RETURN new_post;
END $write$;

CREATE FUNCTION v2_starter.visible_reader_posts(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $read$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]'::jsonb)
 FROM (
   SELECT p.id,p.slug,v.title,a.handle,v.created_at
   FROM private.v2_starter_post_sources s
   JOIN v2_starter.documents d ON d.id=s.starter_id AND d.kind IN ('편집','참여')
   JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
   JOIN private.v2_posts p ON p.id=s.post_id
   JOIN private.v2_post_versions v ON v.id=p.published_version_id
   JOIN private.v2_author_profiles a ON a.user_id=p.author_id
   WHERE length(p_id)=5 AND s.starter_id=upper(p_id)
     AND private.v2_visible_version(v.id,false)
   ORDER BY v.created_at DESC,p.id DESC
   LIMIT 12
 ) q
$read$;

CREATE FUNCTION v2_starter.visible_origin(p_post uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $read$
 SELECT jsonb_build_object('id',d.id,'title',d.title)
 FROM private.v2_starter_post_sources s
 JOIN v2_starter.documents d ON d.id=s.starter_id
 JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
 JOIN private.v2_posts p ON p.id=s.post_id
 WHERE s.post_id=p_post AND private.v2_visible_version(p.published_version_id,false)
$read$;

CREATE FUNCTION public.v2_starter_create_post(p_id text,p_slug text,p_request_key text) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.create_from_article(p_id,p_slug,p_request_key)
$f$;
CREATE FUNCTION public.v2_starter_reader_posts(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.visible_reader_posts(p_id)
$f$;
CREATE FUNCTION public.v2_starter_post_origin(p_post uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.visible_origin(p_post)
$f$;

REVOKE ALL ON FUNCTION v2_starter.create_from_article(text,text,text),public.v2_starter_create_post(text,text,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.create_from_article(text,text,text),public.v2_starter_create_post(text,text,text)
  TO authenticated;
REVOKE ALL ON FUNCTION v2_starter.visible_reader_posts(text),v2_starter.visible_origin(uuid),
  public.v2_starter_reader_posts(text),public.v2_starter_post_origin(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.visible_reader_posts(text),v2_starter.visible_origin(uuid),
  public.v2_starter_reader_posts(text),public.v2_starter_post_origin(uuid) TO anon,authenticated;
COMMIT;
