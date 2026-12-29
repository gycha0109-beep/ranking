import {serveArticleSnapshot, type SnapshotEnv} from "./lib/v2/cloudflare-article-snapshot";
import {serveShellSnapshot} from "./lib/v2/cloudflare-shell-snapshot.mjs";
import {ensureHomepageShareMetadata} from "./lib/v2/cloudflare-home-share.mjs";

import {serveCloudflarePublicApi,serveCloudflareSitemap,type CloudflarePublicApiEnv} from "./lib/v2/cloudflare-public-api";
import {isCanonicalSearchHost} from "./lib/search-index-policy";
import type {AnalyticsEnv} from "./lib/v2/launch-analytics-dispatch";
type PreviewEnv = SnapshotEnv & CloudflarePublicApiEnv & AnalyticsEnv & {RW_CF_FAST_AUTH?:string;RW_CF_CUTOVER_SMOKE?:string;RW_V2_TOPIC_SCHEDULE_ENABLED?:string;RW_V2_TOPIC_SCHEDULE_ORIGIN?:string;RW_V2_TOPIC_SCHEDULE_SECRET?:string};
const previewHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

// Remote validation may read real public data, but cannot mutate the live
// database, run maintenance, or mint authentication sessions.
export function isReadOnlyPreviewRequest(request: Request) {
  const path = new URL(request.url).pathname;
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (request.headers.has('authorization') || request.headers.has('cookie')) return false;
  if (path === '/login' || path === '/robots.txt' || path === '/sitemap.xml' || path === '/' ||
      path === '/v2' || path === '/v2/starter' || path === '/v2/search' || path === '/advertising-privacy' ||
      /^\/v2\/(?:starter|starter-share)\/rw[0-9]{3}$/i.test(path) ||
      /^\/v2-(?:content|search)\/[A-Za-z0-9._-]+$/.test(path) ||
      path.startsWith('/_next/') || path === '/rankingwiki-v2-mark.svg' || path === '/favicon.ico') return true;
  return /^\/api\/v2\/(?:browse|starter|starter\/rw[0-9]{3}(?:\/(?:reference-related|recommendation|comments|citizen-topic|posts))?)$/i.test(path);
}

export default {
  async fetch(request: Request, env: PreviewEnv, ctx: unknown) {
    if (env.RW_CF_READ_ONLY_PREVIEW === '1' && !isReadOnlyPreviewRequest(request)) {
      return new Response(null, { status: 404, headers: previewHeaders });
    }
    const path=new URL(request.url).pathname;
    if(path==='/api/private/v2-topic-tick'&&request.method==='POST'){
      const {serveCloudflareTopicTick}=await import('./lib/v2/cloudflare-topic-tick');
      return serveCloudflareTopicTick(request,{
        RW_DEPLOYMENT_ENV:env.RW_DEPLOYMENT_ENV,RANKINGWIKI_V2_ENABLED:env.RANKINGWIKI_V2_ENABLED,RW_V2_MEMBER_MEDIA:env.RW_V2_MEMBER_MEDIA,
        RW_V2_TOPIC_SCHEDULE_ENABLED:env.RW_V2_TOPIC_SCHEDULE_ENABLED,RW_V2_TOPIC_SCHEDULE_ORIGIN:env.RW_V2_TOPIC_SCHEDULE_ORIGIN,
        RW_V2_TOPIC_SCHEDULE_SECRET:env.RW_V2_TOPIC_SCHEDULE_SECRET,RW_V2_VISUAL_PREVIEW:env.RW_V2_VISUAL_PREVIEW,
        RW_CF_READ_ONLY_PREVIEW:env.RW_CF_READ_ONLY_PREVIEW,NEXT_PUBLIC_SITE_URL:env.NEXT_PUBLIC_SITE_URL,
        NEXT_PUBLIC_SUPABASE_URL:env.NEXT_PUBLIC_SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:env.SUPABASE_SERVICE_ROLE_KEY,
      });
    }
    if(path==='/robots.txt'&&['GET','HEAD'].includes(request.method)){
      const allow=env.RW_CF_READ_ONLY_PREVIEW!=='1'&&env.RW_CF_CUTOVER_SMOKE!=='1'&&isCanonicalSearchHost(new URL(request.url).host,{RW_DEPLOYMENT_ENV:env.RW_DEPLOYMENT_ENV,RW_V2_VISUAL_PREVIEW:env.RW_V2_VISUAL_PREVIEW,NEXT_PUBLIC_SITE_URL:env.NEXT_PUBLIC_SITE_URL,RW_FIXTURE_KONG:env.RW_FIXTURE_KONG});
      const body=allow?`User-Agent: *\nAllow: /\nDisallow: /admin\nDisallow: /me\nDisallow: /login\nSitemap: ${env.NEXT_PUBLIC_SITE_URL}/sitemap.xml\nHost: ${env.NEXT_PUBLIC_SITE_URL}\n`:'User-Agent: *\nDisallow: /\n';
      return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
    }
    const fastApi=await serveCloudflarePublicApi(request,env);
    if(fastApi)return fastApi;
    const sitemap=await serveCloudflareSitemap(request,env);
    if(sitemap)return sitemap;
    const snapshot = await serveArticleSnapshot(request, env);
    if(snapshot) return snapshot;
    const shell = await serveShellSnapshot(request, env, process.env.__VINEXT_BUILD_ID);
    if(shell) return ensureHomepageShareMetadata(request,env,shell);
    if(path.startsWith('/api/v2/auth/')&&env.RW_CF_FAST_AUTH==='1'){
      const {serveCloudflareAuth}=await import('./lib/v2/cloudflare-auth');
      const auth=await serveCloudflareAuth(request,{...Object.fromEntries(Object.entries(env).filter(([,value])=>typeof value==="string")),NODE_ENV:"production"} as NodeJS.ProcessEnv,ctx as {waitUntil(promise:Promise<unknown>):void});
      if(auth)return auth;
    }
    if(path==='/api/v2/analytics'&&env.RW_CF_READ_ONLY_PREVIEW!=='1'){
      const {serveCloudflareAnalytics}=await import('./lib/v2/cloudflare-analytics');
      const analytics=await serveCloudflareAnalytics(request,env);
      if(analytics)return analytics;
    }
    if(path==='/api/v2/media'||path.startsWith('/api/v2/media/')){
      const {serveMemberMedia}=await import('./lib/v2/member-media');
      return serveMemberMedia(request,env);
    }
    if(path.startsWith('/api/v2/')&&env.RW_CF_READ_ONLY_PREVIEW!=='1'){
      const {serveCloudflareMemberApi}=await import('./lib/v2/cloudflare-member-api');
      const member=await serveCloudflareMemberApi(request,env);
      if(member)return member;
    }
    const {default:handler} = await import("vinext/server/fetch-handler");
    const response = ensureHomepageShareMetadata(request,env,await handler.fetch(request, env, ctx));
    if (env.RW_CF_READ_ONLY_PREVIEW !== '1' && env.RW_CF_CUTOVER_SMOKE !== '1') return response;
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(previewHeaders)) headers.set(name, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
