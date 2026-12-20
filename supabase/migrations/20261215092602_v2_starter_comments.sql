-- Reuse the V2 moderation, reports, rate limits, and author identities for starter comments.
-- Starter comments do not create posts, version rows, notifications, or ranking votes.
BEGIN;
ALTER TABLE private.v2_comments
  ALTER COLUMN version_id DROP NOT NULL,
  ADD COLUMN starter_id text REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  ADD CONSTRAINT v2_comments_one_target CHECK ((version_id IS NULL) <> (starter_id IS NULL));
CREATE INDEX v2_comments_starter_idx ON private.v2_comments(starter_id,state,created_at DESC,id DESC) WHERE starter_id IS NOT NULL;
ALTER TABLE private.v2_reports
  ALTER COLUMN version_id DROP NOT NULL,
  ADD COLUMN starter_id text REFERENCES v2_starter.documents(id) ON DELETE CASCADE,
  ADD CONSTRAINT v2_reports_one_target CHECK (((version_id IS NULL) <> (starter_id IS NULL)) AND (starter_id IS NULL OR kind='comment'));
CREATE INDEX v2_reports_starter_idx ON private.v2_reports(starter_id) WHERE starter_id IS NOT NULL;

CREATE FUNCTION private.v2_comment_target_open(p_version uuid,p_starter text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT CASE WHEN p_starter IS NULL THEN private.v2_community_post(p_version) IS NOT NULL
 ELSE EXISTS(SELECT 1 FROM v2_starter.documents d
   JOIN v2_starter.read_gate sg ON sg.singleton AND sg.enabled
   JOIN private.v2_feature_gate vg ON vg.singleton AND vg.enabled
   WHERE d.id=p_starter)
 END
$f$;
REVOKE ALL ON FUNCTION private.v2_comment_target_open(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION v2_starter.visible_comments(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]'::jsonb)
 FROM (
  SELECT c.id,a.handle,c.body,c.created_at
  FROM private.v2_comments c JOIN private.v2_author_profiles a ON a.user_id=c.actor_id
  WHERE c.starter_id=upper(p_id) AND c.state='approved' AND private.v2_community_active(c.actor_id)
  ORDER BY c.created_at DESC,c.id DESC LIMIT 50
 ) q
 HAVING length(p_id)=5 AND private.v2_comment_target_open(NULL,upper(p_id))
$f$;

CREATE FUNCTION v2_starter.actor_comments(p_mode text,p_id text,p_body text,p_request_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE u uuid:=private.v2_actor();
        c private.v2_comments%ROWTYPE;
        starter text:=upper(p_id);
BEGIN
 IF p_id IS NULL OR length(p_id)<>5 OR starter !~ '^RW[0-9]{3}$' THEN
  RAISE EXCEPTION 'invalid article' USING ERRCODE='22023';
 END IF;
 IF NOT private.v2_comment_target_open(NULL,starter) THEN RAISE EXCEPTION 'comment unavailable' USING ERRCODE='P0002'; END IF;
 IF p_mode='mine' THEN
  IF p_body IS NOT NULL OR p_request_key IS NOT NULL THEN RAISE EXCEPTION 'invalid comment request' USING ERRCODE='22023'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]'::jsonb) FROM (
    SELECT id,body,state,created_at FROM private.v2_comments
    WHERE actor_id=u AND starter_id=starter AND state<>'deleted' ORDER BY created_at DESC,id DESC LIMIT 50
  ) q);
 END IF;
 IF p_mode IS DISTINCT FROM 'create' OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000
    OR p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 1 AND 128 THEN
  RAISE EXCEPTION 'invalid comment' USING ERRCODE='22023';
 END IF;
 PERFORM private.assert_user_capability(u,'comment_write');
 IF NOT EXISTS(SELECT 1 FROM private.v2_author_profiles WHERE user_id=u) THEN
  RAISE EXCEPTION 'author profile required' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v2-comment:'||u::text,0));
 SELECT * INTO c FROM private.v2_comments WHERE actor_id=u AND request_key=p_request_key;
 IF FOUND THEN
  IF c.starter_id IS DISTINCT FROM starter OR c.body IS DISTINCT FROM btrim(p_body) THEN
   RAISE EXCEPTION 'comment request conflict' USING ERRCODE='23505';
  END IF;
  RETURN jsonb_build_object('id',c.id);
 END IF;
 IF (SELECT count(*) FROM private.v2_comments WHERE actor_id=u AND created_at>now()-interval '1 minute')>=5 THEN
  RAISE EXCEPTION 'comment rate limit' USING ERRCODE='42501';
 END IF;
 INSERT INTO private.v2_comments(starter_id,actor_id,body,request_key)
 VALUES(starter,u,btrim(p_body),p_request_key) RETURNING * INTO c;
 RETURN jsonb_build_object('id',c.id);
