# RankingWiki live editor correction (2026-12-29)

## Reproduced on live service, no production code or database changed
- All eight member documents returned HTTP 200 with `X-RW-Shell: hit`, but a clean Chromium browser reported React #412 and displayed “This page couldn’t load”. The same create/mine routes with a harmless query bypassed the snapshot and rendered normally (guest login prompt, no crash). The release profile now disables only member snapshots; anonymous public homepage/editorial snapshots remain enabled. Do not re-enable until an exact Pages bundle is verified.
- Existing editorial candidates are stored in `v2_starter`, not inherently in the eligible citizen `public.items` registry. The live search for 한국 음식 returned `{"data":[]}`. Candidate clicks now search and, if none exist, directly add an author-owned pending identity proposal with the article's identifier in its discriminator. A matching canonical citizen result remains an explicit choice; no label-only identity merges, synthetic canonical IDs, eligibility bypass or automatic aggregate inclusion.
- Search displays progress, empty and failure states. Enter in the item search performs search, not publication.
- Logging in from a specific starter/topic/edit page resumes that page. The edit screen reads the latest publication decision from the existing author-owned draft API, including after reload; pending status links to the existing My Rankings list.

## Local QA
Use a fixture-only loopback build; the browser test aborts requests to every other origin and mocks API results. It tests actual rendering, login return destination, candidate selection, search feedback, reorder, first publication, persistent status and edit paths. This is not a substitute for authenticated DB integration testing. No migration, production data or permissions modified.
