-- Verified evaluation questions and persistent topic ranking. Independent of legacy categories.
BEGIN;
CREATE TABLE private.v2_topics (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 question jsonb NOT NULL,
 contract_hash text NOT NULL UNIQUE CHECK(contract_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.v2_verified_questions (
 version_id uuid PRIMARY KEY REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE RESTRICT,
 reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX v2_verified_questions_topic_idx ON private.v2_verified_questions(topic_id);
CREATE TABLE private.v2_question_review_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE RESTRICT,
 actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 action text NOT NULL CHECK(action IN ('confirm','revoke')),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX v2_question_review_events_version_idx ON private.v2_question_review_events(version_id);
ALTER TABLE private.v2_question_review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_question_review_events FROM PUBLIC,anon,authenticated;
CREATE TABLE private.v2_topic_choices (
 topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 post_id uuid NOT NULL REFERENCES private.v2_posts(id) ON DELETE CASCADE,
 PRIMARY KEY(topic_id,author_id)
);
CREATE INDEX v2_topic_choices_post_idx ON private.v2_topic_choices(post_id);
CREATE TABLE private.v2_topic_snapshots (
 topic_id uuid NOT NULL REFERENCES private.v2_topics(id) ON DELETE CASCADE,
 input_hash text NOT NULL,
 algorithm_version text NOT NULL,
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object' AND octet_length(result::text)<=2000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(topic_id,input_hash,algorithm_version)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['v2_topics','v2_verified_questions','v2_topic_choices','v2_topic_snapshots'] LOOP
  EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
END $$;

CREATE FUNCTION private.v2_normalize_question(q jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE k text; lim jsonb; result jsonb:='{}'; subject text; intent text; value text;
BEGIN
 IF q IS NULL OR jsonb_typeof(q)<>'object' OR octet_length(q::text)>12000 THEN
  RAISE EXCEPTION 'invalid question' USING ERRCODE='22023';
 END IF;
 -- Initial reviewed aggregate supports open subjective rankings. No implied constraints.
 IF (q - ARRAY['subject','intent','direction','method','candidates','limits'])<>'{}'::jsonb
    OR q->>'method' IS DISTINCT FROM 'subjective'
    OR q->>'candidates' IS DISTINCT FROM 'open'
    OR coalesce(q->>'direction','') NOT IN ('higher','lower')
    OR jsonb_typeof(q->'subject') IS DISTINCT FROM 'string'
    OR jsonb_typeof(q->'intent') IS DISTINCT FROM 'string'
    OR jsonb_typeof(q->'limits') IS DISTINCT FROM 'object'
    OR ((q->'limits') - ARRAY['scope','platform','market','budget','period','edition'])<>'{}'::jsonb THEN
  RAISE EXCEPTION 'unsupported or incomplete question' USING ERRCODE='22023';
 END IF;
 subject:=lower(btrim(regexp_replace(normalize(q->>'subject',NFKC),'[[:space:]]+',' ','g')));
 intent:=lower(btrim(regexp_replace(normalize(q->>'intent',NFKC),'[[:space:]]+',' ','g')));
 IF char_length(subject) NOT BETWEEN 1 AND 160 OR char_length(intent) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'invalid question text' USING ERRCODE='22023'; END IF;
 FOREACH k IN ARRAY ARRAY['scope','platform','market','budget','period','edition'] LOOP
  lim:=q->'limits'->k;
  IF jsonb_typeof(lim) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'missing limit' USING ERRCODE='22023'; END IF;
  IF lim='{"kind":"any"}'::jsonb THEN result:=result||jsonb_build_object(k,lim);
  ELSIF lim->>'kind'='value' AND (lim-ARRAY['kind','value'])='{}'::jsonb AND jsonb_typeof(lim->'value')='string' THEN
   value:=lower(btrim(regexp_replace(normalize(lim->>'value',NFKC),'[[:space:]]+',' ','g')));
   IF char_length(value) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'invalid limit' USING ERRCODE='22023'; END IF;
   result:=result||jsonb_build_object(k,jsonb_build_object('kind','value','value',value));
  ELSE RAISE EXCEPTION 'unverified limit' USING ERRCODE='22023'; END IF;
 END LOOP;
 RETURN jsonb_build_object('subject',subject,'intent',intent,'method','subjective','direction',q->>'direction','candidates','open','limits',result);
END $$;

-- Moderator confirms the complete question after reviewing the original public text.
-- A matching topic is found or created atomically; model suggestions alone cannot do so.
CREATE FUNCTION public.v2_confirm_question(p_version uuid,p_question jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); p private.v2_posts%ROWTYPE; q jsonb; h text; t uuid; prior uuid;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT post.* INTO p FROM private.v2_posts post WHERE post.published_version_id=p_version FOR UPDATE;
 IF NOT FOUND OR p.author_id=u OR NOT private.v2_visible_version(p_version,false) THEN
  RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501';
 END IF;
 q:=private.v2_normalize_question(p_question);
 h:=encode(sha256(convert_to(q::text,'UTF8')),'hex');
 INSERT INTO private.v2_topics(question,contract_hash) VALUES(q,h) ON CONFLICT(contract_hash) DO NOTHING;
 SELECT id INTO t FROM private.v2_topics WHERE contract_hash=h AND question=q;
 IF t IS NULL THEN RAISE EXCEPTION 'question hash conflict' USING ERRCODE='40001'; END IF;
 INSERT INTO private.v2_verified_questions(version_id,topic_id,reviewed_by) VALUES(p_version,t,u) ON CONFLICT(version_id) DO NOTHING;
 IF FOUND THEN INSERT INTO private.v2_question_review_events(version_id,topic_id,actor_id,action,reason) VALUES(p_version,t,u,'confirm','reviewed question'); END IF;
 SELECT topic_id INTO prior FROM private.v2_verified_questions WHERE version_id=p_version;
 IF prior IS DISTINCT FROM t THEN RAISE EXCEPTION 'question already verified' USING ERRCODE='40001'; END IF;
 RETURN t;
END $$;

-- Explicit author selection. Same post's later verified compatible version is automatically used.
CREATE FUNCTION public.v2_select_topic_post(p_topic uuid,p_post uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor();
BEGIN
 IF p_post IS NULL THEN
  DELETE FROM private.v2_topic_choices WHERE topic_id=p_topic AND author_id=u;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM private.v2_posts p JOIN private.v2_verified_questions q ON q.version_id=p.published_version_id
    WHERE p.id=p_post AND p.author_id=u AND q.topic_id=p_topic AND private.v2_visible_version(p.published_version_id,false)) THEN
  RAISE EXCEPTION 'contribution unavailable' USING ERRCODE='42501';
 END IF;
 INSERT INTO private.v2_topic_choices(topic_id,author_id,post_id) VALUES(p_topic,u,p_post)
 ON CONFLICT(topic_id,author_id) DO UPDATE SET post_id=excluded.post_id;
END $$;
CREATE FUNCTION private.v2_current_topic_members(t uuid)
RETURNS TABLE(post_id uuid,version_id uuid,author_id uuid,selected boolean,item_ids jsonb)
LANGUAGE sql STABLE SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT p.id,v.id,p.author_id,c.post_id IS NOT NULL,
  coalesce((SELECT jsonb_agg(x.item_id ORDER BY x.first_position) FROM (
     SELECT coalesce(e.canonical_item_id,pr.resolved_item_id) AS item_id,min(e.position) AS first_position
     FROM private.v2_post_entries e LEFT JOIN private.v2_item_proposals pr ON pr.id=e.proposal_id AND pr.state='resolved'
     WHERE e.version_id=v.id AND private.v2_item_eligible(coalesce(e.canonical_item_id,pr.resolved_item_id))
     GROUP BY coalesce(e.canonical_item_id,pr.resolved_item_id)
   ) x),'[]'::jsonb)
 FROM private.v2_verified_questions q
 JOIN private.v2_posts p ON p.published_version_id=q.version_id
 JOIN private.v2_post_versions v ON v.id=q.version_id
 LEFT JOIN private.v2_topic_choices c ON c.topic_id=q.topic_id AND c.author_id=p.author_id AND c.post_id=p.id
 WHERE q.topic_id=t AND private.v2_visible_version(v.id,false)
$$;
CREATE FUNCTION private.v2_topic_input(t uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT jsonb_build_object('members',coalesce(jsonb_agg(jsonb_build_object('postId',m.post_id,'versionId',m.version_id,'authorId',m.author_id,'selected',m.selected,'itemIds',m.item_ids) ORDER BY m.post_id),'[]'::jsonb))
 FROM private.v2_current_topic_members(t) m
$$;
CREATE FUNCTION private.v2_topic_input_hash(j jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')
$$;
CREATE FUNCTION public.v2_get_topic_work(p_topic uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT jsonb_build_object('topicId',t.id,'inputHash',private.v2_topic_input_hash(i.data),'members',i.data->'members')
 FROM private.v2_topics t CROSS JOIN LATERAL (SELECT private.v2_topic_input(t.id) AS data) i
 WHERE t.id=p_topic AND EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
$$;
CREATE FUNCTION public.v2_pending_topics(p_limit integer DEFAULT 20) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT t.id FROM private.v2_topics t
 WHERE EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
 AND NOT EXISTS(SELECT 1 FROM private.v2_topic_snapshots s WHERE s.topic_id=t.id AND s.input_hash=private.v2_topic_input_hash(private.v2_topic_input(t.id))
 AND s.algorithm_version='pairwise-shrinkage-v1-experimental')
 ORDER BY t.created_at,t.id LIMIT least(greatest(coalesce(p_limit,20),1),100)
$$;
CREATE FUNCTION public.v2_commit_topic_snapshot(p_topic uuid,p_input_hash text,p_result jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE input jsonb; item jsonb; seen text[]:='{}'; selected_count integer;
BEGIN
 PERFORM 1 FROM private.v2_topics WHERE id=p_topic FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled) THEN RETURN false; END IF;
 input:=private.v2_topic_input(p_topic);
 IF p_input_hash IS DISTINCT FROM private.v2_topic_input_hash(input) THEN RETURN false; END IF;
 IF p_result IS NULL OR jsonb_typeof(p_result)<>'object'
 OR (p_result-ARRAY['algorithmVersion','inputHash','eligibleAuthorCount','rankedAuthorCount','state','items'])<>'{}'::jsonb
 OR p_result->>'algorithmVersion' IS DISTINCT FROM 'pairwise-shrinkage-v1-experimental'
 OR coalesce(p_result->>'inputHash','') !~ '^[0-9a-f]{64}$'
 OR coalesce(p_result->>'state','') NOT IN ('ranked','insufficient','disconnected')
 OR jsonb_typeof(p_result->'items') IS DISTINCT FROM 'array'
 OR octet_length(p_result::text)>2000000 THEN RAISE EXCEPTION 'invalid snapshot' USING ERRCODE='22023'; END IF;
 SELECT count(*) INTO selected_count FROM jsonb_array_elements(input->'members') m WHERE (m->>'selected')::boolean AND jsonb_array_length(m->'itemIds')>=2;
 IF jsonb_typeof(p_result->'eligibleAuthorCount') IS DISTINCT FROM 'number'
 OR (p_result->>'eligibleAuthorCount')::integer<>selected_count
 OR jsonb_typeof(p_result->'rankedAuthorCount') IS DISTINCT FROM 'number'
 OR (p_result->>'rankedAuthorCount')::integer NOT BETWEEN 0 AND selected_count THEN RAISE EXCEPTION 'invalid author counts' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_result->'items') LOOP
  IF jsonb_typeof(item)<>'object' OR (item-ARRAY['id','support','comparisons','rank','scoreExact','status'])<>'{}'::jsonb
  OR item->>'id' IS NULL OR item->>'id'=ANY(seen)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(input->'members') m WHERE (m->>'selected')::boolean AND jsonb_array_length(m->'itemIds')>=2 AND m->'itemIds' ? (item->>'id'))
  OR jsonb_typeof(item->'support') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'comparisons') IS DISTINCT FROM 'number'
  OR coalesce(item->>'status','') NOT IN ('ranked','insufficient','disconnected')
  OR (item->>'support')::integer NOT BETWEEN 1 AND selected_count OR (item->>'comparisons')::integer<0
  OR (item->>'status'='ranked' AND (jsonb_typeof(item->'rank') IS DISTINCT FROM 'number' OR (item->>'rank')::integer<1 OR coalesce(item->>'scoreExact','') !~ '^-?[0-9]+/[1-9][0-9]*$'))
  OR (item->>'status'<>'ranked' AND (item->>'rank' IS NOT NULL OR item->>'scoreExact' IS NOT NULL))
  THEN RAISE EXCEPTION 'invalid snapshot item' USING ERRCODE='22023'; END IF;
  seen:=array_append(seen,item->>'id');
 END LOOP;
 -- Store immutable result for the precise current input; concurrent identical retries are idempotent.
 INSERT INTO private.v2_topic_snapshots(topic_id,input_hash,algorithm_version,result) VALUES(p_topic,p_input_hash,p_result->>'algorithmVersion',p_result)
 ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM private.v2_topic_snapshots s WHERE s.topic_id=p_topic AND s.input_hash=p_input_hash AND s.algorithm_version=p_result->>'algorithmVersion' AND s.result=p_result) THEN
  RAISE EXCEPTION 'non-deterministic snapshot' USING ERRCODE='40001';
 END IF;
 RETURN true;
END $$;

-- The public read always verifies current visibility AND current input hash.
-- An expired result is never returned after a hide/edit/withdrawal, even before the next worker.
CREATE FUNCTION public.v2_get_topic(p_topic uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT jsonb_build_object('id',t.id,'question',t.question,'memberCount',jsonb_array_length(i.data->'members'),
 'state',CASE WHEN s.result IS NULL THEN 'updating' WHEN s.result->>'state'='ranked' THEN 'live' ELSE 'provisional' END,
 'ranking',s.result,
 'posts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'handle',a.handle,'slug',p.slug,'title',v.title,'selected',m->'selected') ORDER BY p.id),'[]'::jsonb)
   FROM jsonb_array_elements(i.data->'members') m JOIN private.v2_posts p ON p.id=(m->>'postId')::uuid
   JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_post_versions v ON v.id=(m->>'versionId')::uuid),
 'relatedTopicIds',(SELECT coalesce(jsonb_agg(other.id ORDER BY other.id),'[]'::jsonb) FROM private.v2_topics other
   WHERE other.id<>t.id AND other.question->>'subject'=t.question->>'subject'
   AND EXISTS(SELECT 1 FROM private.v2_current_topic_members(other.id))))
 FROM private.v2_topics t CROSS JOIN LATERAL (SELECT private.v2_topic_input(t.id) AS data) i
 LEFT JOIN private.v2_topic_snapshots s ON s.topic_id=t.id AND s.input_hash=private.v2_topic_input_hash(i.data) AND s.algorithm_version='pairwise-shrinkage-v1-experimental'
 WHERE t.id=p_topic AND jsonb_array_length(i.data->'members')>0 AND EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled)
$$;

REVOKE ALL ON FUNCTION private.v2_normalize_question(jsonb),private.v2_current_topic_members(uuid),private.v2_topic_input(uuid),private.v2_topic_input_hash(jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_confirm_question(uuid,jsonb),public.v2_select_topic_post(uuid,uuid),public.v2_get_topic_work(uuid),public.v2_pending_topics(integer),public.v2_commit_topic_snapshot(uuid,text,jsonb),public.v2_get_topic(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_confirm_question(uuid,jsonb),public.v2_select_topic_post(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v2_get_topic_work(uuid),public.v2_pending_topics(integer),public.v2_commit_topic_snapshot(uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.v2_get_topic(uuid) TO anon,authenticated;
-- Structured model suggestions are non-authoritative and provider-disabled by default.
CREATE TABLE private.v2_question_providers (
 provider text PRIMARY KEY,
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO private.v2_question_providers VALUES('gemini-3.5-flash-lite@question-extract-v1',false);
CREATE TABLE private.v2_question_claims (
 version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
 provider text NOT NULL REFERENCES private.v2_question_providers(provider),
 input_hash text NOT NULL,
 lease_token uuid,
 lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 available_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(version_id,provider,input_hash),
 CHECK ((lease_token IS NULL)=(lease_until IS NULL))
);
CREATE INDEX v2_question_claim_provider_idx ON private.v2_question_claims(provider,available_at);
ALTER TABLE private.v2_question_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v2_question_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_question_providers,private.v2_question_claims FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.v2_validate_suggestion(s jsonb,t text,c text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE q jsonb; e jsonb; k text; x jsonb; ev text; val text; unknown boolean;
BEGIN
 IF jsonb_typeof(s) IS DISTINCT FROM 'object' OR octet_length(s::text)>16000
 OR (s-ARRAY['question','evidence'])<>'{}'::jsonb THEN RETURN false; END IF;
 q:=s->'question'; e:=s->'evidence';
 IF jsonb_typeof(q) IS DISTINCT FROM 'object' OR jsonb_typeof(e) IS DISTINCT FROM 'object'
 OR NOT (q ?& ARRAY['subject','intent','direction','method','candidates','limits'])
 OR (q-ARRAY['subject','intent','direction','method','candidates','limits'])<>'{}'::jsonb
 OR NOT (e ?& ARRAY['subject','intent','direction','method','candidates','scope','platform','market','budget','period','edition'])
 OR (e-ARRAY['subject','intent','direction','method','candidates','scope','platform','market','budget','period','edition'])<>'{}'::jsonb
 OR jsonb_typeof(q->'limits') IS DISTINCT FROM 'object'
 OR NOT ((q->'limits') ?& ARRAY['scope','platform','market','budget','period','edition'])
 OR ((q->'limits')-ARRAY['scope','platform','market','budget','period','edition'])<>'{}'::jsonb THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['subject','intent','direction','method','candidates','scope','platform','market','budget','period','edition'] LOOP
  IF jsonb_typeof(e->k) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  ev:=e->>k;
  IF char_length(ev)>500 THEN RETURN false; END IF;
  IF k IN ('subject','intent','direction','method','candidates') THEN
   IF jsonb_typeof(q->k) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
   val:=q->>k;
   IF char_length(val)>160 THEN RETURN false; END IF;
   IF (k='direction' AND val NOT IN ('higher','lower','unknown'))
   OR (k='method' AND val NOT IN ('subjective','metric','unknown'))
   OR (k='candidates' AND val NOT IN ('open','closed','unknown')) THEN RETURN false; END IF;
   unknown:=CASE WHEN k IN ('subject','intent') THEN val='' ELSE val='unknown' END;
  ELSE
   x:=q->'limits'->k;
   IF x IN ('{"kind":"any"}'::jsonb,'{"kind":"unknown"}'::jsonb) THEN unknown:=x->>'kind'='unknown';
   ELSIF jsonb_typeof(x)='object' AND x->>'kind'='value' AND (x-ARRAY['kind','value'])='{}'::jsonb
    AND jsonb_typeof(x->'value')='string' AND char_length(btrim(x->>'value')) BETWEEN 1 AND 200 THEN unknown:=false;
   ELSE RETURN false;
   END IF;
  END IF;
  IF unknown THEN
   IF ev<>'' THEN RETURN false; END IF;
  ELSIF char_length(btrim(ev))=0 OR (strpos(t,ev)=0 AND strpos(c,ev)=0) THEN RETURN false;
  END IF;
 END LOOP;
 RETURN true;
END $$;

-- One lease per public approved version/provider/hash. No identifiers or full body are sent to model.
CREATE FUNCTION public.v2_question_sources(p_provider text,p_limit integer DEFAULT 10) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE r record; token uuid; claim_hash text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.v2_question_providers WHERE provider=p_provider AND enabled) THEN RETURN; END IF;
 FOR r IN SELECT v.id,v.title,v.criteria_text,private.v2_embedding_hash(v.id) AS source_hash
  FROM private.v2_posts p JOIN private.v2_post_versions v ON v.id=p.published_version_id
  WHERE private.v2_visible_version(v.id,false)
   AND NOT EXISTS(SELECT 1 FROM private.v2_verified_questions q WHERE q.version_id=v.id)
   AND NOT EXISTS(SELECT 1 FROM private.v2_semantic_suggestions s WHERE s.version_id=v.id AND s.provider_version=p_provider AND s.input_hash=private.v2_embedding_hash(v.id))
   AND NOT EXISTS(SELECT 1 FROM private.v2_question_claims cl WHERE cl.version_id=v.id AND cl.provider=p_provider AND cl.input_hash=private.v2_embedding_hash(v.id)
     AND (cl.attempts>=3 OR cl.available_at>now() OR cl.lease_until>now()))
  ORDER BY v.id LIMIT least(greatest(coalesce(p_limit,10),1),10) FOR UPDATE OF p SKIP LOCKED
 LOOP
  token:=gen_random_uuid(); claim_hash:=NULL;
  INSERT INTO private.v2_question_claims(version_id,provider,input_hash,lease_token,lease_until,attempts)
   VALUES(r.id,p_provider,r.source_hash,token,now()+interval '2 minutes',1)
  ON CONFLICT(version_id,provider,input_hash) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until,attempts=private.v2_question_claims.attempts+1
   WHERE private.v2_question_claims.attempts<3 AND private.v2_question_claims.available_at<=now()
   AND (private.v2_question_claims.lease_until IS NULL OR private.v2_question_claims.lease_until<=now())
  RETURNING input_hash INTO claim_hash;
  IF claim_hash IS NOT NULL THEN
   RETURN NEXT jsonb_build_object('version_id',r.id,'input_hash',r.source_hash,'lease_token',token,'title',r.title,'criteria',r.criteria_text);
  END IF;
 END LOOP;
END $$;

CREATE FUNCTION public.v2_store_question_suggestion(p_version uuid,p_provider text,p_input_hash text,p_lease uuid,p_suggestion jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE v private.v2_post_versions%ROWTYPE;
BEGIN
 PERFORM 1 FROM private.v2_question_claims WHERE version_id=p_version AND provider=p_provider AND input_hash=p_input_hash
  AND lease_token=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT private.v2_visible_version(p_version,false)
 OR NOT EXISTS(SELECT 1 FROM private.v2_question_providers WHERE provider=p_provider AND enabled)
 OR private.v2_embedding_hash(p_version) IS DISTINCT FROM p_input_hash
 OR EXISTS(SELECT 1 FROM private.v2_verified_questions WHERE version_id=p_version) THEN RETURN false; END IF;
 SELECT * INTO v FROM private.v2_post_versions WHERE id=p_version;
 IF NOT private.v2_validate_suggestion(p_suggestion,v.title,v.criteria_text) THEN RAISE EXCEPTION 'invalid suggestion' USING ERRCODE='22023'; END IF;
 INSERT INTO private.v2_semantic_suggestions(version_id,provider_version,input_hash,suggestion)
 VALUES(p_version,p_provider,p_input_hash,p_suggestion)
 ON CONFLICT(version_id,provider_version) DO NOTHING;
 DELETE FROM private.v2_question_claims WHERE version_id=p_version AND provider=p_provider AND input_hash=p_input_hash;
 RETURN true;
END $$;

CREATE FUNCTION public.v2_release_question_claim(p_version uuid,p_provider text,p_input_hash text,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,pg_temp AS $$
BEGIN
 UPDATE private.v2_question_claims SET lease_token=NULL,lease_until=NULL,available_at=now()+make_interval(secs=>60*attempts)
 WHERE version_id=p_version AND provider=p_provider AND input_hash=p_input_hash AND lease_token=p_lease AND lease_until>now();
 RETURN FOUND;
END $$;

-- Reviewer can inspect original evidence and suggestions without treating them as approved.
CREATE FUNCTION public.v2_get_question_review(p_version uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT jsonb_build_object('version_id',v.id,'title',v.title,'criteria',v.criteria_text,'body',v.body,
  'topic_id',q.topic_id,'suggestions',(SELECT coalesce(jsonb_agg(jsonb_build_object('provider',s.provider_version,'suggestion',s.suggestion) ORDER BY s.provider_version),'[]'::jsonb)
   FROM private.v2_semantic_suggestions s WHERE s.version_id=v.id AND s.input_hash=private.v2_embedding_hash(v.id)))
 INTO result FROM private.v2_post_versions v JOIN private.v2_posts p ON p.published_version_id=v.id
 LEFT JOIN private.v2_verified_questions q ON q.version_id=v.id
 WHERE v.id=p_version AND p.author_id<>u AND private.v2_visible_version(v.id,false);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.v2_validate_suggestion(jsonb,text,text),public.v2_question_sources(text,integer),public.v2_store_question_suggestion(uuid,text,text,uuid,jsonb),public.v2_release_question_claim(uuid,text,text,uuid),public.v2_get_question_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_question_sources(text,integer),public.v2_store_question_suggestion(uuid,text,text,uuid,jsonb),public.v2_release_question_claim(uuid,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.v2_get_question_review(uuid) TO authenticated;

-- Explicit correction preserves review history and invalidates the previous aggregate.
CREATE FUNCTION public.v2_revoke_question(p_version uuid,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); p private.v2_posts%ROWTYPE; t uuid;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'reason required' USING ERRCODE='22023';
 END IF;
 SELECT post.* INTO p FROM private.v2_posts post JOIN private.v2_post_versions v ON v.post_id=post.id WHERE v.id=p_version FOR UPDATE OF post;
 IF NOT FOUND OR p.author_id=u THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 DELETE FROM private.v2_verified_questions WHERE version_id=p_version RETURNING topic_id INTO t;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Historical version corrections must not remove selection for a newer verified version.
 IF p.published_version_id=p_version THEN
  DELETE FROM private.v2_topic_choices WHERE topic_id=t AND author_id=p.author_id AND post_id=p.id;
 END IF;
 INSERT INTO private.v2_question_review_events(version_id,topic_id,actor_id,action,reason)
 VALUES(p_version,t,u,'revoke',btrim(p_reason));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.v2_revoke_question(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_revoke_question(uuid,text) TO authenticated;
COMMIT;
