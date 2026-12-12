-- Local synthetic compatibility prestate. Never run against hosted database.
INSERT INTO public.categories(id,name,slug) VALUES('c0000000-0000-4000-8000-000000000001','Replay fixture','fixture-replay');
INSERT INTO public.items(id,title,slug,item_type) VALUES
 ('c0000000-0000-4000-8000-000000000002','Synthetic replay item','hankki-grill-sous-vide','fixture'),
 ('c0000000-0000-4000-8000-000000000005','Synthetic item 2','fixture-replay-2','fixture'),
 ('c0000000-0000-4000-8000-000000000006','테스트','fixture-replay-3','fixture'),
 ('c0000000-0000-4000-8000-000000000007','중입니다','fixture-replay-4','fixture'),
 ('c0000000-0000-4000-8000-000000000008','어떻게','fixture-replay-5','fixture'),
 ('c0000000-0000-4000-8000-000000000009','나올까요?','fixture-replay-6','fixture');
INSERT INTO public.rankings(id,category_id,title,slug,summary,ranking_type,status) VALUES
 ('c0000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-000000000001','2026 닭가슴살 TOP 10','best-chicken-breast','Synthetic local-only prestate','editor_pick','draft'),
 ('c0000000-0000-4000-8000-000000000010','c0000000-0000-4000-8000-000000000001','간편 작성 테스트','간편-작성-테스트','Synthetic local-only prestate','editor_pick','draft');
INSERT INTO public.ranking_entries(id,ranking_id,item_id,position,reason,sponsor_flag) VALUES
 ('c0000000-0000-4000-8000-000000000004','c0000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-000000000002',1,'Synthetic prestate',true),
 ('c0000000-0000-4000-8000-000000000011','c0000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-000000000005',2,'Synthetic prestate',false),
 ('c0000000-0000-4000-8000-000000000012','c0000000-0000-4000-8000-000000000010','c0000000-0000-4000-8000-000000000006',1,'Synthetic prestate',false),
 ('c0000000-0000-4000-8000-000000000013','c0000000-0000-4000-8000-000000000010','c0000000-0000-4000-8000-000000000007',2,'Synthetic prestate',false),
 ('c0000000-0000-4000-8000-000000000014','c0000000-0000-4000-8000-000000000010','c0000000-0000-4000-8000-000000000008',3,'Synthetic prestate',false),
 ('c0000000-0000-4000-8000-000000000015','c0000000-0000-4000-8000-000000000010','c0000000-0000-4000-8000-000000000009',4,'Synthetic prestate',false);
INSERT INTO public.ranking_criteria(ranking_id,name,weight,sort_order) VALUES
 ('c0000000-0000-4000-8000-000000000003','Fixture criterion A',50,1),
 ('c0000000-0000-4000-8000-000000000003','Fixture criterion B',50,2);
INSERT INTO public.ranking_sources(ranking_id,label,is_public) VALUES('c0000000-0000-4000-8000-000000000003','Fixture source',true);
UPDATE public.rankings SET status='published',published_at=now() WHERE id='c0000000-0000-4000-8000-000000000003';
