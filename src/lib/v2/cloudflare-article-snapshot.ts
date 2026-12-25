type AssetBinding = {fetch(request: Request): Promise<Response>}
export type SnapshotEnv = {
  ASSETS?: AssetBinding
  RW_CF_ARTICLE_SNAPSHOTS?: string
  RW_CF_READ_ONLY_PREVIEW?: string
  RW_DEPLOYMENT_ENV?: string
  RW_V2_SEARCH_INDEX_ENABLED?: string
  RANKINGWIKI_V2_ENABLED?: string
  RW_V2_STARTER_PREVIEW?: string
  RW_V2_STARTER_DB_READS?: string
  NEXT_PUBLIC_SITE_URL?: string
  NEXT_PUBLIC_SUPABASE_URL?: string
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string
}
export const snapshotPrefix = '/__rw_snapshots/'
const uncacheable = { 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow' }
export function isSnapshotInternalPath(path: string) {
  try {
    let decoded=path
    for(let i=0;i<3;i++){const next=decodeURIComponent(decoded);if(next===decoded)break;decoded=next}
    return decoded.replaceAll('\\','/').split('/').some(segment=>segment.toLowerCase()==='__rw_snapshots')
  } catch { return true }
}
export async function sha256Hex(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('')
}
function unavailable(status=404) {return new Response(null,{status,headers:uncacheable})}
function origin(value?: string) {try{return new URL(value??'').origin}catch{return ''}}

// Never use snapshots for authenticated users, writes, RSC/data navigations,
// unknown publication flags, aliases, or different canonical deployments.
export function snapshotTarget(request: Request, env: SnapshotEnv) {
  if(env.RW_CF_ARTICLE_SNAPSHOTS!=='1'||!env.ASSETS||
     env.RANKINGWIKI_V2_ENABLED!=='1'||env.RW_V2_STARTER_PREVIEW!=='1'||env.RW_V2_STARTER_DB_READS!=='1')return null
  if(!['GET','HEAD'].includes(request.method) || request.headers.has('cookie')||request.headers.has('authorization')||
      request.headers.has('rsc')||request.headers.has('next-router-state-tree')||request.headers.has('next-router-prefetch'))return null
  const url=new URL(request.url)
  if(url.search || url.origin!==origin(env.NEXT_PUBLIC_SITE_URL))return null
  const match=/^\/v2\/(starter|starter-share)\/(rw[0-9]{3})$/.exec(url.pathname)
  if(!match)return null
  if(match[1]==='starter' && request.headers.get('accept')?.includes('text/x-component'))return null
  return {id:match[2],format:match[1]==='starter'?'html':'png'}
}

type Manifest = {schema:1;id:string;databaseOrigin:string;siteOrigin:string;digest:string;indexable:boolean;deployment:string}
export async function serveArticleSnapshot(request: Request, env: SnapshotEnv, read: typeof fetch=fetch): Promise<Response|null> {
  const path=new URL(request.url).pathname
  if(isSnapshotInternalPath(path))return unavailable()
  const target=snapshotTarget(request,env)
  if(!target)return null
  const asset=(suffix:string)=>new Request(new URL(snapshotPrefix+target.id+suffix,request.url),{method:'GET'})
  let manifest:Manifest
  try {
    const meta=await env.ASSETS!.fetch(asset('.json'))
    if(!meta.ok)return null
    manifest=await meta.json() as Manifest
  }catch{return null}
  const expectedIndexable=env.RW_DEPLOYMENT_ENV==='production'&&env.RW_V2_SEARCH_INDEX_ENABLED==='1'&&env.RW_CF_READ_ONLY_PREVIEW!=='1'
  if(manifest.schema!==1||manifest.id!==target.id||manifest.databaseOrigin!==origin(env.NEXT_PUBLIC_SUPABASE_URL)||
     manifest.siteOrigin!==origin(env.NEXT_PUBLIC_SITE_URL)||manifest.indexable!==expectedIndexable||
     manifest.deployment!==env.RW_DEPLOYMENT_ENV||!/^([0-9a-f]{64})$/.test(manifest.digest))return null
  const key=env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!key)return null
  try {
    // A live, anonymous, RLS-protected RPC check is mandatory for each hit.
    // An absent/withdrawn record or backend error is never hidden by an old asset.
    const r=await read(new URL('/rest/v1/rpc/v2_starter_get',env.NEXT_PUBLIC_SUPABASE_URL),{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_id:target.id.toUpperCase()})
    })
    if(!r.ok)return unavailable(503)
    const raw=await r.text()
    if(raw.trim()==='null')return unavailable()
    if(await sha256Hex(raw)!==manifest.digest)return null // render current record, not stale bytes
    const response=await env.ASSETS!.fetch(asset(target.format==='html'?'.snapshot':'.png'))
    if(!response.ok)return null
    const headers=new Headers({'Content-Type':target.format==='png'?'image/png':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-RW-Snapshot':'hit'})
    if(!expectedIndexable||target.format==='png')headers.set('X-Robots-Tag','noindex, nofollow')
    return new Response(request.method==='HEAD'?null:response.body,{status:200,headers})
  }catch{return unavailable(503)}
}
