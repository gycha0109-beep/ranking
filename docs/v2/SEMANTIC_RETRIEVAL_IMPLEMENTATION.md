# V2 semantic retrieval — implementation and evaluation

## Scope and measured results
- Actual local inference of two pinned 384-dimension models, no paid API, no real user data. CPU torch 2.10.0+cpu / transformers 4.57.6. Model cards: https://huggingface.co/intfloat/multilingual-e5-small and https://huggingface.co/dragonkue/multilingual-e5-small-ko-v2 (Apache-2.0 for Korean model). Search implementation reference: https://supabase.com/docs/guides/ai/hybrid-search and https://supabase.com/docs/guides/database/extensions/pgvector.
- 24 synthetic topic groups, 48 paraphrase queries, 72 indexed documents including 48 intentionally conflicting same-group examples. This is assistant-authored development smoke data, not independent holdout, real user evidence, or proof of auto-merge precision.
| Method | Target first | Target within 5 | Target within 20 | Same-group hard negative above target |
|---|---:|---:|---:|---:|
| Lexical bigram | 25/48 (52.1%) | 39/48 (81.3%) | 43/48 (89.6%) | 18/48 (37.5%) |
| multilingual-e5-small dense | 34/48 (70.8%) | 48/48 (100%) | 48/48 (100%) | 10/48 (20.8%) |
| multilingual-e5-small-ko-v2 dense | 40/48 (83.3%) | 48/48 (100%) | 48/48 (100%) | 6/48 (12.5%) |
| Korean model + lexical RRF | 33/48 (68.8%) | 42/48 (87.5%) | 48/48 (100%) | 9/48 (18.8%) |
- Korean v2 is the provisional default for retrieval experiments; no production model enabled. The simple hybrid weighting degraded this corpus relative to dense retrieval, so do not default to equal-weight hybrid ranking or convert similarity into aggregate authorization. Evaluate larger independent Korean holdout, realistic topic distributions, costs and latency before final policy. Six same-group hard negatives beat the intended match even with the better model.

## Implemented
- pgvector-backed private tables with two model revisions, 384-dimensional query/passage vectors, source hash, approved-public-only work reconciliation, bounded leases/retries, stale-result rejection and explicit service-role-only RPCs. Query-to-passage cosine search with live visibility checks. Both models and V2 feature gate default OFF.
- Local Python worker uses the pinned safetensors models with trust_remote_code=false and local_files_only=true, processes only approved title/criteria text, never sends text to an external inference API, stores results through RPC, and logs counts rather than text. HTTP transport is explicit opt-in with RW_V2_* environment settings and no redirects. No production scheduler or runtime deployment. The semantic suggestions table is reserved for later structured extraction and currently unused.
- Existing topic discovery can accept ranked vector candidate IDs as an additional retrieval channel; verified-contract compatibility remains a separate decision. The pure core never treats a vector match as evidence of equivalent evaluation conditions.
- Full local schema replay, SQL storage/permission/vector/retry/hidden-content tests and real inference worker integration verified. Real model populated two synthetic approved public posts, nearest-neighbor query returned both directions, second worker run generated zero duplicate jobs. Unlisted/pending posts excluded. The test exercised service_role through local psql, not hosted PostgREST or actual Auth HTTP.
- Core tests 20/20 pass, TypeScript and new-code lint pass. Reproducible commands: python scripts/benchmark-v2-retrieval.py --out tests/v2/retrieval-smoke-result.json; powershell -NoProfile -File scripts/verify-v2-full-schema.ps1 -WithEmbeddings (model cache required); node --test tests/v2/core.test.mjs. Actual results retained in tests/v2/retrieval-smoke-result.json. Model weights, credentials and fixture DB are not committed.

## Next work / limits
- Structured evaluation-question extraction and reliable equivalence decision remain separate from retrieval. Need independent holdout and candidate classification / user confirmation with audit evidence. Do not set verified=true from the embedding or raw AI output.
- Persist verified questions, topics, membership, representative contributions and aggregation snapshots; implement safe worker orchestration from current public versions with race/withdrawal tests. Existing vector worker alone does not automatically create a topic or update public ranks.
- Test actual Supabase Auth/PostgREST/HTTP integration, hosting cost and scheduler, production backup/restore, and security/performance advisors prior to deployment. Existing hosted DB and main branch remain unchanged.
