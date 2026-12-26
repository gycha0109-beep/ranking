import {isCommonLoginNext,memberShellRoutes} from './static-document-navigation.mjs'
export const shellRoutes = Object.freeze({'/':'home','/login':'login','/v2':'v2-home','/v2/starter':'catalog','/advertising-privacy':'privacy'})
const flag = (env,key) => env[key] === '1'
const string = (env,key) => typeof env[key] === 'string' ? env[key] : ''
const origin = value => {try{return new URL(value??'').origin}catch{return ''}}
export function shellConfig(env) {
  const analyticsOrigin=string(env,'RW_V2_ANALYTICS_ORIGIN')
  return {
    siteOrigin:origin(env.NEXT_PUBLIC_SITE_URL),databaseOrigin:origin(env.NEXT_PUBLIC_SUPABASE_URL),
    deployment:string(env,'RW_DEPLOYMENT_ENV'),
    v2Only:flag(env,'RW_V2_ONLY'),v2:flag(env,'RANKINGWIKI_V2_ENABLED'),
    starter:flag(env,'RW_V2_STARTER_PREVIEW'),dbReads:flag(env,'RW_V2_STARTER_DB_READS'),
    visualPreview:flag(env,'RW_V2_VISUAL_PREVIEW'),readOnlyPreview:flag(env,'RW_CF_READ_ONLY_PREVIEW'),
    indexing:flag(env,'RW_V2_SEARCH_INDEX_ENABLED'),fastAuth:flag(env,'RW_CF_FAST_AUTH'),cutoverSmoke:flag(env,'RW_CF_CUTOVER_SMOKE'),memberShells:flag(env,'RW_CF_MEMBER_SHELL_SNAPSHOTS'),
    analytics:flag(env,'RW_V2_ANALYTICS_ENABLED')&&string(env,'RW_DEPLOYMENT_ENV')==='production'&&
      /^[0-9a-f]{64}$/.test(string(env,'RW_V2_ANALYTICS_SECRET'))&&analyticsOrigin.startsWith('https://')&&origin(analyticsOrigin)===analyticsOrigin,
    analyticsOrigin,
    adsensePublisher:string(env,'RW_ADSENSE_PUBLISHER_ID'),
    google:string(env,'GOOGLE_SITE_VERIFICATION'),bing:string(env,'BING_SITE_VERIFICATION'),naver:string(env,'NAVER_SITE_VERIFICATION')
  }
}
export function shellNoindex(path,config){
  return config.deployment!=='production'||config.readOnlyPreview||config.cutoverSmoke||!config.siteOrigin.startsWith('https://')||
    path==='/login'||path.startsWith('/v2')
}
export function memberShellsEnabled(config){return config.memberShells&&config.fastAuth&&!config.readOnlyPreview}
export function captureShellRoutes(config){return memberShellsEnabled(config)?{...shellRoutes,...memberShellRoutes}:shellRoutes}
function knownSessionCookies(raw,dbUrl){
  if(!raw||raw.length>16384)return false
  let authName
  try{authName='sb-'+new URL(dbUrl).hostname.split('.')[0]+'-auth-token'}catch{return false}
  const consent=new Set(['rw_v2_analytics_choice_v1','__Host-rw_v2_analytics_visitor_v1','__Host-rw_v2_analytics_signup_v1'])
  return raw.split(';').every(part=>{
    const eq=part.indexOf('=')
    if(eq<1)return false
    const name=part.slice(0,eq).trim()
    return name===authName||name===authName+'-code-verifier'||(name.startsWith(authName+'.')&&/^\d+$/.test(name.slice(authName.length+1)))||consent.has(name)
  })
}
export function isHomepageTrackingQuery(url){
  return ['/','/v2'].includes(url.pathname)&&url.search.length<=2048&&[...url.searchParams.keys()].every(key=>/^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|igshid|ref|source|share|v)$/i.test(key))
}
export function shellTarget(request,env){
  if(!flag(env,'RW_CF_SHELL_SNAPSHOTS')||!env.ASSETS)return null
  const config=shellConfig(env)
  if(!config.v2Only||!config.v2||config.visualPreview||!config.siteOrigin||!config.databaseOrigin||
      !['preview','production'].includes(config.deployment))return null
  if(!['GET','HEAD'].includes(request.method)||['authorization','rsc','next-router-state-tree','next-router-prefetch','next-url'].some(name=>request.headers.has(name))||
      request.headers.get('accept')?.includes('text/x-component'))return null
  const url=new URL(request.url)
  // Only the native-auth login form reads safe next-only values at submit from the actual URL.
  // All other query-bearing URLs keep the actual live Flight payload:
  // errors, search, complex next destinations and RSC navigation stay live.
  const routes=captureShellRoutes(config)
  if((url.search&&!isHomepageTrackingQuery(url)&&!(config.fastAuth&&isCommonLoginNext(url)))||url.origin!==config.siteOrigin||!Object.hasOwn(routes,url.pathname))return null
  if(request.headers.has('cookie')&&(!memberShellsEnabled(config)||url.pathname==='/login'||!knownSessionCookies(request.headers.get('cookie'),env.NEXT_PUBLIC_SUPABASE_URL)))return null
  if(url.pathname==='/v2/starter'&&(!config.starter||!config.dbReads))return null
  return {path:url.pathname,id:routes[url.pathname],config}
}
export async function serveShellSnapshot(request,env,buildId){
  const target=shellTarget(request,env)
  if(!target||typeof buildId!=='string'||!buildId)return null
  const asset=suffix=>new Request(new URL('/__rw_snapshots/shell-'+target.id+suffix,request.url),{method:'GET'})
  try{
    const meta=await env.ASSETS.fetch(asset('.json'))
    if(!meta.ok)return null
    const manifest=await meta.json()
    if(manifest.schema!==1||manifest.kind!=='shell'||manifest.path!==target.path||manifest.buildId!==buildId||
       JSON.stringify(manifest.config)!==JSON.stringify(target.config)||manifest.noindex!==shellNoindex(target.path,target.config))return null
    const html=await env.ASSETS.fetch(asset('.snapshot'))
    if(!html.ok)return null
    const headers=new Headers({'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-RW-Shell':'hit'})
    if(manifest.noindex)headers.set('X-Robots-Tag','noindex, nofollow')
    return new Response(request.method==='HEAD'?null:html.body,{status:200,headers})
  }catch{return null}
}
