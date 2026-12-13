-- Explicit design-preview fixture only. Generated reference crops, not official product artwork.
-- The caller must have verified the disposable Supabase container identity.
BEGIN;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM auth.users)=4,'Not the fresh preview fixture';
 ASSERT (SELECT count(*) FROM private.v2_posts)=4,'Not the fresh preview fixture';
 ASSERT (SELECT count(*) FROM auth.users WHERE email LIKE '%@fixture.invalid')=4,'Not the synthetic accounts';
 ASSERT EXISTS(SELECT 1 FROM private.v2_feature_gate WHERE enabled),'Preview gate disabled';
END $$;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','e@fixture.invalid','{"display_name":"Game archive"}'),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','f@fixture.invalid','{"display_name":"Taste editor"}');
INSERT INTO public.items(id,title,slug,item_type,status,moderation_status,image_url) VALUES
 ('f0000000-0000-4000-8000-000000000001','젤다의 전설: 브레스 오브 더 와일드','visual-demo-01','game','active','clean','/v2-demo/openworld.webp'),
 ('f0000000-0000-4000-8000-000000000002','레드 데드 리뎀션 2','visual-demo-02','game','active','clean','/v2-demo/western.webp'),
 ('f0000000-0000-4000-8000-000000000003','엘든 링','visual-demo-03','game','active','clean','/v2-demo/fantasy.webp'),
 ('f0000000-0000-4000-8000-000000000004','조커 (다크 나이트)','visual-demo-04','character','active','clean','/v2-demo/film.webp'),
 ('f0000000-0000-4000-8000-000000000005','다스 베이더','visual-demo-05','character','active','clean',NULL),
 ('f0000000-0000-4000-8000-000000000006','한니발 렉터','visual-demo-06','character','active','clean',NULL),
 ('f0000000-0000-4000-8000-000000000007','후라이드 치킨','visual-demo-07','food','active','clean','/v2-demo/food.webp'),
 ('f0000000-0000-4000-8000-000000000008','양념 치킨','visual-demo-08','food','active','clean',NULL),
 ('f0000000-0000-4000-8000-000000000009','간장 치킨','visual-demo-09','food','active','clean',NULL);
UPDATE public.items SET image_moderation_status='clean' WHERE slug LIKE 'visual-demo-%';
SELECT set_config('rw.visual.demo','[{"subject":"역대 최고의 오픈월드 게임은?","intent":"종합 선호도","slug":"open-world","authors":5,"title":"인생 오픈월드 게임 TOP 3","ids":["01","02","03"],"items":[{"item_id":"f0000000-0000-4000-8000-000000000001","label":"젤다의 전설: 브레스 오브 더 와일드"},{"item_id":"f0000000-0000-4000-8000-000000000002","label":"레드 데드 리뎀션 2"},{"item_id":"f0000000-0000-4000-8000-000000000003","label":"엘든 링"}]},{"subject":"가장 몰입감 있는 게임은?","intent":"세계관과 몰입감","slug":"immersion","authors":4,"title":"몰입감으로 뽑은 명작 게임","ids":["02","03","01"],"items":[{"item_id":"f0000000-0000-4000-8000-000000000002","label":"레드 데드 리뎀션 2"},{"item_id":"f0000000-0000-4000-8000-000000000003","label":"엘든 링"},{"item_id":"f0000000-0000-4000-8000-000000000001","label":"젤다의 전설: 브레스 오브 더 와일드"}]},{"subject":"역대 최고의 빌런은?","intent":"캐릭터 매력","slug":"villains","authors":3,"title":"잊을 수 없는 영화 속 빌런","ids":["04","05","06"],"items":[{"item_id":"f0000000-0000-4000-8000-000000000004","label":"조커 (다크 나이트)"},{"item_id":"f0000000-0000-4000-8000-000000000005","label":"다스 베이더"},{"item_id":"f0000000-0000-4000-8000-000000000006","label":"한니발 렉터"}]},{"subject":"가장 맛있는 치킨은?","intent":"개인 입맛","slug":"chicken","authors":3,"title":"치킨 취향 순위","ids":["07","08","09"],"items":[{"item_id":"f0000000-0000-4000-8000-000000000007","label":"후라이드 치킨"},{"item_id":"f0000000-0000-4000-8000-000000000008","label":"양념 치킨"},{"item_id":"f0000000-0000-4000-8000-000000000009","label":"간장 치킨"}]},{"subject":"다시 하고 싶은 명작 게임은?","intent":"재플레이 가치","slug":"replay","authors":3,"title":"다시 해도 재미있는 게임","ids":["03","01","02"],"items":[{"item_id":"f0000000-0000-4000-8000-000000000003","label":"엘든 링"},{"item_id":"f0000000-0000-4000-8000-000000000001","label":"젤다의 전설: 브레스 오브 더 와일드"},{"item_id":"f0000000-0000-4000-8000-000000000002","label":"레드 데드 리뎀션 2"}]}]',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid[]:=ARRAY['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','dddddddd-dddd-4ddd-8ddd-dddddddddddd','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','ffffffff-ffff-4fff-8fff-ffffffffffff']::uuid[];
 handles text[]:=ARRAY['author-a','author-b','author-d','game-archive','taste-editor'];
 spec jsonb; e jsonb; p uuid; v uuid; t uuid; q jsonb; i integer;
BEGIN
 FOR spec IN SELECT value FROM jsonb_array_elements(current_setting('rw.visual.demo')::jsonb) LOOP
  q:=jsonb_build_object('subject',spec->>'subject','intent',spec->>'intent','direction','higher','method','subjective','candidates','open',
   'limits','{"scope":{"kind":"any"},"platform":{"kind":"any"},"market":{"kind":"any"},"budget":{"kind":"any"},"period":{"kind":"any"},"edition":{"kind":"any"}}'::jsonb);
  FOR i IN 1..(spec->>'authors')::integer LOOP
   PERFORM set_config('request.jwt.claim.sub',a[i]::text,true);
   PERFORM public.v2_set_author_handle(handles[i]);
   p:=public.v2_create_post('demo-'||(spec->>'slug'),'design-preview-'||(spec->>'slug'));
   e:=spec->'items';
   IF i=2 OR i=4 THEN e:=jsonb_build_array(e->1,e->0,e->2); END IF;
   IF i=5 THEN e:=jsonb_build_array(e->2,e->0,e->1); END IF;
   PERFORM public.v2_save_draft(p,0,spec->>'title',spec->>'intent','디자인 검수용 가상 작성자의 예시 랭킹입니다.','ko-KR','public',e);
   v:=(public.v2_publish_post(p,1)->>'version_id')::uuid;
   PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
   ASSERT public.v2_review_publication(v,true)='approved';
   t:=public.v2_confirm_question(v,q);
   PERFORM set_config('request.jwt.claim.sub',a[i]::text,true);
   PERFORM public.v2_select_topic_post(t,p);
  END LOOP;
 END LOOP;
END $$;
RESET ROLE;
COMMIT;
SELECT 'DESIGN PREVIEW CONTENT SEEDED' AS result;
