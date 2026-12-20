-- Additive V2 change. Signup metadata supplies the label; existing public URLs are preserved.
BEGIN;
LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;

-- Snapshot legacy labels without renaming users; reserve new names atomically.
CREATE TABLE private.v2_author_nicknames(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 display_name text NOT NULL,
 name_key text COLLATE "C" NOT NULL,
 legacy boolean NOT NULL DEFAULT false
);
ALTER TABLE private.v2_author_nicknames ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.v2_author_nicknames FROM PUBLIC,anon,authenticated,service_role;
CREATE UNIQUE INDEX v2_author_nicknames_new_unique ON private.v2_author_nicknames(name_key) WHERE NOT legacy;
CREATE INDEX v2_author_nicknames_lookup ON private.v2_author_nicknames(name_key);

CREATE FUNCTION private.v2_nickname_key(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
 SELECT lower(regexp_replace(normalize(p_name,NFKC), '[[:space:]​‌‍﻿]+', '', 'g'))
$$;
REVOKE ALL ON FUNCTION private.v2_nickname_key(text) FROM PUBLIC,anon,authenticated,service_role;

INSERT INTO private.v2_author_nicknames(user_id,display_name,name_key,legacy)
SELECT id,name,private.v2_nickname_key(name),true
FROM (SELECT id,btrim(raw_user_meta_data->>'display_name') AS name FROM auth.users) AS existing
WHERE char_length(name) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]@<>]'
  AND private.v2_nickname_key(name) <> '';

CREATE FUNCTION private.v2_claim_nickname(p_user uuid,p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n text:=btrim(p_name); k text:=private.v2_nickname_key(n);
BEGIN
 IF n IS NULL OR char_length(n) NOT BETWEEN 1 AND 40 OR n ~ '[[:cntrl:]@<>]'
    OR k='' OR k ~ '[[:cntrl:]@<>]'
 THEN RAISE EXCEPTION 'invalid nickname' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT FROM private.v2_author_nicknames WHERE user_id=p_user) THEN RETURN; END IF;
 IF EXISTS(SELECT FROM private.v2_author_nicknames WHERE name_key=k AND user_id<>p_user)
 THEN RAISE EXCEPTION 'nickname is already in use' USING ERRCODE='23505'; END IF;
 -- The partial unique index still rejects simultaneous claims for the same key.
 INSERT INTO private.v2_author_nicknames(user_id,display_name,name_key) VALUES(p_user,n,k)
 ON CONFLICT (user_id) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION private.v2_claim_nickname(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.v2_on_rankwiki_signup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.raw_user_meta_data->>'rankingwiki_signup'='v2' THEN
  PERFORM private.v2_claim_nickname(NEW.id,NEW.raw_user_meta_data->>'display_name');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.v2_on_rankwiki_signup() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rankingwiki_v2_claim_signup_nickname AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION private.v2_on_rankwiki_signup();

CREATE FUNCTION public.v2_signup_nickname_taken(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM private.v2_author_nicknames WHERE name_key=private.v2_nickname_key(p_name))
$$;
REVOKE ALL ON FUNCTION public.v2_signup_nickname_taken(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v2_signup_nickname_taken(text) TO service_role;

CREATE FUNCTION private.v2_author_label(p_user uuid,p_legacy_handle text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(
  (SELECT display_name FROM private.v2_author_nicknames WHERE user_id=p_user),
  CASE WHEN p_legacy_handle ~ '^[a-z0-9][a-z0-9_-]{2,29}$'
             AND p_legacy_handle !~ '^rw-[0-9a-f]{27}$'
       THEN p_legacy_handle ELSE '랭킹위키 회원' END
 )
$$;
REVOKE ALL ON FUNCTION private.v2_author_label(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.v2_my_author_identity() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); h text;
BEGIN
 SELECT handle INTO h FROM private.v2_author_profiles WHERE user_id=u;
 RETURN jsonb_build_object('handle',h,'display_name',private.v2_author_label(u,h));
END $$;

CREATE FUNCTION public.v2_ensure_author_identity() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); h text; n text;
BEGIN
 IF NOT EXISTS(SELECT FROM private.v2_author_nicknames WHERE user_id=u) THEN
  SELECT raw_user_meta_data->>'display_name' INTO n FROM auth.users WHERE id=u;
  IF n IS NOT NULL THEN PERFORM private.v2_claim_nickname(u,n); END IF;
 END IF;
 FOR attempt IN 1..4 LOOP
  SELECT handle INTO h FROM private.v2_author_profiles WHERE user_id=u;
  IF h IS NOT NULL THEN RETURN h; END IF;
  INSERT INTO private.v2_author_profiles(user_id,handle)
   VALUES(u,'rw-'||left(replace(gen_random_uuid()::text,'-',''),27))
   ON CONFLICT DO NOTHING RETURNING handle INTO h;
  IF h IS NOT NULL THEN RETURN h; END IF;
 END LOOP;
 RAISE EXCEPTION 'author identity unavailable' USING ERRCODE='40001';
END $$;

-- Only the app server can decorate results already authorized by existing read RPCs.
-- Accept bounded handles, not account IDs, and never return auth records.
CREATE FUNCTION public.v2_author_labels(p_handles text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE labels jsonb;
BEGIN
 IF coalesce(cardinality(p_handles),0)>200
   OR EXISTS(SELECT 1 FROM unnest(p_handles) h WHERE h !~ '^[a-z0-9][a-z0-9_-]{2,29}$' OR h IS NULL)
 THEN RAISE EXCEPTION 'invalid author list' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE singleton AND enabled) THEN RETURN '{}'::jsonb; END IF;
 SELECT coalesce(jsonb_object_agg(a.handle,private.v2_author_label(a.user_id,a.handle)),'{}'::jsonb)
 INTO labels FROM private.v2_author_profiles a WHERE a.handle=ANY(p_handles);
 RETURN labels;
END $$;
REVOKE ALL ON FUNCTION public.v2_my_author_identity(),public.v2_ensure_author_identity(),public.v2_author_labels(text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v2_my_author_identity(),public.v2_ensure_author_identity() TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v2_author_labels(text[]) TO service_role;
-- Keep old RPC for rollback and existing links; no interactive handle setting is exposed by the new app.
COMMIT;
