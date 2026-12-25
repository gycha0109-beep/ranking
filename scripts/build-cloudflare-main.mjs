import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
// Only public, non-secret configuration belongs in this checked-in Cloudflare
// release profile. Supabase, analytics and scheduler secrets remain Worker secrets.
const release={
 NEXT_PUBLIC_SITE_URL:'https://rankingwiki.gycha0109.workers.dev',
 NEXT_PUBLIC_SUPABASE_URL:'https://yjdubukqkcvkymabskzd.supabase.co',
 NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_g08wi4QBSqn-pGJKth0h0w__gE1aOL0',
 RW_DEPLOYMENT_ENV:'production',RW_CF_READ_ONLY_PREVIEW:'0',RW_CF_CUTOVER_SMOKE:'0',RW_V2_ONLY:'1',
 RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',RW_V2_VISUAL_PREVIEW:'0',
 RW_V2_SEARCH_INDEX_ENABLED:'1',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_CF_SHELL_SNAPSHOTS:'1',RW_CF_MEMBER_SHELL_SNAPSHOTS:'1',RW_CF_FAST_AUTH:'1',
 RW_CF_KV_CACHE_ID:'478f30e2f656407ca60bf4cc07472322',
 RW_V2_TOPIC_SCHEDULE_ENABLED:'1',RW_V2_TOPIC_SCHEDULE_ORIGIN:'https://rankingwiki.gycha0109.workers.dev',
 RW_V2_ANALYTICS_ENABLED:'0',
 RW_ADSENSE_PUBLISHER_ID:'ca-pub-7790366935744332',RW_ADSENSE_SERVING_ENABLED:'0',RW_COUPANG_AFFILIATE_ENABLED:'0',
 GOOGLE_SITE_VERIFICATION:'8EAKXpRTrHKkK2CWClvQHQlaOxYTAa0qqkiJsz5HyUs',
 BING_SITE_VERIFICATION:'E12A5E6C35371C4864BA9BC48034588C',
}
const script=fileURLToPath(new URL('./build-cloudflare-release.mjs',import.meta.url))
const env={...process.env,...release};delete env.SUPABASE_SERVICE_ROLE_KEY;delete env.SUPABASE_SECRET_KEY;delete env.RW_V2_ANALYTICS_SECRET;delete env.RW_V2_TOPIC_SCHEDULE_SECRET;
const child=spawn(process.execPath,[script],{env,stdio:'inherit',windowsHide:true});
child.once('error',error=>{console.error(error.message);process.exitCode=1});child.once('exit',code=>{process.exitCode=code??1});
