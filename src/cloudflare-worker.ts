import {serveArticleSnapshot, type SnapshotEnv} from "./lib/v2/cloudflare-article-snapshot";
import {serveShellSnapshot} from "./lib/v2/cloudflare-shell-snapshot.mjs";

type PreviewEnv = SnapshotEnv;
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
    const snapshot = await serveArticleSnapshot(request, env);
    if(snapshot) return snapshot;
    const shell = await serveShellSnapshot(request, env, process.env.__VINEXT_BUILD_ID);
    if(shell) return shell;
    const {default:handler} = await import("vinext/server/fetch-handler");
    const response = await handler.fetch(request, env, ctx);
    if (env.RW_CF_READ_ONLY_PREVIEW !== '1') return response;
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(previewHeaders)) headers.set(name, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
