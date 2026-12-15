-- Editorial catalog only: never writes user posts, votes, profiles or community aggregates.
BEGIN;
CREATE SCHEMA v2_starter;
REVOKE ALL ON SCHEMA v2_starter FROM PUBLIC;
GRANT USAGE ON SCHEMA v2_starter TO anon, authenticated;

CREATE TABLE v2_starter.read_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO v2_starter.read_gate DEFAULT VALUES;

CREATE TABLE v2_starter.documents (
  id text PRIMARY KEY CHECK (id ~ '^RW[0-9]{3}$'),
  kind text NOT NULL CHECK (kind IN ('편집','객관','참여')),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  criteria text NOT NULL CHECK (char_length(criteria) BETWEEN 1 AND 2000),
  scope text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 12000),
  sources jsonb NOT NULL CHECK (jsonb_typeof(sources)='array'),
  ai_assisted boolean NOT NULL,
  UNIQUE(id, category)
);
CREATE INDEX starter_category_kind_id ON v2_starter.documents(category,kind,id);

CREATE TABLE v2_starter.subjects (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category text NOT NULL,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 200),
  UNIQUE(category, label),
  UNIQUE(id, category)
);

CREATE TABLE v2_starter.options (
  document_id text NOT NULL,
  category text NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 30),
  subject_id bigint NOT NULL,
  note text NOT NULL,
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 12000),
  meta jsonb NOT NULL CHECK (jsonb_typeof(meta)='array'),
  work_reference jsonb CHECK (work_reference IS NULL OR (
    jsonb_typeof(work_reference)='object' AND
    work_reference ? 'url' AND work_reference ? 'publisher' AND
    work_reference->>'url' LIKE 'https://%' AND char_length(work_reference->>'publisher') BETWEEN 1 AND 150)),
  PRIMARY KEY(document_id, position),
  UNIQUE(document_id, subject_id),
  FOREIGN KEY(document_id,category) REFERENCES v2_starter.documents(id,category) ON DELETE CASCADE,
  FOREIGN KEY(subject_id,category) REFERENCES v2_starter.subjects(id,category) ON DELETE RESTRICT
);
CREATE INDEX starter_option_subject ON v2_starter.options(subject_id,document_id);

CREATE TABLE v2_starter.option_media (
  document_id text NOT NULL,
  position smallint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo','illustration')),
  path text NOT NULL CHECK (path ~ '^/v2-content/[A-Za-z0-9._-]+$'),
  artist text NOT NULL CHECK (char_length(artist) BETWEEN 1 AND 500),
  caption text NOT NULL CHECK (char_length(caption) BETWEEN 1 AND 2000),
  source text,
  license text,
  license_url text,
  presentation text CHECK (presentation IS NULL OR presentation='contain'),
  PRIMARY KEY(document_id,position),
  FOREIGN KEY(document_id,position) REFERENCES v2_starter.options(document_id,position) ON DELETE CASCADE,
  CHECK (
    (kind='photo' AND source IS NOT NULL AND source LIKE 'https://%' AND license IS NOT NULL
      AND char_length(license) > 0 AND license !~* '(-NC|-ND)' AND license_url IS NOT NULL AND license_url LIKE 'https://%')
    OR (kind='illustration' AND source IS NULL AND license IS NULL AND license_url IS NULL)
  )
);

