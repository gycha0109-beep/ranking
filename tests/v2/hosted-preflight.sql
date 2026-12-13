-- Read-only deployment preflight. No account rows, secrets, or modifications.
SELECT jsonb_build_object(
 'version',current_setting('server_version'),
 'required_columns_present',(
 SELECT count(*) FROM (VALUES
 ('items','id','uuid'),('items','title','text'),('items','slug','text'),
 ('items','item_type','text'),('items','status','text'),('items','moderation_status','text'),
 ('profiles','id','uuid'),('user_sanctions','id','uuid'),('user_sanctions','target_user_id','uuid'),
 ('user_sanctions','sanction_type','text'),('user_sanctions','starts_at','timestamptz'),
 ('user_sanctions','ends_at','timestamptz'),('user_sanction_states','sanction_id','uuid'),
 ('user_sanction_states','state','text')) AS need(t,c,typ)
 JOIN information_schema.columns col ON col.table_schema='public'
 AND col.table_name=need.t AND col.column_name=need.c AND col.udt_name=need.typ),
 'required_functions_present',(SELECT count(*) FROM unnest(ARRAY[
 'private.assert_admin_capability(text)','private.assert_user_capability(uuid,text)','auth.uid()','auth.jwt()']) s
 WHERE to_regprocedure(s) IS NOT NULL),
 'api_roles_present',(SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')),
 'private_schema_exists',to_regnamespace('private') IS NOT NULL,
 'vector_available',EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='vector'),
 'vector_installed',EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector'),
 'v2_functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('private','public') AND p.proname LIKE 'v2\_%'),
 'v2_relations',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('private','public') AND c.relname LIKE 'v2\_%'),
 'public_tables',(SELECT count(*) FROM pg_tables WHERE schemaname='public'),
 'radar_tables',(SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'ar\_%'),
 'storage_objects',(SELECT count(*) FROM storage.objects),
 'migration_count',(SELECT count(*) FROM supabase_migrations.schema_migrations)
) AS preflight;
