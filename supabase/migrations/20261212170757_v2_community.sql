BEGIN;
-- V2 post interactions cannot be represented by the legacy ranking/item foreign keys.
-- Keep storage separate, reuse existing account, sanction and moderation capabilities.
CREATE TABLE private.v2_reactions (
 version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(version_id,actor_id)
);
CREATE INDEX v2_reactions_actor_idx ON private.v2_reactions(actor_id,created_at DESC);
CREATE TABLE private.v2_bookmarks (
 post_id uuid NOT NULL REFERENCES private.v2_posts(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(post_id,actor_id)
);
CREATE INDEX v2_bookmarks_actor_idx ON private.v2_bookmarks(actor_id,created_at DESC);
CREATE TABLE private.v2_follows (
 follower_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(follower_id,author_id),
 CHECK(follower_id<>author_id)
);
CREATE INDEX v2_follows_author_idx ON private.v2_follows(author_id);
CREATE TABLE private.v2_comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 request_key text NOT NULL CHECK(char_length(request_key) BETWEEN 1 AND 128),
 body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 2000),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','hidden','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(actor_id,request_key)
);
CREATE INDEX v2_comments_version_idx ON private.v2_comments(version_id,state,created_at,id);
CREATE INDEX v2_comments_actor_idx ON private.v2_comments(actor_id,created_at DESC);
CREATE TABLE private.v2_comment_reviews (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 comment_id uuid NOT NULL REFERENCES private.v2_comments(id) ON DELETE CASCADE,
 reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 decision text NOT NULL CHECK(decision IN ('approved','rejected','hidden')),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX v2_comment_reviews_comment_idx ON private.v2_comment_reviews(comment_id);
CREATE TABLE private.v2_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('follow','comment')),
 comment_id uuid REFERENCES private.v2_comments(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 CHECK(recipient_id<>actor_id),
 CHECK((kind='comment')=(comment_id IS NOT NULL))
);
CREATE UNIQUE INDEX v2_notification_follow_unique ON private.v2_notifications(recipient_id,actor_id) WHERE kind='follow';
CREATE UNIQUE INDEX v2_notification_comment_unique ON private.v2_notifications(comment_id) WHERE kind='comment';
CREATE INDEX v2_notifications_recipient_idx ON private.v2_notifications(recipient_id,created_at DESC,id);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['v2_reactions','v2_bookmarks','v2_follows','v2_comments','v2_comment_reviews','v2_notifications'] LOOP
 EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
END $$;
CREATE FUNCTION private.v2_community_active(u uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=u)
 AND NOT EXISTS(SELECT 1 FROM public.user_sanctions s JOIN public.user_sanction_states ss ON ss.sanction_id=s.id
 WHERE s.target_user_id=u AND ss.state='active' AND s.sanction_type='account_suspension'
 AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()))
