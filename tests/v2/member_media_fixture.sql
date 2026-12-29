-- Disposable PostgreSQL cluster ONLY; synthetic baseline prerequisites, not a Supabase migration.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA private; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY);
CREATE TABLE public.items(id uuid PRIMARY KEY,status text,moderation_status text);
CREATE TABLE public.user_sanctions(id uuid PRIMARY KEY,target_user_id uuid,sanction_type text,starts_at timestamptz,ends_at timestamptz);
CREATE TABLE public.user_sanction_states(sanction_id uuid,state text);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,metadata jsonb);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage,auth TO anon,authenticated,service_role;
GRANT ALL ON storage.objects TO anon,authenticated;
CREATE POLICY fixture_broad_allow ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE FUNCTION private.assert_user_capability(uuid,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RETURN; END$$;
CREATE FUNCTION private.assert_admin_capability(text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF auth.uid() IS DISTINCT FROM '00000000-0000-4000-8000-000000000002'::uuid THEN RAISE EXCEPTION 'not reviewer' USING ERRCODE='42501'; END IF; END$$;
