-- Run ONLY against an isolated rebuilt RankingWiki development DB.
-- Use actual auth schema, profile trigger, role and sanction functions, not stubs.
-- All changes roll back via storage_contract.sql.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a@fixture.invalid','{"display_name":"Author A"}'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b@fixture.invalid','{"display_name":"Author B"}'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','moderator@fixture.invalid','{"display_name":"Moderator"}');
INSERT INTO public.user_roles(user_id,role) VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','moderator');
INSERT INTO public.items(id,title,slug,item_type,status,moderation_status) VALUES
 ('11111111-1111-4111-8111-111111111111','Game A','fixture-game-a','game','active','clean'),
 ('22222222-2222-4222-8222-222222222222','Game B','fixture-game-b','game','active','clean'),
 ('33333333-3333-4333-8333-333333333333','Hidden','fixture-game-hidden','game','hidden','clean');
