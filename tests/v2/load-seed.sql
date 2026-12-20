-- Synthetic fixture only; caller must verify disposable container identity.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.v2_posts)=4,'Unexpected baseline';
 ASSERT (SELECT count(*) FROM auth.users)=4,'Unexpected accounts';
END $$;
CREATE TEMP TABLE rw_load_ids AS SELECT i,gen_random_uuid() AS author_id,gen_random_uuid() AS post_id,gen_random_uuid() AS version_id,(i-1)/100 AS grp FROM generate_series(1,10000) i;
CREATE TEMP TABLE rw_load_items AS SELECT i,gen_random_uuid() AS id FROM generate_series(1,10) i;
CREATE TEMP TABLE rw_load_topics AS
 SELECT i,gen_random_uuid() AS id,jsonb_build_object('subject','Load fixture '||i,'intent','preference','direction','higher','method','subjective','candidates','open','limits','{"scope":{"kind":"any"},"platform":{"kind":"any"},"market":{"kind":"any"},"budget":{"kind":"any"},"period":{"kind":"any"},"edition":{"kind":"any"}}'::jsonb) AS question FROM generate_series(0,99) i;
INSERT INTO auth.users(id,email,raw_user_meta_data)
SELECT author_id,'load-'||i||'@fixture.invalid',jsonb_build_object('display_name','Load '||i) FROM rw_load_ids;
INSERT INTO private.v2_author_profiles(user_id,handle) SELECT author_id,'load-'||i FROM rw_load_ids;
INSERT INTO public.items(id,title,slug,item_type,status,moderation_status) SELECT id,'Load item '||i,'load-item-'||i,'game','active','clean' FROM rw_load_items;
INSERT INTO private.v2_topics(id,question,contract_hash) SELECT id,question,private.v2_topic_input_hash(question) FROM rw_load_topics;
INSERT INTO private.v2_posts(id,author_id,slug,visibility,latest_version_id,published_version_id)
SELECT post_id,author_id,'load-ranking','public',version_id,version_id FROM rw_load_ids;
INSERT INTO private.v2_post_versions(id,post_id,version_no,draft_revision,title,criteria_text,body,locale,requested_visibility,content_hash)
SELECT version_id,post_id,1,1,'Load ranking '||i,'Synthetic preference fixture','', 'ko-KR','public',repeat('a',64) FROM rw_load_ids;
INSERT INTO private.v2_post_entries(version_id,position,canonical_item_id,authored_label)
SELECT p.version_id,((j.i+p.i)%10)+1,j.id,'Load item '||j.i FROM rw_load_ids p CROSS JOIN rw_load_items j;
INSERT INTO private.v2_publication_reviews(version_id,decision) SELECT version_id,'approved' FROM rw_load_ids;
INSERT INTO private.v2_verified_questions(version_id,topic_id) SELECT p.version_id,t.id FROM rw_load_ids p JOIN rw_load_topics t ON t.i=p.grp;
INSERT INTO private.v2_topic_choices(topic_id,author_id,post_id) SELECT t.id,p.author_id,p.post_id FROM rw_load_ids p JOIN rw_load_topics t ON t.i=p.grp;
COMMIT;
ANALYZE;
SELECT count(*) AS posts FROM private.v2_posts;
SELECT count(*) AS entries FROM private.v2_post_entries;
SELECT count(*) AS topics FROM private.v2_topics;
