-- RankingWiki V2: independent personal posts, immutable published content, private storage.
-- All access via explicitly granted RPCs; no category dependency.
BEGIN;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE private.v2_feature_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO private.v2_feature_gate(singleton,enabled) VALUES(true,false);
ALTER TABLE private.v2_feature_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_feature_gate FROM PUBLIC,anon,authenticated;
CREATE TABLE private.v2_author_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.v2_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES private.v2_author_profiles(user_id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  lifecycle text NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active','hidden')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','unlisted','private')),
  latest_version_id uuid,
  published_version_id uuid,
  forked_from_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(author_id,slug)
);
CREATE TABLE private.v2_item_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id uuid NOT NULL REFERENCES private.v2_author_profiles(user_id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
  item_type text NOT NULL CHECK (char_length(btrim(item_type)) BETWEEN 1 AND 80),
  discriminator text NOT NULL DEFAULT '' CHECK (char_length(discriminator)<=200),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','resolved','rejected')),
  resolved_item_id uuid REFERENCES public.items(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state='resolved') = (resolved_item_id IS NOT NULL)),
  UNIQUE(proposer_id,label,item_type,discriminator)
);
CREATE TABLE private.v2_post_drafts (
  post_id uuid PRIMARY KEY REFERENCES private.v2_posts(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision>=0),
  title text NOT NULL DEFAULT '' CHECK(char_length(title)<=200),
  criteria_text text NOT NULL DEFAULT '' CHECK(char_length(criteria_text)<=2000),
  body text NOT NULL DEFAULT '' CHECK(char_length(body)<=12000),
  locale text NOT NULL DEFAULT 'ko-KR' CHECK(locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  requested_visibility text NOT NULL DEFAULT 'public' CHECK(requested_visibility IN ('public','unlisted','private')),
  entries jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(entries)='array' AND jsonb_array_length(entries)<=30),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.v2_post_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES private.v2_posts(id) ON DELETE CASCADE,
  version_no integer NOT NULL CHECK(version_no>0),
  draft_revision integer NOT NULL CHECK(draft_revision>=0),
  title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 200),
  criteria_text text NOT NULL CHECK(char_length(btrim(criteria_text)) BETWEEN 1 AND 2000),
  body text NOT NULL CHECK(char_length(body)<=12000),
  locale text NOT NULL,
  requested_visibility text NOT NULL CHECK(requested_visibility IN ('public','unlisted','private')),
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id,version_no), UNIQUE(post_id,draft_revision), UNIQUE(post_id,id)
);
ALTER TABLE private.v2_posts
  ADD FOREIGN KEY(id,latest_version_id) REFERENCES private.v2_post_versions(post_id,id) DEFERRABLE INITIALLY DEFERRED,
  ADD FOREIGN KEY(id,published_version_id) REFERENCES private.v2_post_versions(post_id,id) DEFERRABLE INITIALLY DEFERRED,
  ADD FOREIGN KEY(forked_from_version_id) REFERENCES private.v2_post_versions(id) ON DELETE SET NULL;