-- The catalog is completely independent of citizen records, and stays dark until an
-- operator deliberately enables the populated catalog. No application role can enable it.
REVOKE ALL ON ALL TABLES IN SCHEMA v2_starter FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA v2_starter FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA v2_starter TO anon, authenticated;
ALTER TABLE v2_starter.read_gate ENABLE ROW LEVEL SECURITY;
CREATE POLICY starter_gate_read ON v2_starter.read_gate FOR SELECT TO anon, authenticated USING (true);
DO $policy$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['documents','subjects','options','option_media'] LOOP
    EXECUTE format('ALTER TABLE v2_starter.%I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('CREATE POLICY starter_published_read ON v2_starter.%I FOR SELECT TO anon, authenticated
      USING ((SELECT enabled FROM v2_starter.read_gate WHERE singleton))',tbl);
  END LOOP;
END $policy$;

CREATE FUNCTION public.v2_starter_get(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $read$
 SELECT jsonb_build_object(
   'id',d.id,'type',d.kind,'category',d.category,'title',d.title,
   'criteria',d.criteria,'scope',d.scope,'body',d.body,'sources',d.sources,
   'ai_assisted',d.ai_assisted,
   'items',coalesce((
     SELECT jsonb_agg(jsonb_build_object(
       'label',s.label,'note',o.note,'meta',o.meta,'description',o.description,
       'reference',o.work_reference,
       'media',CASE WHEN m.kind IS NULL THEN NULL ELSE jsonb_build_object(
         'src',m.path,'source',coalesce(m.source,''),'artist',m.artist,'caption',m.caption,
         'license',coalesce(m.license,''),'licenseUrl',coalesce(m.license_url,''),
         'illustration',m.kind='illustration','presentation',m.presentation)
       END
     ) ORDER BY o.position)
     FROM v2_starter.options o
     JOIN v2_starter.subjects s ON s.id=o.subject_id AND s.category=o.category
     LEFT JOIN v2_starter.option_media m ON m.document_id=o.document_id AND m.position=o.position
     WHERE o.document_id=d.id
   ),'[]'::jsonb)
 )
 FROM v2_starter.documents d
 JOIN v2_starter.read_gate gate ON gate.singleton AND gate.enabled
 WHERE length(p_id)=5 AND upper(p_id) ~ '^RW[0-9]{3}$' AND d.id=upper(p_id)
$read$;

CREATE FUNCTION public.v2_starter_search(
  p_query text DEFAULT '', p_category text DEFAULT '', p_kind text DEFAULT '',
  p_offset integer DEFAULT 0, p_limit integer DEFAULT 24
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $search$
 WITH params AS (
   SELECT lower(left(btrim(coalesce(p_query,'')),200)) AS q,
          left(btrim(coalesce(p_category,'')),80) AS category,
          left(btrim(coalesce(p_kind,'')),12) AS kind,
          greatest(0,least(coalesce(p_offset,0),10000)) AS start_row,
          greatest(1,least(coalesce(p_limit,24),30)) AS page_size
 ), matching AS MATERIALIZED (
   SELECT d.id,d.category,d.kind AS type,d.title,d.criteria,d.scope,d.body
   FROM v2_starter.documents d CROSS JOIN params p
   JOIN v2_starter.read_gate gate ON gate.singleton AND gate.enabled
   WHERE (p.category='' OR d.category=p.category) AND (p.kind='' OR d.kind=p.kind)
   AND (p.q='' OR strpos(lower(d.title||' '||d.category||' '||d.criteria||' '||d.body),p.q)>0
     OR EXISTS (
       SELECT 1 FROM v2_starter.options o
       JOIN v2_starter.subjects s ON s.id=o.subject_id AND s.category=o.category
       LEFT JOIN v2_starter.option_media m ON m.document_id=o.document_id AND m.position=o.position
       WHERE o.document_id=d.id AND strpos(lower(s.label||' '||o.description||' '||coalesce(m.caption,'')),p.q)>0
     ))
 ), selected AS (
   SELECT * FROM matching ORDER BY id
   OFFSET (SELECT start_row FROM params) LIMIT (SELECT page_size FROM params)
 )
 , cards AS (
   SELECT x.*,
          (SELECT count(*) FROM v2_starter.options o WHERE o.document_id=x.id) AS option_count,
          coalesce((
            SELECT jsonb_agg(jsonb_build_object('label',i.label,'note',i.note) ORDER BY i.position)
            FROM (
              SELECT o.position,s.label,o.note FROM v2_starter.options o JOIN v2_starter.subjects s ON s.id=o.subject_id
              WHERE o.document_id=x.id ORDER BY o.position LIMIT 3
            ) i
          ),'[]'::jsonb) AS items,
          (SELECT jsonb_build_object(
             'src',m.path,'source',coalesce(m.source,''),'artist',m.artist,'caption',m.caption,
             'license',coalesce(m.license,''),'licenseUrl',coalesce(m.license_url,''),
             'illustration',m.kind='illustration','presentation',m.presentation)
           FROM v2_starter.option_media m WHERE m.document_id=x.id
           ORDER BY (m.kind='illustration'),m.position LIMIT 1) AS cover
   FROM selected x
 )
 SELECT jsonb_build_object(
   'total',(SELECT count(*) FROM matching),
   'items',coalesce((SELECT jsonb_agg(to_jsonb(cards) ORDER BY id) FROM cards),'[]'::jsonb)
 )
$search$;

REVOKE ALL ON FUNCTION public.v2_starter_get(text),public.v2_starter_search(text,text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.v2_starter_get(text),public.v2_starter_search(text,text,text,integer,integer) TO anon, authenticated;
COMMIT;
