BEGIN;
-- Own current bookmark evidence and bounded public candidates, no private account identifiers.
CREATE FUNCTION public.v2_rf1_inputs() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 WITH saved AS (
 SELECT p.id,p.published_version_id AS v,b.created_at FROM private.v2_bookmarks b JOIN private.v2_posts p ON p.id=b.post_id
 WHERE b.actor_id=u AND b.created_at>=now()-interval '90 days' AND private.v2_visible_version(p.published_version_id,false)
 ORDER BY b.created_at DESC,p.id LIMIT 200
 ), signals AS (
 SELECT s.id,s.created_at,coalesce((SELECT jsonb_agg(e.item_id ORDER BY e.item_id) FROM private.v2_discovery_items(s.v) e),'[]'::jsonb) AS items FROM saved s
 ), interest AS (
 SELECT DISTINCT e.item_id FROM saved s CROSS JOIN LATERAL private.v2_discovery_items(s.v) e
 ), candidates AS (
 SELECT p.*,coalesce((SELECT jsonb_agg(e.item_id ORDER BY e.item_id) FROM private.v2_discovery_items(p.version_id) e),'[]'::jsonb) AS items,
 EXISTS(SELECT 1 FROM private.v2_follows f JOIN private.v2_author_profiles a ON a.user_id=f.author_id WHERE f.follower_id=u AND a.handle=p.handle) AS followed,
 (SELECT count(*) FROM private.v2_discovery_items(p.version_id) e JOIN interest i USING(item_id)) AS overlap
 FROM private.v2_discovery_posts() p
 WHERE NOT EXISTS(SELECT 1 FROM private.v2_bookmarks b WHERE b.actor_id=u AND b.post_id=p.id)
 ORDER BY p.published_at DESC,p.id LIMIT 500
 ), pool AS (
 SELECT c.*,(SELECT count(*) FROM private.v2_reactions r WHERE r.version_id=c.version_id AND private.v2_community_active(r.actor_id)) AS likes,
 (SELECT count(*) FROM private.v2_bookmarks b WHERE b.post_id=c.id AND private.v2_community_active(b.actor_id)) AS saves
 FROM candidates c ORDER BY followed DESC,overlap DESC,published_at DESC,id LIMIT 100
 )
 SELECT jsonb_build_object('referenceTime',now(),'signals',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at,s.id) FROM signals s),'[]'::jsonb),
 'candidates',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.followed DESC,p.overlap DESC,p.published_at DESC,p.id) FROM pool p),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_rf1_inputs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_rf1_inputs() TO authenticated;
COMMIT;