CREATE INDEX v2_posts_fork_idx ON private.v2_posts(forked_from_version_id);
CREATE TABLE private.v2_post_entries (
  version_id uuid NOT NULL REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK(position BETWEEN 1 AND 30),
  canonical_item_id uuid REFERENCES public.items(id) ON DELETE RESTRICT,
  proposal_id uuid REFERENCES private.v2_item_proposals(id) DEFERRABLE INITIALLY DEFERRED,
  authored_label text NOT NULL CHECK(char_length(btrim(authored_label)) BETWEEN 1 AND 200),
  note text NOT NULL DEFAULT '' CHECK(char_length(note)<=2000),
  PRIMARY KEY(version_id,position),
  CHECK ((canonical_item_id IS NULL) <> (proposal_id IS NULL)),
  UNIQUE(version_id,canonical_item_id), UNIQUE(version_id,proposal_id)
);
CREATE INDEX v2_entries_item_idx ON private.v2_post_entries(canonical_item_id);
CREATE INDEX v2_entries_proposal_idx ON private.v2_post_entries(proposal_id);
CREATE TABLE private.v2_publication_reviews (
  version_id uuid PRIMARY KEY REFERENCES private.v2_post_versions(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK(decision IN ('pending','approved','rejected','private')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz
);
CREATE TABLE private.v2_create_requests (
  author_id uuid NOT NULL REFERENCES private.v2_author_profiles(user_id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK(char_length(request_key) BETWEEN 1 AND 128),
  slug text NOT NULL,
  fork_version_id uuid,
  post_id uuid NOT NULL REFERENCES private.v2_posts(id) ON DELETE CASCADE,
  PRIMARY KEY(author_id,request_key)
);
CREATE INDEX v2_create_requests_post_idx ON private.v2_create_requests(post_id);
CREATE TABLE private.v2_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES private.v2_posts(id) ON DELETE CASCADE,
  version_id uuid,
  kind text NOT NULL CHECK(kind IN ('publication_requested','publication_approved','post_hidden','post_private')),
  dedupe_key text NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','done','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(post_id,version_id) REFERENCES private.v2_post_versions(post_id,id) ON DELETE CASCADE
);
CREATE INDEX v2_outbox_state_idx ON private.v2_outbox(state,created_at);
CREATE INDEX v2_outbox_post_idx ON private.v2_outbox(post_id,version_id);
CREATE INDEX v2_proposals_resolved_idx ON private.v2_item_proposals(resolved_item_id);
CREATE INDEX v2_reviews_actor_idx ON private.v2_publication_reviews(reviewed_by);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['v2_author_profiles','v2_posts','v2_item_proposals','v2_post_drafts','v2_post_versions','v2_post_entries','v2_publication_reviews','v2_create_requests','v2_outbox'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC, anon, authenticated',t);
  END LOOP;
END $$;

-- Helpers execute with RPC owner's rights; never granted to API roles.
CREATE FUNCTION private.v2_actor() RETURNS uuid LANGUAGE plpgsql
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true'
    OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u) THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RAISE EXCEPTION 'V2 disabled' USING ERRCODE='42501'; END IF;
  PERFORM private.assert_user_capability(u,'engagement_write');
  RETURN u;
END $$;
CREATE FUNCTION private.v2_item_eligible(i uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,public,private,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.items x WHERE x.id=i AND x.status='active'
    AND x.moderation_status IN ('clean','suggestive'))
$$;
CREATE FUNCTION private.v2_entries_valid(a uuid,e jsonb,minimum integer) RETURNS void LANGUAGE plpgsql
SET search_path=pg_catalog,public,private,pg_temp AS $$
DECLARE x jsonb; c uuid; p uuid;
BEGIN
  IF e IS NULL OR jsonb_typeof(e)<>'array' THEN RAISE EXCEPTION 'entries must be an array' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(e) NOT BETWEEN minimum AND 30 THEN RAISE EXCEPTION 'invalid entry count' USING ERRCODE='22023'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(e) LOOP
    IF jsonb_typeof(x)<>'object' THEN RAISE EXCEPTION 'invalid entry' USING ERRCODE='22023'; END IF;
    IF jsonb_typeof(x->'label') IS DISTINCT FROM 'string'
      OR char_length(btrim(x->>'label')) NOT BETWEEN 1 AND 200
      OR (x ? 'note' AND (jsonb_typeof(x->'note') IS DISTINCT FROM 'string' OR char_length(x->>'note')>2000))
      OR (x - ARRAY['item_id','proposal_id','label','note'])<>'{}'::jsonb THEN
      RAISE EXCEPTION 'invalid entry fields' USING ERRCODE='22023';
    END IF;
    c := (x->>'item_id')::uuid; p := (x->>'proposal_id')::uuid;
    IF (c IS NULL)=(p IS NULL) OR
       (c IS NOT NULL AND NOT private.v2_item_eligible(c)) OR
       (p IS NOT NULL AND NOT EXISTS(SELECT 1 FROM private.v2_item_proposals q WHERE q.id=p AND q.proposer_id=a AND q.state<>'rejected')) THEN
      RAISE EXCEPTION 'invalid or unavailable item' USING ERRCODE='22023';
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(e) AS item(value) GROUP BY coalesce((item.value->>'item_id')::uuid,(item.value->>'proposal_id')::uuid) HAVING count(*)>1)
    THEN RAISE EXCEPTION 'duplicate items' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.v2_set_author_handle(p_handle text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); h text:=lower(btrim(p_handle)); existing text;
BEGIN
  IF h IS NULL OR h !~ '^[a-z0-9][a-z0-9_-]{2,29}$' THEN RAISE EXCEPTION 'invalid handle' USING ERRCODE='22023'; END IF;
  INSERT INTO private.v2_author_profiles(user_id,handle) VALUES(u,h) ON CONFLICT(user_id) DO NOTHING;
  SELECT handle INTO existing FROM private.v2_author_profiles WHERE user_id=u;
  IF existing<>h THEN RAISE EXCEPTION 'handle change is not supported yet' USING ERRCODE='22023'; END IF;
  RETURN existing;
END $$;
CREATE FUNCTION public.v2_propose_item(p_label text,p_type text,p_discriminator text DEFAULT '') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result uuid;
BEGIN
  INSERT INTO private.v2_item_proposals(proposer_id,label,item_type,discriminator)
    VALUES(u,btrim(p_label),btrim(p_type),btrim(p_discriminator))
    ON CONFLICT(proposer_id,label,item_type,discriminator) DO NOTHING RETURNING id INTO result;
  IF result IS NULL THEN SELECT id INTO result FROM private.v2_item_proposals WHERE proposer_id=u
    AND label=btrim(p_label) AND item_type=btrim(p_type) AND discriminator=btrim(p_discriminator); END IF;
  RETURN result;
END $$;

CREATE FUNCTION private.v2_visible_version(v uuid, allow_unlisted boolean) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,public,private,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM private.v2_posts p JOIN private.v2_publication_reviews r ON r.version_id=p.published_version_id
    WHERE p.published_version_id=v AND p.lifecycle='active' AND r.decision='approved'
      AND EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE singleton AND enabled)
      AND (p.visibility='public' OR (allow_unlisted AND p.visibility='unlisted'))
      AND NOT EXISTS(SELECT 1 FROM private.v2_post_entries e WHERE e.version_id=v AND e.canonical_item_id IS NOT NULL AND NOT private.v2_item_eligible(e.canonical_item_id))
      AND NOT EXISTS(SELECT 1 FROM private.v2_post_entries e JOIN private.v2_item_proposals q ON q.id=e.proposal_id WHERE e.version_id=v AND (q.state='rejected' OR (q.state='resolved' AND NOT private.v2_item_eligible(q.resolved_item_id))))
      AND NOT EXISTS(SELECT 1 FROM public.user_sanctions s JOIN public.user_sanction_states ss ON ss.sanction_id=s.id
        WHERE s.target_user_id=p.author_id AND ss.state='active' AND s.sanction_type='account_suspension'
          AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()))
  )
