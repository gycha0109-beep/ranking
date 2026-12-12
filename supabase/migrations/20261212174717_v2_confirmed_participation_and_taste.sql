BEGIN;
-- Explicit author declaration, not AI inference. Separate gate; no production activation.
CREATE TABLE private.v2_author_question_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false
);
INSERT INTO private.v2_author_question_policy DEFAULT VALUES;
CREATE TABLE private.v2_author_question_declarations (
 version_id uuid PRIMARY KEY REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE RESTRICT,
 declared_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX v2_author_question_declarations_author_idx ON private.v2_author_question_declarations(author_id);
CREATE INDEX v2_author_question_declarations_topic_idx ON private.v2_author_question_declarations(topic_id);
CREATE TABLE private.v2_taste_opt_in (
 author_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
 opted_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['v2_author_question_policy','v2_author_question_declarations','v2_taste_opt_in'] LOOP
 EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
END $$;
CREATE FUNCTION public.v2_declaration_available() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,private,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
 AND EXISTS(SELECT 1 FROM private.v2_author_question_policy WHERE enabled)
$$;
-- Author explicitly attests every field for their own immutable, approved public version.
-- No auto selection: participation remains a separate explicit choice.
CREATE FUNCTION public.v2_declare_question(p_version uuid,p_question jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); p private.v2_posts%ROWTYPE; q jsonb; h text; t uuid; prior uuid;
BEGIN
 IF NOT public.v2_declaration_available() THEN RAISE EXCEPTION 'declaration disabled' USING ERRCODE='42501'; END IF;
 SELECT post.* INTO p FROM private.v2_posts post WHERE post.published_version_id=p_version AND post.author_id=u FOR UPDATE;
 IF NOT FOUND OR NOT private.v2_visible_version(p_version,false) THEN RAISE EXCEPTION 'declaration unavailable' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM private.v2_question_review_events WHERE version_id=p_version AND action='revoke') THEN
 RAISE EXCEPTION 'review required after correction' USING ERRCODE='42501'; END IF;
 q:=private.v2_normalize_question(p_question);
 h:=encode(sha256(convert_to(q::text,'UTF8')),'hex');
 SELECT id INTO t FROM private.v2_topics WHERE contract_hash=h AND question=q;
 SELECT topic_id INTO prior FROM private.v2_verified_questions WHERE version_id=p_version;
 IF prior IS NOT NULL THEN
 IF prior IS DISTINCT FROM t THEN RAISE EXCEPTION 'question already confirmed' USING ERRCODE='40001'; END IF;
 RETURN prior;
 END IF;
 INSERT INTO private.v2_topics(question,contract_hash) VALUES(q,h) ON CONFLICT(contract_hash) DO NOTHING;
 SELECT id INTO t FROM private.v2_topics WHERE contract_hash=h AND question=q;
 IF t IS NULL THEN RAISE EXCEPTION 'question hash conflict' USING ERRCODE='40001'; END IF;
 INSERT INTO private.v2_verified_questions(version_id,topic_id,reviewed_by) VALUES(p_version,t,NULL);
 INSERT INTO private.v2_author_question_declarations(version_id,author_id,topic_id) VALUES(p_version,u,t);
 INSERT INTO private.v2_question_review_events(version_id,topic_id,actor_id,action,reason) VALUES(p_version,t,u,'confirm','explicit author declaration');
 RETURN t;
END $$;
CREATE FUNCTION public.v2_taste_consent() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor();
BEGIN RETURN EXISTS(SELECT 1 FROM private.v2_taste_opt_in WHERE author_id=u); END $$;
CREATE FUNCTION public.v2_set_taste_consent(p_enabled boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF p_enabled IS NULL OR u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RAISE EXCEPTION 'invalid consent' USING ERRCODE='42501'; END IF;
 IF p_enabled THEN
 PERFORM private.v2_actor();
 IF NOT EXISTS(SELECT 1 FROM private.v2_author_profiles WHERE user_id=u) THEN RAISE EXCEPTION 'author profile required' USING ERRCODE='42501'; END IF;
 INSERT INTO private.v2_taste_opt_in(author_id) VALUES(u) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM private.v2_taste_opt_in WHERE author_id=u;
 END IF;
 RETURN p_enabled;
END $$;
-- Compare only identical reviewed/declared questions with both authors' explicit public representative posts.
-- Pair agreement is averaged across questions, so a long list cannot dominate the score.
CREATE FUNCTION public.v2_compare_taste(p_handle text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); a uuid; result jsonb;
BEGIN
 SELECT user_id INTO a FROM private.v2_author_profiles WHERE handle=p_handle AND private.v2_community_active(user_id);
 IF a IS NULL OR a=u OR NOT EXISTS(SELECT 1 FROM private.v2_taste_opt_in WHERE author_id=u)
 OR NOT EXISTS(SELECT 1 FROM private.v2_taste_opt_in WHERE author_id=a) THEN
 RETURN jsonb_build_object('state','unavailable');
 END IF;
 WITH shared_topics AS (
 SELECT x.topic_id,p.published_version_id AS v1,q.published_version_id AS v2
 FROM private.v2_topic_choices x JOIN private.v2_topic_choices y ON x.topic_id=y.topic_id AND y.author_id=a
 JOIN private.v2_posts p ON p.id=x.post_id AND p.author_id=u
 JOIN private.v2_posts q ON q.id=y.post_id AND q.author_id=a
 JOIN private.v2_verified_questions vx ON vx.version_id=p.published_version_id AND vx.topic_id=x.topic_id
 JOIN private.v2_verified_questions vy ON vy.version_id=q.published_version_id AND vy.topic_id=x.topic_id
 WHERE x.author_id=u AND private.v2_visible_version(p.published_version_id,false) AND private.v2_visible_version(q.published_version_id,false)
 ), common AS (
 SELECT b.topic_id,l.item_id,l.rank_position AS p1,r.rank_position AS p2
 FROM shared_topics b CROSS JOIN LATERAL private.v2_discovery_items(b.v1) l
 JOIN LATERAL private.v2_discovery_items(b.v2) r ON r.item_id=l.item_id
 ), per_question AS (
 SELECT x.topic_id,count(*) AS pairs,count(*) FILTER(WHERE (x.p1<y.p1)=(x.p2<y.p2)) AS agreements
 FROM common x JOIN common y ON x.topic_id=y.topic_id AND x.item_id<y.item_id GROUP BY x.topic_id
 HAVING count(*)>=3
 ), total AS (
 SELECT count(*) AS topics,coalesce(sum(pairs),0) AS pairs,avg(agreements::numeric/pairs) AS agreement FROM per_question
 )
 SELECT CASE WHEN topics>=2 AND pairs>=6 THEN jsonb_build_object('state','comparable','topics',topics,'pairs',pairs,'agreement_percent',round(100*agreement,1))
 ELSE jsonb_build_object('state','insufficient','topics',topics,'pairs',pairs) END INTO result FROM total;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_declaration_available(),public.v2_declare_question(uuid,jsonb),public.v2_taste_consent(),public.v2_set_taste_consent(boolean),public.v2_compare_taste(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_declaration_available() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_declare_question(uuid,jsonb),public.v2_taste_consent(),public.v2_set_taste_consent(boolean),public.v2_compare_taste(text) TO authenticated;
COMMIT;
