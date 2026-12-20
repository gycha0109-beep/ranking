BEGIN;
-- Explicit moderator decisions only; do not create or merge canonical items automatically.
CREATE TABLE private.v2_item_proposal_reviews (
  proposal_id uuid PRIMARY KEY REFERENCES private.v2_item_proposals(id) ON DELETE CASCADE,
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision text NOT NULL CHECK(decision IN ('resolved','rejected')),
  item_id uuid REFERENCES public.items(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 1000),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((decision='resolved')=(item_id IS NOT NULL))
);
CREATE INDEX v2_proposal_review_actor_idx ON private.v2_item_proposal_reviews(reviewer_id);
CREATE INDEX v2_proposal_review_item_idx ON private.v2_item_proposal_reviews(item_id);
ALTER TABLE private.v2_item_proposal_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v2_item_proposal_reviews FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.v2_proposal_reviewable(p uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT EXISTS(
  SELECT 1 FROM private.v2_post_entries e JOIN private.v2_post_versions v ON v.id=e.version_id
  JOIN private.v2_posts s ON s.id=v.post_id
  JOIN private.v2_publication_reviews r ON r.version_id=v.id
  WHERE e.proposal_id=p AND s.lifecycle='active' AND v.requested_visibility IN ('public','unlisted')
   AND ((s.latest_version_id=v.id AND r.decision='pending') OR
        (s.published_version_id=v.id AND s.visibility IN ('public','unlisted') AND r.decision='approved'))
 )
$$;
CREATE FUNCTION public.v2_item_proposal_queue() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); result jsonb;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO result FROM (
  SELECT q.id,q.label,q.item_type,q.discriminator,q.created_at,
    (SELECT v.title FROM private.v2_post_entries e JOIN private.v2_post_versions v ON v.id=e.version_id
      JOIN private.v2_posts p ON p.id=v.post_id JOIN private.v2_publication_reviews r ON r.version_id=v.id
      WHERE e.proposal_id=q.id AND p.lifecycle='active' AND v.requested_visibility IN ('public','unlisted')
       AND ((p.latest_version_id=v.id AND r.decision='pending') OR
       (p.published_version_id=v.id AND p.visibility IN ('public','unlisted') AND r.decision='approved'))
      ORDER BY v.created_at DESC,v.id LIMIT 1) AS post_title
  FROM private.v2_item_proposals q
  WHERE q.state='pending' AND q.proposer_id<>u AND private.v2_proposal_reviewable(q.id)
  ORDER BY q.created_at,q.id LIMIT 50
 ) x;
 RETURN result;
END $$;
CREATE FUNCTION public.v2_review_item_proposal(p_proposal uuid,p_decision text,p_item uuid,p_reason text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,auth,pg_temp AS $$
DECLARE u uuid:=private.v2_actor(); q private.v2_item_proposals%ROWTYPE; prior private.v2_item_proposal_reviews%ROWTYPE;
BEGIN
 PERFORM private.assert_admin_capability('moderation_review');
 IF p_decision IS NULL OR p_decision NOT IN ('resolved','rejected')
  OR ((p_decision='resolved')<>(p_item IS NOT NULL))
  OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'invalid proposal decision' USING ERRCODE='22023';
 END IF;
 SELECT * INTO q FROM private.v2_item_proposals WHERE id=p_proposal FOR UPDATE;
 IF NOT FOUND OR q.proposer_id=u THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 IF q.state<>'pending' THEN
  SELECT * INTO prior FROM private.v2_item_proposal_reviews WHERE proposal_id=q.id;
  IF FOUND AND prior.reviewer_id=u AND prior.decision=p_decision AND prior.item_id IS NOT DISTINCT FROM p_item
    AND prior.reason=btrim(p_reason) THEN RETURN q.state; END IF;
  RAISE EXCEPTION 'proposal already reviewed' USING ERRCODE='40001';
 END IF;
 IF NOT private.v2_proposal_reviewable(q.id) THEN RAISE EXCEPTION 'review unavailable' USING ERRCODE='42501'; END IF;
 IF p_item IS NOT NULL THEN
  -- Lock canonical identity against concurrent item moderation. Explicitly typed proposals must match.
  PERFORM 1 FROM public.items i WHERE i.id=p_item AND i.status='active' AND i.moderation_status IN ('clean','suggestive')
    AND (q.item_type='user-proposed' OR i.item_type=q.item_type) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'incompatible or unavailable item' USING ERRCODE='22023'; END IF;
 END IF;
 UPDATE private.v2_item_proposals SET state=p_decision,resolved_item_id=p_item WHERE id=q.id;
 INSERT INTO private.v2_item_proposal_reviews(proposal_id,reviewer_id,decision,item_id,reason)
 VALUES(q.id,u,p_decision,p_item,btrim(p_reason));
 -- Live visibility and canonical member hash invalidate affected snapshots immediately.
 RETURN p_decision;
END $$;
REVOKE ALL ON FUNCTION private.v2_proposal_reviewable(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.v2_item_proposal_queue(),public.v2_review_item_proposal(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v2_item_proposal_queue(),public.v2_review_item_proposal(uuid,text,uuid,text) TO authenticated,service_role;
COMMIT;
