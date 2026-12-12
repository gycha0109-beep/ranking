-- V2 retrieval foundation. No automatic aggregate approval. Apply in isolated DB first.
BEGIN;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE TABLE private.v2_embedding_models (
  model_key text PRIMARY KEY CHECK(char_length(model_key) BETWEEN 1 AND 200),
  dimensions integer NOT NULL CHECK(dimensions=384),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO private.v2_embedding_models(model_key,dimensions) VALUES
 ('intfloat/multilingual-e5-small@614241f622f53c4eeff9890bdc4f31cfecc418b3',384),
 ('dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50',384);

CREATE TABLE private.v2_semantic_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
  model_key text NOT NULL REFERENCES private.v2_embedding_models(model_key),
  input_hash text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','done','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  last_error_code text CHECK(char_length(last_error_code)<=80),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(version_id,model_key,input_hash),
  CHECK ((state='processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX v2_semantic_jobs_pending_idx ON private.v2_semantic_jobs(model_key,state,available_at,lease_until);
CREATE INDEX v2_semantic_jobs_version_idx ON private.v2_semantic_jobs(version_id);
CREATE TABLE private.v2_version_embeddings (
  version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
  model_key text NOT NULL REFERENCES private.v2_embedding_models(model_key),
  input_hash text NOT NULL,
  embedding extensions.vector(384) NOT NULL,
  query_embedding extensions.vector(384) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(version_id,model_key),
  CHECK(extensions.vector_norm(embedding)>0 AND extensions.vector_norm(query_embedding)>0)
);
CREATE INDEX v2_embeddings_model_idx ON private.v2_version_embeddings(model_key);
CREATE TABLE private.v2_semantic_suggestions (
  version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
  provider_version text NOT NULL CHECK(char_length(provider_version) BETWEEN 1 AND 200),
  input_hash text NOT NULL,
  suggestion jsonb NOT NULL CHECK(jsonb_typeof(suggestion)='object' AND octet_length(suggestion::text)<=16000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(version_id,provider_version)
);
-- These rows are suggestions only. No verified flag, no aggregate approval RPC in this migration.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['v2_embedding_models','v2_semantic_jobs','v2_version_embeddings','v2_semantic_suggestions'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC,anon,authenticated',t);
  END LOOP;
END $$;
CREATE FUNCTION private.v2_embedding_text(v uuid) RETURNS text LANGUAGE sql STABLE
SET search_path=pg_catalog,private,pg_temp AS $$
  SELECT title||E'\n'||criteria_text FROM private.v2_post_versions WHERE id=v
$$;
CREATE FUNCTION private.v2_embedding_hash(v uuid) RETURNS text LANGUAGE sql STABLE
SET search_path=pg_catalog,private,pg_temp AS $$
  SELECT encode(sha256(convert_to('title-criteria-v1:'||private.v2_embedding_text(v),'UTF8')),'hex')
$$;
CREATE FUNCTION private.v2_embedding_eligible(v uuid,m text) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,private,pg_temp AS $$
  SELECT private.v2_visible_version(v,false) AND EXISTS(SELECT 1 FROM private.v2_embedding_models WHERE model_key=m AND enabled)
$$;

-- Service-role-only RPCs. Models and the existing V2 feature gate are OFF by default.
-- Reconciliation intentionally derives work from current public state instead of trusting client events.
CREATE FUNCTION public.v2_reconcile_semantic_jobs(p_model text,p_limit integer DEFAULT 100) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM private.v2_embedding_models WHERE model_key=p_model AND enabled) THEN RETURN 0; END IF;
  -- Retire no-longer-public embeddings and pending work. The query boundary also checks live visibility.
  DELETE FROM private.v2_version_embeddings e WHERE e.model_key=p_model AND NOT private.v2_embedding_eligible(e.version_id,p_model);
  UPDATE private.v2_semantic_jobs j SET state='cancelled',lease_token=NULL,lease_until=NULL
    WHERE j.model_key=p_model AND j.state IN ('pending','processing','done','failed')
      AND NOT private.v2_embedding_eligible(j.version_id,p_model);
  UPDATE private.v2_semantic_jobs j SET state='failed',lease_token=NULL,lease_until=NULL,last_error_code='lease_exhausted'
    WHERE j.model_key=p_model AND j.state='processing' AND j.lease_until<=now() AND j.attempts>=5;
  INSERT INTO private.v2_semantic_jobs(version_id,model_key,input_hash)
  SELECT p.published_version_id,p_model,private.v2_embedding_hash(p.published_version_id)
    FROM private.v2_posts p
    WHERE private.v2_embedding_eligible(p.published_version_id,p_model)
      AND NOT EXISTS(SELECT 1 FROM private.v2_version_embeddings e WHERE e.version_id=p.published_version_id AND e.model_key=p_model AND e.input_hash=private.v2_embedding_hash(p.published_version_id))
      AND NOT EXISTS(SELECT 1 FROM private.v2_semantic_jobs j WHERE j.version_id=p.published_version_id AND j.model_key=p_model AND j.input_hash=private.v2_embedding_hash(p.published_version_id) AND j.state<>'cancelled')
    ORDER BY p.published_version_id LIMIT least(greatest(coalesce(p_limit,100),1),1000)
  ON CONFLICT(version_id,model_key,input_hash) DO UPDATE SET state='pending',attempts=0,available_at=now(),lease_token=NULL,lease_until=NULL,last_error_code=NULL
    WHERE private.v2_semantic_jobs.state='cancelled';
  GET DIAGNOSTICS n=ROW_COUNT;
  RETURN n;
END $$;
CREATE FUNCTION public.v2_claim_semantic_job(p_model text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE j private.v2_semantic_jobs%ROWTYPE;
BEGIN
  SELECT * INTO j FROM private.v2_semantic_jobs
    WHERE model_key=p_model AND attempts<5 AND available_at<=now()
      AND (state='pending' OR (state='processing' AND lease_until<=now()))
      AND private.v2_embedding_eligible(version_id,p_model)
    ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE private.v2_semantic_jobs SET state='processing',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    WHERE id=j.id RETURNING * INTO j;
  RETURN jsonb_build_object('id',j.id,'version_id',j.version_id,'model_key',j.model_key,'input_hash',j.input_hash,'lease_token',j.lease_token,'text',private.v2_embedding_text(j.version_id),'attempts',j.attempts);
END $$;
CREATE FUNCTION public.v2_complete_semantic_job(p_id uuid,p_lease uuid,p_embedding extensions.vector(384),p_query_embedding extensions.vector(384)) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,extensions,pg_temp AS $$
DECLARE j private.v2_semantic_jobs%ROWTYPE;
BEGIN
  SELECT * INTO j FROM private.v2_semantic_jobs WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR j.state<>'processing' OR j.lease_token IS DISTINCT FROM p_lease OR j.lease_until<=now() THEN RETURN false; END IF;
  IF NOT private.v2_embedding_eligible(j.version_id,j.model_key) OR private.v2_embedding_hash(j.version_id) IS DISTINCT FROM j.input_hash THEN
    UPDATE private.v2_semantic_jobs SET state='cancelled',lease_token=NULL,lease_until=NULL WHERE id=j.id;
    RETURN false;
  END IF;
  IF p_embedding IS NULL OR extensions.vector_dims(p_embedding)<>384 OR extensions.vector_norm(p_embedding)<=0 OR p_query_embedding IS NULL OR extensions.vector_dims(p_query_embedding)<>384 OR extensions.vector_norm(p_query_embedding)<=0 THEN RAISE EXCEPTION 'invalid embedding' USING ERRCODE='22023'; END IF;
  INSERT INTO private.v2_version_embeddings(version_id,model_key,input_hash,embedding,query_embedding) VALUES(j.version_id,j.model_key,j.input_hash,p_embedding,p_query_embedding)
    ON CONFLICT(version_id,model_key) DO UPDATE SET input_hash=excluded.input_hash,embedding=excluded.embedding,query_embedding=excluded.query_embedding,created_at=now();
  UPDATE private.v2_semantic_jobs SET state='done',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE id=j.id;
  RETURN true;
END $$;
CREATE FUNCTION public.v2_fail_semantic_job(p_id uuid,p_lease uuid,p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z0-9_]{1,80}$' THEN RAISE EXCEPTION 'invalid error code' USING ERRCODE='22023'; END IF;
  UPDATE private.v2_semantic_jobs SET state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
    available_at=now()+make_interval(secs=>least(900,10*power(2,attempts)::integer)),lease_token=NULL,lease_until=NULL,last_error_code=p_code
    WHERE id=p_id AND state='processing' AND lease_token=p_lease AND lease_until>now();
  RETURN FOUND;
END $$;
-- Exact cosine search (no ANN index until scale/recall calibration). Never exposes private text or raw vectors.
CREATE FUNCTION public.v2_find_semantic_candidates(p_version uuid,p_model text,p_limit integer DEFAULT 20)
RETURNS TABLE(version_id uuid,similarity double precision) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,private,public,extensions,pg_temp AS $$
  SELECT candidate.version_id,1-(candidate.embedding OPERATOR(extensions.<=>) source.query_embedding)
  FROM private.v2_version_embeddings source JOIN private.v2_version_embeddings candidate
    ON candidate.model_key=source.model_key AND candidate.version_id<>source.version_id
  WHERE source.version_id=p_version AND source.model_key=p_model
    AND private.v2_embedding_eligible(source.version_id,p_model)
    AND private.v2_embedding_eligible(candidate.version_id,p_model)
    AND source.input_hash=private.v2_embedding_hash(source.version_id)
    AND candidate.input_hash=private.v2_embedding_hash(candidate.version_id)
  ORDER BY candidate.embedding OPERATOR(extensions.<=>) source.query_embedding,candidate.version_id
  LIMIT least(greatest(coalesce(p_limit,20),1),100)
$$;
REVOKE ALL ON FUNCTION private.v2_embedding_text(uuid),private.v2_embedding_hash(uuid),private.v2_embedding_eligible(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_reconcile_semantic_jobs(text,integer),public.v2_claim_semantic_job(text),public.v2_complete_semantic_job(uuid,uuid,extensions.vector,extensions.vector),public.v2_fail_semantic_job(uuid,uuid,text),public.v2_find_semantic_candidates(uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_reconcile_semantic_jobs(text,integer),public.v2_claim_semantic_job(text),public.v2_complete_semantic_job(uuid,uuid,extensions.vector,extensions.vector),public.v2_fail_semantic_job(uuid,uuid,text),public.v2_find_semantic_candidates(uuid,text,integer) TO service_role;
COMMIT;
