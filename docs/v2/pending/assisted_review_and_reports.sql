BEGIN;
-- Candidate migration. Apply only after generating a migration with the local CLI and verifying on disposable DB.
CREATE FUNCTION public.v2_my_question_suggestion(p_version uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); s jsonb;
BEGIN
 IF NOT public.v2_declaration_available() OR NOT EXISTS(SELECT 1 FROM private.v2_posts p WHERE p.published_version_id=p_version AND p.author_id=u AND private.v2_visible_version(p_version,false)) THEN
  RAISE EXCEPTION 'suggestion unavailable' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM private.v2_verified_questions WHERE version_id=p_version) OR EXISTS(SELECT 1 FROM private.v2_question_review_events WHERE version_id=p_version AND action='revoke') THEN
  RETURN jsonb_build_object('state','review_required');
 END IF;
 SELECT x.suggestion INTO s FROM private.v2_semantic_suggestions x
 JOIN private.v2_question_providers m ON m.provider=x.provider_version AND m.enabled
 JOIN private.v2_post_versions v ON v.id=x.version_id
 WHERE x.version_id=p_version AND x.input_hash=private.v2_embedding_hash(p_version)
 AND private.v2_validate_suggestion(x.suggestion,v.title,v.criteria_text)
 ORDER BY x.created_at DESC,x.provider_version LIMIT 1;
 RETURN CASE WHEN s IS NULL THEN jsonb_build_object('state','pending') ELSE jsonb_build_object('state','suggested','suggestion',s) END;
END $$;
CREATE FUNCTION public.v2_question_review_queue() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.has_suggestion DESC,x.created_at,x.version_id),'[]'::jsonb) INTO result FROM (
 SELECT v.id AS version_id,v.title,v.created_at,EXISTS(SELECT 1 FROM private.v2_semantic_suggestions s WHERE s.version_id=v.id AND s.input_hash=private.v2_embedding_hash(v.id)) AS has_suggestion
 FROM private.v2_posts p JOIN private.v2_post_versions v ON v.id=p.published_version_id
 WHERE p.author_id<>u AND private.v2_visible_version(v.id,false) AND NOT EXISTS(SELECT 1 FROM private.v2_verified_questions q WHERE q.version_id=v.id)
 ORDER BY has_suggestion DESC,v.created_at,v.id LIMIT 50) x;
 RETURN result;
END $$;
CREATE TABLE private.v2_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 target_actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('post','comment')),
 target_id uuid NOT NULL,
 version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 comment_id uuid REFERENCES private.v2_comments(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(reason IN ('spam','abuse','misleading','rights','other')),
 detail text NOT NULL DEFAULT '' CHECK(char_length(detail)<=1000),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','dismissed','confirmed','hidden')),
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 review_reason text CHECK(char_length(review_reason) BETWEEN 1 AND 1000),
 reviewed_at timestamptz,
 UNIQUE(reporter_id,kind,target_id),
 CHECK(reporter_id<>target_actor_id),
 CHECK((kind='post' AND comment_id IS NULL AND target_id=version_id) OR (kind='comment' AND comment_id IS NOT NULL AND target_id=comment_id)),
 CHECK((state='pending' AND reviewer_id IS NULL AND review_reason IS NULL AND reviewed_at IS NULL) OR (state<>'pending' AND review_reason IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX v2_reports_pending_idx ON private.v2_reports(created_at,id) WHERE state='pending';
CREATE INDEX v2_reports_reporter_idx ON private.v2_reports(reporter_id,created_at DESC);
CREATE INDEX v2_reports_version_idx ON private.v2_reports(version_id);
CREATE INDEX v2_reports_comment_idx ON private.v2_reports(comment_id);
ALTER TABLE private.v2_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_reports FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.v2_submit_report(p_kind text,p_target uuid,p_reason text,p_detail text DEFAULT '') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); v uuid; a uuid; prior uuid;
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('post','comment') OR p_target IS NULL OR p_reason IS NULL OR p_reason NOT IN ('spam','abuse','misleading','rights','other') OR p_detail IS NULL OR char_length(p_detail)>1000 THEN RAISE EXCEPTION 'invalid report' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v2-report:'||u::text,0));
 SELECT id INTO prior FROM private.v2_reports WHERE reporter_id=u AND kind=p_kind AND target_id=p_target;
 IF FOUND THEN RETURN prior; END IF;
 IF (SELECT count(*) FROM private.v2_reports WHERE reporter_id=u AND created_at>now()-interval '24 hours')>=10 THEN RAISE EXCEPTION 'report rate limit' USING ERRCODE='42501'; END IF;
 IF p_kind='post' THEN
  SELECT published_version_id,author_id INTO v,a FROM private.v2_posts WHERE published_version_id=p_target AND private.v2_visible_version(p_target,false);
 ELSE
  SELECT version_id,actor_id INTO v,a FROM private.v2_comments WHERE id=p_target AND state='approved' AND private.v2_community_post(version_id) IS NOT NULL AND private.v2_community_active(actor_id);
 END IF;
 IF a IS NULL OR a=u THEN RAISE EXCEPTION 'report unavailable' USING ERRCODE='42501'; END IF;
 INSERT INTO private.v2_reports(reporter_id,target_actor_id,kind,target_id,version_id,comment_id,reason,detail)
 VALUES(u,a,p_kind,p_target,v,CASE WHEN p_kind='comment' THEN p_target ELSE NULL END,p_reason,btrim(p_detail)) RETURNING id INTO prior;
 RETURN prior;
END $$;
CREATE FUNCTION public.v2_report_queue() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO result FROM (
 SELECT r.id,r.kind,v.title,CASE WHEN r.kind='comment' AND c.state='approved' AND private.v2_visible_version(r.version_id,false) THEN c.body ELSE NULL END AS body,
 r.reason,r.detail,r.created_at,
 (private.v2_visible_version(r.version_id,false) AND (r.kind='post' OR (c.state='approved' AND private.v2_community_active(c.actor_id)))) AS target_visible
 FROM private.v2_reports r JOIN private.v2_post_versions v ON v.id=r.version_id LEFT JOIN private.v2_comments c ON c.id=r.comment_id
 WHERE r.state='pending' AND r.reporter_id<>u AND r.target_actor_id<>u ORDER BY r.created_at,r.id LIMIT 50) x;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_resolve_report(p_report uuid,p_decision text,p_reason text) RETURNS boolean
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
   IF NOT private.v2_visible_version(r.version_id,false) THEN RAISE EXCEPTION 'target changed' USING ERRCODE='40001'; END IF;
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
REVOKE ALL ON FUNCTION public.v2_my_question_suggestion(uuid),public.v2_question_review_queue(),public.v2_submit_report(text,uuid,text,text),public.v2_report_queue(),public.v2_resolve_report(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_my_question_suggestion(uuid),public.v2_question_review_queue(),public.v2_submit_report(text,uuid,text,text),public.v2_report_queue(),public.v2_resolve_report(uuid,text,text) TO authenticated;
COMMIT;
