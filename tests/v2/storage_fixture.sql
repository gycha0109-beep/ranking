-- Disposable fixture only. Not a substitute for V1 full schema replay.
-- Auth claim functions and authorization dependencies simulate the existing V1 interface.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,display_name text NOT NULL);
CREATE TABLE public.items(id uuid PRIMARY KEY,title text NOT NULL,status text NOT NULL,moderation_status text NOT NULL);
CREATE TABLE public.user_sanctions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),target_user_id uuid NOT NULL,sanction_type text NOT NULL,starts_at timestamptz NOT NULL,ends_at timestamptz);
CREATE TABLE public.user_sanction_states(sanction_id uuid PRIMARY KEY REFERENCES public.user_sanctions(id),state text NOT NULL);
CREATE TABLE private.fixture_moderators(user_id uuid PRIMARY KEY);
CREATE FUNCTION private.assert_user_capability(u uuid,c text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF u IS NULL OR c NOT IN ('engagement_write','comment_write') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.user_sanctions s JOIN public.user_sanction_states ss ON ss.sanction_id=s.id WHERE s.target_user_id=u AND s.sanction_type='account_suspension' AND ss.state='active' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now())) THEN
    RAISE EXCEPTION 'suspended' USING ERRCODE='P0003';
  END IF;
END $$;
CREATE FUNCTION private.assert_admin_capability(c text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF c<>'moderation_review' OR NOT EXISTS(SELECT 1 FROM private.fixture_moderators WHERE user_id=auth.uid()) THEN
    RAISE EXCEPTION 'not a moderator' USING ERRCODE='42501';
  END IF;
END $$;
INSERT INTO public.profiles VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Author A'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Author B'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Moderator');
INSERT INTO private.fixture_moderators VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.items VALUES
 ('11111111-1111-4111-8111-111111111111','Game A','active','clean'),
 ('22222222-2222-4222-8222-222222222222','Game B','active','clean'),
 ('33333333-3333-4333-8333-333333333333','Hidden','hidden','clean');
