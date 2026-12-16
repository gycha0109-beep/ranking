-- Read-only editorial connections. Shared spelling or a reused illustration is
-- not proof of identity; never touch citizen posts, global items or aggregation.
BEGIN;
CREATE INDEX v2_starter_option_reference_lookup
 ON v2_starter.options(subject_id, (work_reference->>'url'), (work_reference->>'publisher'))
 WHERE work_reference IS NOT NULL;

CREATE FUNCTION public.v2_starter_reference_related(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $related$
 WITH anchor AS (
  SELECT d.id FROM v2_starter.documents d
  JOIN v2_starter.read_gate g ON g.singleton AND g.enabled
  WHERE length(p_id)=5 AND upper(p_id) ~ '^RW[0-9]{3}$' AND d.id=upper(p_id)
 ), ranked AS (
  SELECT candidate.document_id AS id, count(*)::int AS matching_references
  FROM anchor a
  JOIN v2_starter.options seeded ON seeded.document_id=a.id AND seeded.work_reference IS NOT NULL
  JOIN v2_starter.options candidate
    ON candidate.document_id<>a.id
   AND candidate.subject_id=seeded.subject_id
   AND candidate.work_reference IS NOT NULL
   AND candidate.work_reference->>'url'=seeded.work_reference->>'url'
   AND candidate.work_reference->>'publisher'=seeded.work_reference->>'publisher'
  GROUP BY candidate.document_id
  ORDER BY matching_references DESC, candidate.document_id
  LIMIT 6
 )
 SELECT jsonb_build_object('items',coalesce((
   SELECT jsonb_agg(to_jsonb(ranked) ORDER BY matching_references DESC,id) FROM ranked
 ),'[]'::jsonb))
 FROM anchor
$related$;

REVOKE ALL ON FUNCTION public.v2_starter_reference_related(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.v2_starter_reference_related(text) TO anon, authenticated;
COMMIT;
