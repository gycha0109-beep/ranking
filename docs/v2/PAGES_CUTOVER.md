# RankingWiki Pages migration

Public origin: https://rankingwiki.pages.dev. Data, members, and original content remain in the same Supabase project. Existing Workers deployment remains the rollback until the exact Pages build passes public, authentication, private-boundary, scheduling and performance tests. No duplicate scheduler and no additional database. Do not delete the legacy Worker until verification succeeds and external links are updated.

Pages is a direct-upload project. Build via `node scripts/build-cloudflare-main.mjs`; the local capture renderer delegates only anonymous public read RPCs to the real database, with no production secrets or writes. Install `blake3==1.0.12` and `requests==2.32.5`, then `python scripts/pages-direct-deploy.py main` with account-scoped Pages deployment credentials supplied in the environment. Never commit a token or service role key. Deploys preserve the exact bundle and 600 captured HTML/share assets. The `.snapshot` extension prevents Pages from rewriting internal snapshot HTML paths; the application denies direct access to the internal snapshot directory. Pages Functions must keep the same Supabase and scheduler secrets, and coupon/AdSense ad-serving controls must remain off before external approval.

The scheduler target change is `ops/v2/switch-topic-tick-pages.sql` and must happen once only after the new signed endpoint is verified. Restore the previous command if new delivery is not successful. Update the Supabase auth Site URL/redirect URLs, search console properties, profile/resume, and campaign links to the new public origin. AdSense address ownership is confirmed; site review requires the real production site, not the temporary read-only validation deployment.

## Automatic deployment

The main-push Pages workflow is disabled until `RW_PAGES_AUTO_DEPLOY=1` is configured and a dedicated Pages-only token is securely stored as `CLOUDFLARE_PAGES_API_TOKEN`, with the account identifier in `CLOUDFLARE_ACCOUNT_ID`. No production data or Supabase server-role key is required in CI. Once enabled, only main can publish and every release runs the live public verification.