END $f$;

CREATE FUNCTION public.v2_starter_list_comments(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.visible_comments(p_id)
$f$;
CREATE FUNCTION public.v2_starter_actor_comments(p_mode text,p_id text,p_body text,p_request_key text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $f$
 SELECT v2_starter.actor_comments(p_mode,p_id,p_body,p_request_key)
$f$;
REVOKE ALL ON FUNCTION public.v2_starter_list_comments(text),v2_starter.visible_comments(text),
 public.v2_starter_actor_comments(text,text,text,text),v2_starter.actor_comments(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_starter_list_comments(text),v2_starter.visible_comments(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_starter_actor_comments(text,text,text,text),v2_starter.actor_comments(text,text,text,text) TO authenticated;


CREATE OR REPLACE FUNCTION public.v2_create_comment(p_version uuid,p_body text,p_request_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); c private.v2_comments%ROWTYPE;
BEGIN
 PERFORM private.assert_user_capability(u,'comment_write');
 IF private.v2_community_post(p_version) IS NULL OR NOT EXISTS(SELECT 1 FROM private.v2_author_profiles WHERE user_id=u) THEN RAISE EXCEPTION 'comment unavailable' USING ERRCODE='42501'; END IF;
 IF p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 OR p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'invalid comment' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v2-comment:'||u::text,0));
 SELECT * INTO c FROM private.v2_comments WHERE actor_id=u AND request_key=p_request_key;
 IF FOUND THEN
 IF c.version_id IS DISTINCT FROM p_version OR c.body<>btrim(p_body) THEN RAISE EXCEPTION 'comment request conflict' USING ERRCODE='23505'; END IF;
 RETURN c.id;
 END IF;
 IF (SELECT count(*) FROM private.v2_comments WHERE actor_id=u AND created_at>now()-interval '1 minute')>=5 THEN RAISE EXCEPTION 'comment rate limit' USING ERRCODE='42501'; END IF;
 INSERT INTO private.v2_comments(version_id,actor_id,body,request_key) VALUES(p_version,u,btrim(p_body),p_request_key) RETURNING * INTO c;
 RETURN c.id;
END $$;

CREATE OR REPLACE FUNCTION public.v2_comment_queue() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO result FROM (
 SELECT c.id,c.body,c.created_at,a.handle,coalesce(v.title,d.title) AS title
 FROM private.v2_comments c JOIN private.v2_author_profiles a ON a.user_id=c.actor_id
 LEFT JOIN private.v2_post_versions v ON v.id=c.version_id
 LEFT JOIN v2_starter.documents d ON d.id=c.starter_id
 WHERE c.state='pending' AND c.actor_id<>u AND private.v2_comment_target_open(c.version_id,c.starter_id) ORDER BY c.created_at,c.id LIMIT 50) x;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.v2_review_comment(p_id uuid,p_decision text,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); c private.v2_comments%ROWTYPE; a uuid;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected','hidden') OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM private.v2_comments WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR c.actor_id=u OR c.state='deleted' THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 IF c.state=p_decision THEN RETURN true; END IF;
 IF NOT ((c.state='pending' AND p_decision IN ('approved','rejected')) OR (c.state='approved' AND p_decision='hidden')) THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='22023'; END IF;
 IF p_decision='approved' AND (NOT private.v2_comment_target_open(c.version_id,c.starter_id) OR NOT private.v2_community_active(c.actor_id)) THEN RAISE EXCEPTION 'comment unavailable' USING ERRCODE='42501'; END IF;
 UPDATE private.v2_comments SET state=p_decision WHERE id=p_id;
 INSERT INTO private.v2_comment_reviews(comment_id,reviewer_id,decision,reason) VALUES(p_id,u,p_decision,btrim(p_reason));
 IF p_decision='approved' THEN
 SELECT p.author_id INTO a FROM private.v2_posts p WHERE p.published_version_id=c.version_id;
 IF a IS NOT NULL AND a<>c.actor_id THEN INSERT INTO private.v2_notifications(recipient_id,actor_id,kind,comment_id) VALUES(a,c.actor_id,'comment',c.id) ON CONFLICT DO NOTHING; END IF;
 END IF;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.v2_submit_report(p_kind text,p_target uuid,p_reason text,p_detail text DEFAULT '') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); v uuid; s text; a uuid; prior uuid;
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('post','comment') OR p_target IS NULL OR p_reason IS NULL OR p_reason NOT IN ('spam','abuse','misleading','rights','other') OR p_detail IS NULL OR char_length(p_detail)>1000 THEN RAISE EXCEPTION 'invalid report' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v2-report:'||u::text,0));
 SELECT id INTO prior FROM private.v2_reports WHERE reporter_id=u AND kind=p_kind AND target_id=p_target;
 IF FOUND THEN RETURN prior; END IF;
 IF (SELECT count(*) FROM private.v2_reports WHERE reporter_id=u AND created_at>now()-interval '24 hours')>=10 THEN RAISE EXCEPTION 'report rate limit' USING ERRCODE='42501'; END IF;
 IF p_kind='post' THEN
  SELECT published_version_id,author_id INTO v,a FROM private.v2_posts WHERE published_version_id=p_target AND private.v2_visible_version(p_target,false);
 ELSE
  SELECT version_id,starter_id,actor_id INTO v,s,a FROM private.v2_comments WHERE id=p_target AND state='approved' AND private.v2_comment_target_open(version_id,starter_id) AND private.v2_community_active(actor_id);
 END IF;
 IF a IS NULL OR a=u THEN RAISE EXCEPTION 'report unavailable' USING ERRCODE='42501'; END IF;
 INSERT INTO private.v2_reports(reporter_id,target_actor_id,kind,target_id,version_id,starter_id,comment_id,reason,detail)
 VALUES(u,a,p_kind,p_target,v,s,CASE WHEN p_kind='comment' THEN p_target ELSE NULL END,p_reason,btrim(p_detail)) RETURNING id INTO prior;
 RETURN prior;
END $$;

CREATE OR REPLACE FUNCTION public.v2_report_queue() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO result FROM (
 SELECT r.id,r.kind,coalesce(v.title,d.title) AS title,CASE WHEN r.kind='comment' AND c.state='approved' AND private.v2_comment_target_open(r.version_id,r.starter_id) AND private.v2_community_active(c.actor_id) THEN c.body ELSE NULL END AS body,
 r.reason,r.detail,r.created_at,
 (CASE WHEN r.kind='post' THEN private.v2_visible_version(r.version_id,false)
       ELSE private.v2_comment_target_open(r.version_id,r.starter_id) AND c.state='approved' AND private.v2_community_active(c.actor_id) END) AS target_visible
 FROM private.v2_reports r LEFT JOIN private.v2_post_versions v ON v.id=r.version_id
 LEFT JOIN v2_starter.documents d ON d.id=r.starter_id
 LEFT JOIN private.v2_comments c ON c.id=r.comment_id
 WHERE r.state='pending' AND r.reporter_id<>u AND r.target_actor_id<>u ORDER BY r.created_at,r.id LIMIT 50) x;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.v2_resolve_report(p_report uuid,p_decision text,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); r private.v2_reports%ROWTYPE; p private.v2_posts%ROWTYPE;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF p_decision IS NULL OR p_decision NOT IN ('dismissed','confirmed','hidden') OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM private.v2_reports WHERE id=p_report FOR UPDATE;
 IF NOT FOUND OR r.reporter_id=u OR r.target_actor_id=u THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 IF r.state=p_decision THEN RETURN true; END IF;
 IF r.state<>'pending' THEN RAISE EXCEPTION 'already resolved' USING ERRCODE='40001'; END IF;
 IF p_decision='hidden' THEN
  IF r.kind='comment' THEN
   IF NOT private.v2_comment_target_open(r.version_id,r.starter_id) THEN RAISE EXCEPTION 'target changed' USING ERRCODE='40001'; END IF;
   PERFORM public.v2_review_comment(r.comment_id,'hidden',p_reason);
  ELSE
   SELECT * INTO p FROM private.v2_posts WHERE published_version_id=r.version_id AND author_id=r.target_actor_id FOR UPDATE;
   IF NOT FOUND OR NOT private.v2_visible_version(r.version_id,false) THEN RAISE EXCEPTION 'target changed' USING ERRCODE='40001'; END IF;
   UPDATE private.v2_posts SET lifecycle='hidden',visibility='private',published_version_id=NULL,updated_at=now() WHERE id=p.id;
   INSERT INTO private.v2_outbox(post_id,version_id,kind,dedupe_key) VALUES(p.id,p.latest_version_id,'post_hidden','moderator-hide:'||r.version_id::text);
  END IF;
 END IF;
 UPDATE private.v2_reports SET state=p_decision,reviewer_id=u,review_reason=btrim(p_reason),reviewed_at=now() WHERE id=p_report;
 RETURN true;
END $$;
COMMIT;
