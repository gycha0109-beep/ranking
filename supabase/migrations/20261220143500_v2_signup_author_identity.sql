-- Additive V2 change. Signup metadata supplies the label; existing public URLs are preserved.
BEGIN;

CREATE FUNCTION private.v2_author_label(p_user uuid,p_legacy_handle text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(
  (SELECT CASE WHEN char_length(name) BETWEEN 1 AND 40
                 AND name !~ '[[:cntrl:]@<>]'
                THEN name END
     FROM (SELECT btrim(raw_user_meta_data->>'display_name') AS name FROM auth.users WHERE id=p_user) n),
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
DECLARE u uuid:=private.v2_actor(); h text;
BEGIN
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