$$;
CREATE FUNCTION private.v2_community_post(v uuid) RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT p.id FROM private.v2_posts p WHERE p.published_version_id=v AND private.v2_visible_version(v,false)
$$;
CREATE FUNCTION public.v2_community_counts(p_version uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT jsonb_build_object('likes',(SELECT count(*) FROM private.v2_reactions r WHERE r.version_id=p_version AND private.v2_community_active(r.actor_id)),
 'comments',(SELECT count(*) FROM private.v2_comments c WHERE c.version_id=p_version AND c.state='approved' AND private.v2_community_active(c.actor_id)))
 WHERE private.v2_community_post(p_version) IS NOT NULL
$$;
CREATE FUNCTION public.v2_community_state(p_version uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); p uuid:=private.v2_community_post(p_version);
BEGIN
 IF p IS NULL THEN RAISE EXCEPTION 'post unavailable' USING ERRCODE='P0002'; END IF;
 RETURN jsonb_build_object('liked',EXISTS(SELECT 1 FROM private.v2_reactions WHERE version_id=p_version AND actor_id=u),
 'saved',EXISTS(SELECT 1 FROM private.v2_bookmarks WHERE post_id=p AND actor_id=u));
END $$;
CREATE FUNCTION public.v2_set_interaction(p_version uuid,p_kind text,p_enabled boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); p uuid:=private.v2_community_post(p_version);
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('like','save') OR p_enabled IS NULL THEN RAISE EXCEPTION 'invalid interaction' USING ERRCODE='22023'; END IF;
 IF p IS NULL THEN RAISE EXCEPTION 'post unavailable' USING ERRCODE='P0002'; END IF;
 IF p_kind='like' THEN
 IF p_enabled THEN INSERT INTO private.v2_reactions(version_id,actor_id) VALUES(p_version,u) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM private.v2_reactions WHERE version_id=p_version AND actor_id=u; END IF;
 ELSE
 IF p_enabled THEN INSERT INTO private.v2_bookmarks(post_id,actor_id) VALUES(p,u) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM private.v2_bookmarks WHERE post_id=p AND actor_id=u; END IF;
 END IF;
 RETURN p_enabled;
END $$;
CREATE FUNCTION public.v2_follow_state(p_handle text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); a uuid;
BEGIN
 SELECT user_id INTO a FROM private.v2_author_profiles WHERE handle=p_handle AND private.v2_community_active(user_id);
 IF a IS NULL THEN RAISE EXCEPTION 'author unavailable' USING ERRCODE='P0002'; END IF;
 RETURN jsonb_build_object('following',EXISTS(SELECT 1 FROM private.v2_follows WHERE follower_id=u AND author_id=a),'self',u=a);
END $$;
CREATE FUNCTION public.v2_set_follow(p_handle text,p_enabled boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); a uuid;
BEGIN
 SELECT user_id INTO a FROM private.v2_author_profiles WHERE handle=p_handle;
 IF a IS NULL OR a=u OR p_enabled IS NULL OR (p_enabled AND NOT private.v2_community_active(a)) THEN RAISE EXCEPTION 'invalid follow' USING ERRCODE='22023'; END IF;
 IF p_enabled THEN
 INSERT INTO private.v2_follows(follower_id,author_id) VALUES(u,a) ON CONFLICT DO NOTHING;
 IF FOUND THEN INSERT INTO private.v2_notifications(recipient_id,actor_id,kind) VALUES(a,u,'follow') ON CONFLICT DO NOTHING; END IF;
 ELSE DELETE FROM private.v2_follows WHERE follower_id=u AND author_id=a; END IF;
 RETURN p_enabled;
END $$;
CREATE FUNCTION public.v2_list_comments(p_version uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
 SELECT c.id,a.handle,c.body,c.created_at FROM private.v2_comments c JOIN private.v2_author_profiles a ON a.user_id=c.actor_id
 WHERE c.version_id=p_version AND c.state='approved' AND private.v2_community_post(p_version) IS NOT NULL AND private.v2_community_active(c.actor_id)
 ORDER BY c.created_at DESC,c.id DESC LIMIT 50) x
$$;
CREATE FUNCTION public.v2_create_comment(p_version uuid,p_body text,p_request_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); c private.v2_comments%ROWTYPE;
BEGIN
 PERFORM private.assert_user_capability(u,'comment_write');
 IF private.v2_community_post(p_version) IS NULL OR NOT EXISTS(SELECT 1 FROM private.v2_author_profiles WHERE user_id=u) THEN RAISE EXCEPTION 'comment unavailable' USING ERRCODE='42501'; END IF;
 IF p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 OR p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'invalid comment' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v2-comment:'||u::text,0));
 SELECT * INTO c FROM private.v2_comments WHERE actor_id=u AND request_key=p_request_key;
 IF FOUND THEN
 IF c.version_id<>p_version OR c.body<>btrim(p_body) THEN RAISE EXCEPTION 'comment request conflict' USING ERRCODE='23505'; END IF;
 RETURN c.id;
 END IF;
 IF (SELECT count(*) FROM private.v2_comments WHERE actor_id=u AND created_at>now()-interval '1 minute')>=5 THEN RAISE EXCEPTION 'comment rate limit' USING ERRCODE='42501'; END IF;
 INSERT INTO private.v2_comments(version_id,actor_id,body,request_key) VALUES(p_version,u,btrim(p_body),p_request_key) RETURNING * INTO c;
 RETURN c.id;
END $$;
CREATE FUNCTION public.v2_my_comments(p_version uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO result FROM (
 SELECT id,body,state,created_at FROM private.v2_comments WHERE actor_id=u AND version_id=p_version AND state<>'deleted' ORDER BY created_at DESC,id DESC LIMIT 50) x;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_delete_comment(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
 UPDATE private.v2_comments SET state='deleted',body='[deleted]' WHERE id=p_id AND actor_id=u AND state<>'deleted';
 RETURN FOUND;
END $$;
CREATE FUNCTION public.v2_comment_queue() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO result FROM (
 SELECT c.id,c.body,c.created_at,a.handle,v.title FROM private.v2_comments c JOIN private.v2_author_profiles a ON a.user_id=c.actor_id JOIN private.v2_post_versions v ON v.id=c.version_id
 WHERE c.state='pending' AND c.actor_id<>u AND private.v2_community_post(c.version_id) IS NOT NULL ORDER BY c.created_at,c.id LIMIT 50) x;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_review_comment(p_id uuid,p_decision text,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); c private.v2_comments%ROWTYPE; a uuid;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected','hidden') OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM private.v2_comments WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR c.actor_id=u OR c.state='deleted' THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 IF c.state=p_decision THEN RETURN true; END IF;
 IF NOT ((c.state='pending' AND p_decision IN ('approved','rejected')) OR (c.state='approved' AND p_decision='hidden')) THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='22023'; END IF;
 IF p_decision='approved' AND (private.v2_community_post(c.version_id) IS NULL OR NOT private.v2_community_active(c.actor_id)) THEN RAISE EXCEPTION 'comment unavailable' USING ERRCODE='42501'; END IF;
 UPDATE private.v2_comments SET state=p_decision WHERE id=p_id;
 INSERT INTO private.v2_comment_reviews(comment_id,reviewer_id,decision,reason) VALUES(p_id,u,p_decision,btrim(p_reason));
 IF p_decision='approved' THEN
 SELECT p.author_id INTO a FROM private.v2_posts p WHERE p.published_version_id=c.version_id;
 IF a IS NOT NULL AND a<>c.actor_id THEN INSERT INTO private.v2_notifications(recipient_id,actor_id,kind,comment_id) VALUES(a,c.actor_id,'comment',c.id) ON CONFLICT DO NOTHING; END IF;
 END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.v2_notifications() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO result FROM (
 SELECT n.id,n.kind,n.created_at,n.read_at,a.handle AS actor_handle,p.slug,p.id AS post_id,owner.handle AS post_handle
 FROM private.v2_notifications n LEFT JOIN private.v2_author_profiles a ON a.user_id=n.actor_id
 LEFT JOIN private.v2_comments c ON c.id=n.comment_id LEFT JOIN private.v2_posts p ON p.published_version_id=c.version_id
 LEFT JOIN private.v2_author_profiles owner ON owner.user_id=p.author_id
 WHERE n.recipient_id=u AND private.v2_community_active(n.actor_id)
 AND ((n.kind='follow' AND EXISTS(SELECT 1 FROM private.v2_follows f WHERE f.follower_id=n.actor_id AND f.author_id=u))
 OR (n.kind='comment' AND c.state='approved' AND private.v2_community_post(c.version_id) IS NOT NULL))
 ORDER BY n.created_at DESC,n.id DESC LIMIT 50) x;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_read_notifications() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); n integer;
BEGIN
 UPDATE private.v2_notifications SET read_at=now() WHERE recipient_id=u AND read_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
-- Personalized retrieval uses explicit follow/like/save evidence, not aggregate ranking influence.
-- Shared item affinity is the category-independent feature from RF1; no hidden content contributes.
CREATE FUNCTION public.v2_community_feed(p_mode text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('following','saved','recommended') THEN RAISE EXCEPTION 'invalid feed' USING ERRCODE='22023'; END IF;
 WITH signals AS (
 SELECT p.published_version_id AS v,2 AS weight FROM private.v2_bookmarks b JOIN private.v2_posts p ON p.id=b.post_id WHERE b.actor_id=u AND private.v2_visible_version(p.published_version_id,false)
 UNION ALL SELECT r.version_id,1 FROM private.v2_reactions r WHERE r.actor_id=u AND private.v2_visible_version(r.version_id,false)
 ), interest AS (
 SELECT e.canonical_item_id AS item_id,least(sum(s.weight),6) AS weight FROM signals s JOIN private.v2_post_entries e ON e.version_id=s.v
 WHERE e.canonical_item_id IS NOT NULL GROUP BY e.canonical_item_id
 ), candidates AS (
 SELECT p.id,a.handle,p.slug,v.id AS version_id,v.title,v.criteria_text,v.created_at AS published_at,
 (SELECT coalesce(jsonb_agg(e.authored_label ORDER BY e.position),'[]'::jsonb) FROM private.v2_post_entries e WHERE e.version_id=v.id AND e.position<=4) AS preview,
 (SELECT topic_id FROM private.v2_verified_questions WHERE version_id=v.id) AS topic_id,
 EXISTS(SELECT 1 FROM private.v2_follows f WHERE f.follower_id=u AND f.author_id=p.author_id) AS followed,
 EXISTS(SELECT 1 FROM private.v2_bookmarks b WHERE b.actor_id=u AND b.post_id=p.id) AS saved,
 coalesce((SELECT sum(i.weight) FROM (SELECT DISTINCT canonical_item_id FROM private.v2_post_entries WHERE version_id=v.id) e JOIN interest i ON i.item_id=e.canonical_item_id),0) AS affinity
 FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_post_versions v ON v.id=p.published_version_id
 WHERE private.v2_visible_version(v.id,false)
 ), scored AS (
 SELECT c.*,CASE WHEN p_mode='recommended' THEN
  4*followed::int+least(affinity,12)/3.0+1.0/(1.0+greatest(extract(epoch FROM (now()-published_at)),0)/1209600.0) ELSE 0 END AS score
 FROM candidates c WHERE (p_mode='saved' AND saved) OR (p_mode='following' AND followed) OR (p_mode='recommended' AND NOT saved)
 ), diverse AS (
 SELECT s.*,row_number() OVER(PARTITION BY handle ORDER BY score DESC,published_at DESC,id DESC) AS author_position FROM scored s
 )
 SELECT coalesce(jsonb_agg((to_jsonb(x)-ARRAY['score','author_position','affinity','followed','saved'])||jsonb_build_object('reason',CASE WHEN p_mode='recommended' AND x.followed THEN 'followed_author' WHEN p_mode='recommended' AND x.affinity>0 THEN 'shared_items' ELSE 'recent' END) ORDER BY score DESC,published_at DESC,id DESC),'[]'::jsonb)
 INTO result FROM (SELECT * FROM diverse WHERE p_mode<>'recommended' OR author_position<=2 ORDER BY score DESC,published_at DESC,id DESC LIMIT 24) x;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.v2_community_active(uuid),private.v2_community_post(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_community_counts(uuid),public.v2_community_state(uuid),public.v2_set_interaction(uuid,text,boolean),public.v2_follow_state(text),public.v2_set_follow(text,boolean),public.v2_list_comments(uuid),public.v2_create_comment(uuid,text,text),public.v2_my_comments(uuid),public.v2_delete_comment(uuid),public.v2_comment_queue(),public.v2_review_comment(uuid,text,text),public.v2_notifications(),public.v2_read_notifications(),public.v2_community_feed(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_community_counts(uuid),public.v2_list_comments(uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_community_state(uuid),public.v2_set_interaction(uuid,text,boolean),public.v2_follow_state(text),public.v2_set_follow(text,boolean),public.v2_create_comment(uuid,text,text),public.v2_my_comments(uuid),public.v2_delete_comment(uuid),public.v2_comment_queue(),public.v2_review_comment(uuid,text,text),public.v2_notifications(),public.v2_read_notifications(),public.v2_community_feed(text) TO authenticated;
COMMIT;