$$;

CREATE FUNCTION public.v2_create_post(p_slug text,p_request_key text,p_fork_version uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result uuid; old private.v2_create_requests%ROWTYPE; source private.v2_post_versions%ROWTYPE;
  entry record; proposal uuid; copied jsonb:='[]';
BEGIN
  IF p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'invalid request key' USING ERRCODE='22023'; END IF;
  -- Serialize retries from this author; no client-supplied author ID.
  PERFORM pg_advisory_xact_lock(hashtextextended('rwv2:create:'||u::text,0));
  SELECT * INTO old FROM private.v2_create_requests WHERE author_id=u AND request_key=p_request_key;
  IF FOUND THEN
    IF old.slug IS DISTINCT FROM p_slug OR old.fork_version_id IS DISTINCT FROM p_fork_version THEN
      RAISE EXCEPTION 'idempotency conflict' USING ERRCODE='23505';
    END IF;
    RETURN old.post_id;
  END IF;
  IF p_fork_version IS NOT NULL THEN
    SELECT v.* INTO source FROM private.v2_post_versions v JOIN private.v2_posts p ON p.id=v.post_id
      WHERE v.id=p_fork_version AND (private.v2_visible_version(v.id,true) OR (p.author_id=u AND p.lifecycle='active'));
    IF NOT FOUND THEN RAISE EXCEPTION 'source not available' USING ERRCODE='P0002'; END IF;
    FOR entry IN SELECT e.*, q.label AS proposal_label,q.item_type,q.discriminator FROM private.v2_post_entries e
      LEFT JOIN private.v2_item_proposals q ON q.id=e.proposal_id WHERE e.version_id=source.id ORDER BY e.position LOOP
      proposal:=NULL;
      IF entry.proposal_id IS NOT NULL THEN
        proposal:=public.v2_propose_item(entry.proposal_label,entry.item_type,entry.discriminator);
      END IF;
      copied:=copied||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('item_id',entry.canonical_item_id,'proposal_id',proposal,'label',entry.authored_label,'note','')));
    END LOOP;
    PERFORM private.v2_entries_valid(u,copied,2);
  END IF;
  INSERT INTO private.v2_posts(author_id,slug,forked_from_version_id) VALUES(u,p_slug,p_fork_version) RETURNING id INTO result;
  INSERT INTO private.v2_post_drafts(post_id,title,criteria_text,locale,entries) VALUES(result,coalesce(source.title,''),coalesce(source.criteria_text,''),coalesce(source.locale,'ko-KR'),copied);
  INSERT INTO private.v2_create_requests VALUES(u,p_request_key,p_slug,p_fork_version,result);
  RETURN result;
