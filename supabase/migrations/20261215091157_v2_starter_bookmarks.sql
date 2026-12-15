-- Private personal bookmarks for starter articles. No votes or public counts.
BEGIN;
CREATE TABLE private.v2_starter_bookmarks (
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  starter_id text NOT NULL REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (actor_id,starter_id)
);
CREATE INDEX v2_starter_bookmarks_recent ON private.v2_starter_bookmarks(actor_id,created_at DESC,starter_id);
CREATE INDEX v2_starter_bookmarks_document ON private.v2_starter_bookmarks(starter_id);
ALTER TABLE private.v2_starter_bookmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_starter_bookmarks FROM PUBLIC,anon,authenticated;

-- Public wrapper is invoker; the unexposed helper scopes every action to the verified actor.
CREATE FUNCTION v2_starter.actor_bookmarks(p_mode text,p_id text,p_enabled boolean,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE u uuid:=private.v2_actor();
        starter text:=upper(p_id);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM v2_starter.read_gate WHERE singleton AND enabled) THEN
    RAISE EXCEPTION 'starter catalog unavailable' USING ERRCODE='P0002';
  END IF;
  IF p_mode='list' THEN
    IF p_id IS NOT NULL OR p_enabled IS NOT NULL OR p_offset IS NULL OR p_limit IS NULL
        OR p_offset NOT BETWEEN 0 AND 10000 OR p_limit NOT BETWEEN 1 AND 30 THEN
      RAISE EXCEPTION 'invalid bookmark page' USING ERRCODE='22023';
    END IF;
    RETURN (
      WITH page AS (
        SELECT d.id,d.title,d.category,d.kind AS type,b.created_at
        FROM private.v2_starter_bookmarks b JOIN v2_starter.documents d ON d.id=b.starter_id
        WHERE b.actor_id=u ORDER BY b.created_at DESC,b.starter_id LIMIT p_limit OFFSET p_offset
      )
      SELECT jsonb_build_object(
        'items',coalesce((SELECT jsonb_agg(to_jsonb(p)-'created_at' ORDER BY p.created_at DESC,p.id) FROM page p),'[]'::jsonb),
        'total',(SELECT count(*) FROM private.v2_starter_bookmarks b WHERE b.actor_id=u)
      )
    );
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('state','set')
      OR p_offset IS NOT NULL OR p_limit IS NOT NULL OR p_id IS NULL
      OR length(p_id)<>5 OR starter !~ '^RW[0-9]{3}$'
      OR (p_mode='set') IS DISTINCT FROM (p_enabled IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid bookmark action' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM v2_starter.documents WHERE id=starter) THEN
    RAISE EXCEPTION 'starter article unavailable' USING ERRCODE='P0002';
  END IF;
  IF p_mode='set' THEN
    IF p_enabled THEN
      INSERT INTO private.v2_starter_bookmarks(actor_id,starter_id) VALUES(u,starter)
        ON CONFLICT (actor_id,starter_id) DO NOTHING;
    ELSE
      DELETE FROM private.v2_starter_bookmarks WHERE actor_id=u AND starter_id=starter;
    END IF;
  END IF;
  RETURN jsonb_build_object('saved',EXISTS(
    SELECT 1 FROM private.v2_starter_bookmarks WHERE actor_id=u AND starter_id=starter
  ));
END $f$;

CREATE FUNCTION public.v2_starter_bookmarks(p_mode text,p_id text,p_enabled boolean,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.actor_bookmarks(p_mode,p_id,p_enabled,p_offset,p_limit)
$f$;
REVOKE ALL ON FUNCTION v2_starter.actor_bookmarks(text,text,boolean,integer,integer),
  public.v2_starter_bookmarks(text,text,boolean,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION v2_starter.actor_bookmarks(text,text,boolean,integer,integer),
  public.v2_starter_bookmarks(text,text,boolean,integer,integer) TO authenticated;
COMMIT;
