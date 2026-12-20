-- Executed in a transaction after the frozen legacy browse reference is installed.
-- The reference is the previous migration's function, not a reimplementation.
REVOKE ALL ON FUNCTION private.rw_browse_reference(text,integer) FROM PUBLIC,anon,authenticated;
DO $$
DECLARE q text; lim integer;
BEGIN
 FOREACH q IN ARRAY ARRAY['','RPG','story','not present','Load'] LOOP
  FOREACH lim IN ARRAY ARRAY[1,24,50] LOOP
   ASSERT public.v2_browse(q,lim) IS NOT DISTINCT FROM private.rw_browse_reference(q,lim),'Browse differs: '||q;
  END LOOP;
 END LOOP;
END $$;
DELETE FROM private.v2_topic_snapshots WHERE topic_id IN (SELECT id FROM private.v2_topics WHERE question->>'intent'='story');
DO $$ BEGIN
 ASSERT public.v2_browse('',24)=private.rw_browse_reference('',24),'Mixed snapshot presence mismatch';
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_browse('',24)->'topics') t WHERE t->>'state'='updating');
END $$;
SAVEPOINT all_missing_snapshots;
DELETE FROM private.v2_topic_snapshots;
DO $$ BEGIN
 ASSERT public.v2_browse('',24)=private.rw_browse_reference('',24),'Absent snapshots mismatch';
END $$;
ROLLBACK TO SAVEPOINT all_missing_snapshots;
UPDATE private.v2_posts SET lifecycle='hidden' WHERE author_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$ BEGIN
 ASSERT public.v2_browse('',24)=private.rw_browse_reference('',24),'Hidden author posts mismatch';
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v2_browse('',24)->'posts') p WHERE p->>'handle'='author-a');
END $$;
UPDATE public.items SET status='hidden' WHERE id='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
 ASSERT public.v2_browse('',24)=private.rw_browse_reference('',24),'Hidden item mismatch';
END $$;
UPDATE private.v2_feature_gate SET enabled=false;
DO $$ BEGIN
 ASSERT public.v2_browse('',24) IS NULL;
 ASSERT private.rw_browse_reference('',24) IS NULL;
END $$;
ROLLBACK;
SELECT 'V2 BROWSE EQUIVALENCE PASS' AS result;