END $$;

CREATE FUNCTION public.v2_get_my_draft(p_post uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
  SELECT to_jsonb(d)||jsonb_build_object('slug',p.slug,'latest_version_id',p.latest_version_id,'published_version_id',p.published_version_id,'visibility',p.visibility,'lifecycle',p.lifecycle,'latest_decision',(SELECT r.decision FROM private.v2_publication_reviews r WHERE r.version_id=p.latest_version_id))
  INTO result FROM private.v2_post_drafts d JOIN private.v2_posts p ON p.id=d.post_id WHERE p.id=p_post AND p.author_id=u;
  IF result IS NULL THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
  RETURN result;
END $$;
CREATE FUNCTION public.v2_save_draft(p_post uuid,p_revision integer,p_title text,p_criteria text,p_body text,p_locale text,p_visibility text,p_entries jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result integer;
BEGIN
  PERFORM 1 FROM private.v2_posts WHERE id=p_post AND author_id=u AND lifecycle='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
  PERFORM private.v2_entries_valid(u,p_entries,0);
  UPDATE private.v2_post_drafts SET revision=revision+1,title=p_title,criteria_text=p_criteria,body=p_body,locale=p_locale,requested_visibility=p_visibility,entries=p_entries,updated_at=now()
    WHERE post_id=p_post AND revision=p_revision RETURNING revision INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'stale draft' USING ERRCODE='40001'; END IF;
  UPDATE private.v2_posts SET updated_at=now() WHERE id=p_post;
  RETURN result;
END $$;

CREATE FUNCTION public.v2_publish_post(p_post uuid,p_revision integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); d private.v2_post_drafts%ROWTYPE; v uuid; n integer; decision text;
BEGIN
  PERFORM 1 FROM private.v2_posts WHERE id=p_post AND author_id=u AND lifecycle='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
  SELECT x.id,r.decision INTO v,decision FROM private.v2_post_versions x JOIN private.v2_publication_reviews r ON r.version_id=x.id WHERE x.post_id=p_post AND x.draft_revision=p_revision;
  IF FOUND THEN RETURN jsonb_build_object('version_id',v,'decision',decision); END IF;
  SELECT * INTO d FROM private.v2_post_drafts WHERE post_id=p_post;
  IF d.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'stale draft' USING ERRCODE='40001'; END IF;
  PERFORM private.v2_entries_valid(u,d.entries,2);
  SELECT coalesce(max(version_no),0)+1 INTO n FROM private.v2_post_versions WHERE post_id=p_post;
  INSERT INTO private.v2_post_versions(post_id,version_no,draft_revision,title,criteria_text,body,locale,requested_visibility,content_hash)
    VALUES(p_post,n,d.revision,d.title,d.criteria_text,d.body,d.locale,d.requested_visibility,
      encode(sha256(convert_to(jsonb_build_object('title',d.title,'criteria',d.criteria_text,'body',d.body,'locale',d.locale,'visibility',d.requested_visibility,'entries',d.entries)::text,'UTF8')),'hex'))
    RETURNING id INTO v;
  INSERT INTO private.v2_post_entries(version_id,position,canonical_item_id,proposal_id,authored_label,note)
    SELECT v,ord::integer,(e->>'item_id')::uuid,(e->>'proposal_id')::uuid,e->>'label',coalesce(e->>'note','')
    FROM jsonb_array_elements(d.entries) WITH ORDINALITY t(e,ord);
  decision:=CASE WHEN d.requested_visibility='private' THEN 'private' ELSE 'pending' END;
  INSERT INTO private.v2_publication_reviews(version_id,decision) VALUES(v,decision);
  UPDATE private.v2_posts SET latest_version_id=v,updated_at=now(),
    visibility=CASE WHEN d.requested_visibility='private' THEN 'private'
      WHEN d.requested_visibility='unlisted' AND visibility='public' THEN 'private' ELSE visibility END,
    published_version_id=CASE WHEN d.requested_visibility='private' OR (d.requested_visibility='unlisted' AND visibility='public') THEN NULL ELSE published_version_id END
    WHERE id=p_post;
  INSERT INTO private.v2_outbox(post_id,version_id,kind,dedupe_key) VALUES(p_post,v,
    CASE WHEN decision='private' THEN 'post_private' ELSE 'publication_requested' END,
    'publish:'||v::text);
  RETURN jsonb_build_object('version_id',v,'decision',decision);
END $$;

CREATE FUNCTION public.v2_review_publication(p_version uuid,p_approve boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); v private.v2_post_versions%ROWTYPE; p private.v2_posts%ROWTYPE; v_decision text; current_decision text;
BEGIN
  PERFORM private.assert_admin_capability('moderation_review');
  IF p_approve IS NULL THEN RAISE EXCEPTION 'decision required' USING ERRCODE='22023'; END IF;
  SELECT * INTO v FROM private.v2_post_versions WHERE id=p_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'version not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO p FROM private.v2_posts WHERE id=v.post_id FOR UPDATE;
  IF p.author_id=u THEN RAISE EXCEPTION 'self review forbidden' USING ERRCODE='42501'; END IF;
  SELECT r.decision INTO current_decision FROM private.v2_publication_reviews r WHERE version_id=v.id;
  v_decision:=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
  IF p.latest_version_id IS DISTINCT FROM v.id OR p.lifecycle<>'active' OR current_decision<>'pending' THEN
    IF p.latest_version_id=v.id AND current_decision=v_decision THEN RETURN v_decision; END IF;
    RAISE EXCEPTION 'review conflict' USING ERRCODE='40001';
  END IF;
  IF p_approve THEN
    PERFORM private.assert_user_capability(p.author_id,'engagement_write');
    IF EXISTS(SELECT 1 FROM private.v2_post_entries e WHERE e.version_id=v.id AND e.canonical_item_id IS NOT NULL AND NOT private.v2_item_eligible(e.canonical_item_id))
      OR EXISTS(SELECT 1 FROM private.v2_post_entries e JOIN private.v2_item_proposals q ON q.id=e.proposal_id WHERE e.version_id=v.id AND (q.state='rejected' OR (q.state='resolved' AND NOT private.v2_item_eligible(q.resolved_item_id)))) THEN
      RAISE EXCEPTION 'unavailable item' USING ERRCODE='22023';
    END IF;
    UPDATE private.v2_posts SET published_version_id=v.id,visibility=v.requested_visibility,updated_at=now() WHERE id=p.id;
    INSERT INTO private.v2_outbox(post_id,version_id,kind,dedupe_key) VALUES(p.id,v.id,'publication_approved','approve:'||v.id::text);
  END IF;
  UPDATE private.v2_publication_reviews SET decision=v_decision,reviewed_by=u,reviewed_at=now() WHERE version_id=v.id;
  RETURN v_decision;
END $$;

CREATE FUNCTION public.v2_hide_post(p_post uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=auth.uid(); p private.v2_posts%ROWTYPE;
BEGIN
  -- Hiding own content remains available to suspended authors.
  IF u IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM private.v2_posts WHERE id=p_post AND author_id=u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'post not found' USING ERRCODE='P0002'; END IF;
  IF p.lifecycle='hidden' THEN RETURN; END IF;
  UPDATE private.v2_posts SET lifecycle='hidden',visibility='private',published_version_id=NULL,updated_at=now() WHERE id=p.id;
  INSERT INTO private.v2_outbox(post_id,version_id,kind,dedupe_key) VALUES(p.id,p.latest_version_id,'post_hidden','hide:'||p.id::text);
END $$;
CREATE FUNCTION public.v2_get_public_post(p_handle text,p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp AS $$
  SELECT jsonb_build_object('id',p.id,'handle',a.handle,'slug',p.slug,'version_id',v.id,'version_no',v.version_no,
      'title',v.title,'criteria_text',v.criteria_text,'body',v.body,'locale',v.locale,'visibility',p.visibility,
      'forked_from_version_id',CASE WHEN private.v2_visible_version(p.forked_from_version_id,false) THEN p.forked_from_version_id ELSE NULL END,
      'entries',(SELECT jsonb_agg(jsonb_build_object('position',e.position,'item_id',coalesce(e.canonical_item_id,q.resolved_item_id),'label',e.authored_label,'note',e.note,'unresolved',e.canonical_item_id IS NULL AND q.resolved_item_id IS NULL) ORDER BY e.position)
        FROM private.v2_post_entries e LEFT JOIN private.v2_item_proposals q ON q.id=e.proposal_id WHERE e.version_id=v.id))
    FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_post_versions v ON v.id=p.published_version_id
    WHERE a.handle=p_handle AND p.slug=p_slug AND private.v2_visible_version(v.id,true)
$$;

REVOKE ALL ON FUNCTION private.v2_actor(),private.v2_item_eligible(uuid),private.v2_entries_valid(uuid,jsonb,integer),private.v2_visible_version(uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_set_author_handle(text),public.v2_propose_item(text,text,text),public.v2_create_post(text,text,uuid),public.v2_get_my_draft(uuid),public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_publish_post(uuid,integer),public.v2_review_publication(uuid,boolean),public.v2_hide_post(uuid),public.v2_get_public_post(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_set_author_handle(text),public.v2_propose_item(text,text,text),public.v2_create_post(text,text,uuid),public.v2_get_my_draft(uuid),public.v2_save_draft(uuid,integer,text,text,text,text,text,jsonb),public.v2_publish_post(uuid,integer),public.v2_review_publication(uuid,boolean),public.v2_hide_post(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v2_get_public_post(text,text) TO anon,authenticated;
CREATE FUNCTION public.v2_list_my_posts(p_limit integer DEFAULT 30,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
  IF (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.updated_at DESC,q.id DESC),'[]'::jsonb) INTO result FROM (
    SELECT p.id,p.slug,p.lifecycle,p.visibility,p.latest_version_id,p.published_version_id,d.title,d.revision,p.updated_at,r.decision
    FROM private.v2_posts p JOIN private.v2_post_drafts d ON d.post_id=p.id LEFT JOIN private.v2_publication_reviews r ON r.version_id=p.latest_version_id
    WHERE p.author_id=u AND (p_before IS NULL OR (p.updated_at,p.id)<(p_before,p_before_id))
    ORDER BY p.updated_at DESC,p.id DESC LIMIT least(greatest(coalesce(p_limit,30),1),100)
  ) q;
  RETURN result;
END $$;

CREATE FUNCTION public.v2_get_review_candidate(p_version uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
  PERFORM private.assert_admin_capability('moderation_review');
  SELECT jsonb_build_object('version_id',v.id,'post_id',p.id,'handle',a.handle,'title',v.title,'criteria_text',v.criteria_text,'body',v.body,'locale',v.locale,'visibility',v.requested_visibility,'decision',r.decision,
      'entries',(SELECT jsonb_agg(jsonb_build_object('position',e.position,'item_id',e.canonical_item_id,'proposal_id',e.proposal_id,'label',e.authored_label,'note',e.note) ORDER BY e.position) FROM private.v2_post_entries e WHERE e.version_id=v.id))
    INTO result
    FROM private.v2_post_versions v JOIN private.v2_posts p ON p.latest_version_id=v.id JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_publication_reviews r ON r.version_id=v.id
    WHERE v.id=p_version AND r.decision='pending' AND p.lifecycle='active' AND p.author_id<>u;
  IF result IS NULL THEN RAISE EXCEPTION 'review candidate not found' USING ERRCODE='P0002'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.v2_list_pending_publications(p_limit integer DEFAULT 30) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
  PERFORM private.assert_admin_capability('moderation_review');
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.version_id),'[]'::jsonb) INTO result FROM (
    SELECT v.id AS version_id,p.id AS post_id,a.handle,v.title,v.created_at
    FROM private.v2_post_versions v JOIN private.v2_posts p ON p.latest_version_id=v.id JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_publication_reviews r ON r.version_id=v.id
    WHERE r.decision='pending' AND p.lifecycle='active' AND p.author_id<>u
    ORDER BY v.created_at,v.id LIMIT least(greatest(coalesce(p_limit,30),1),100)
  ) q;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_list_my_posts(integer,timestamptz,uuid),public.v2_get_review_candidate(uuid),public.v2_list_pending_publications(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_list_my_posts(integer,timestamptz,uuid),public.v2_get_review_candidate(uuid),public.v2_list_pending_publications(integer) TO authenticated;

CREATE FUNCTION public.v2_fork_post(p_source_post uuid,p_source_version uuid,p_slug text,p_request_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM private.v2_post_versions v JOIN private.v2_posts p ON p.id=v.post_id
    WHERE v.id=p_source_version AND p.id=p_source_post
      AND (private.v2_visible_version(v.id,true) OR (p.author_id=u AND p.lifecycle='active'))) THEN
    RAISE EXCEPTION 'source not available' USING ERRCODE='P0002';
  END IF;
  RETURN public.v2_create_post(p_slug,p_request_key,p_source_version);
END $$;
CREATE FUNCTION public.v2_list_author_posts(p_handle text,p_limit integer DEFAULT 30,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp AS $$
DECLARE result jsonb;
BEGIN
  IF (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.published_at DESC,q.id DESC),'[]'::jsonb) INTO result FROM (
    SELECT p.id,p.slug,a.handle,v.id AS version_id,v.title,v.criteria_text,v.created_at AS published_at
    FROM private.v2_posts p JOIN private.v2_author_profiles a ON a.user_id=p.author_id JOIN private.v2_post_versions v ON v.id=p.published_version_id
    WHERE a.handle=p_handle AND private.v2_visible_version(v.id,false)
      AND (p_before IS NULL OR (v.created_at,p.id)<(p_before,p_before_id))
    ORDER BY v.created_at DESC,p.id DESC LIMIT least(greatest(coalesce(p_limit,30),1),100)
  ) q;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.v2_fork_post(uuid,uuid,text,text),public.v2_list_author_posts(text,integer,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_fork_post(uuid,uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v2_list_author_posts(text,integer,timestamptz,uuid) TO anon,authenticated;

COMMIT;
