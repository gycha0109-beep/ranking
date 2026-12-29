import {HttpError,mapDatabaseError,parseFastPublicRead,requireStarterCatalog,type PublicApiEnv} from './public-api-contract'
import {decorateAuthorLabelsWith} from './author-labels-shared'
import {isCanonicalSearchHost,isV2StarterIndexingEnabled,v2StarterPath} from '../search-index-policy'
import {starterArticleIdManifest} from './starter-article-id-manifest'

export type CloudflarePublicApiEnv = PublicApiEnv

const securityHeaders={
 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'strict-origin-when-cross-origin',
 'X-Frame-Options':'DENY',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
 'Cache-Control':'no-store',
}
const jsonHeaders={...securityHeaders,'Content-Type':'application/json; charset=utf-8','X-Robots-Tag':'noindex, nofollow'}
const decorated = new Set(['v2_browse','v2_starter_list_comments','v2_starter_reader_posts'])
const nullNotFound = new Set(['v2_starter_get','v2_starter_reference_related','v2_starter_recommendation_count','v2_starter_list_comments','v2_starter_citizen_topic'])

function json(request: Request, payload: unknown, status=200){
 return new Response(request.method==='HEAD'?null:JSON.stringify(payload),{status,headers:jsonHeaders})
}

function databaseOrigin(env: CloudflarePublicApiEnv): URL {
 const raw=env.NEXT_PUBLIC_SUPABASE_URL
 if(!raw)throw new HttpError(500,'INTERNAL_ERROR')
 try{
   const url=new URL(raw)
   if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'))throw Error()
   if(url.username||url.password||url.search||url.hash)throw Error()
   return url
 }catch{throw new HttpError(500,'INTERNAL_ERROR')}
}

// Only the fixed RPC names supplied by the shared router may be used, with an
// explicit key scoped to the operation. Never forward browser auth/cookies.
async function rpc(env: CloudflarePublicApiEnv,name:string,args:Record<string,unknown>,read:typeof fetch,key=env.NEXT_PUBLIC_SUPABASE_ANON_KEY,signal?:AbortSignal):Promise<unknown>{
 if(!key)throw new HttpError(500,'INTERNAL_ERROR')
 const url=new URL('/rest/v1/rpc/'+name,databaseOrigin(env))
 let response:Response
 try{
   response=await read(url,{method:'POST',headers:{
      apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json','Content-Profile':'public',
    },body:JSON.stringify(args),redirect:'error',signal})
 }catch{throw new HttpError(500,'STORAGE_ERROR')}
 let value:unknown
 try{
   value=await response.json()
 }catch{throw new HttpError(500,'STORAGE_ERROR')}
 if(!response.ok){
   const code=value&&typeof value==='object'&&'code' in value&&typeof value.code==='string'?value.code:''
   throw mapDatabaseError(code)
 }
 return value
}

function publicRequest(request:Request){
 return (request.method==='GET'||request.method==='HEAD')&&!request.headers.has('authorization')&&
   !request.headers.has('cookie')&&!request.headers.has('rsc')&&!request.headers.has('next-router-state-tree')&&!request.headers.has('next-router-prefetch')
}

// Exact paths only. Encoded, malformed, alias, credential-bearing, experimental,
// or unrelated paths remain covered by the existing application handler.
export async function serveCloudflarePublicApi(request:Request,env:CloudflarePublicApiEnv,read:typeof fetch=fetch):Promise<Response|null>{
 if(!publicRequest(request))return null
 const url=new URL(request.url)
 const path=url.pathname
 const privateState=/^\/api\/v2\/starter\/[rR][wW][0-9]{3}\/(recommendation-state|bookmark|my-comments)$/.test(path)
 const publicPath=/^\/api\/v2\/(?:browse|home-visuals|media-covers|starter)$/.test(path) ||
   /^\/api\/v2\/starter\/[rR][wW][0-9]{3}(?:\/(?:reference-related|recommendation|comments|citizen-topic|posts))?$/.test(path)
 if(!privateState&&!publicPath)return null
 if(path==='/api/v2/browse'&&env.RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED==='1')return null
 if(env.RANKINGWIKI_V2_ENABLED!=='1')return json(request,{error:'NOT_FOUND'},404)
 try{
   if(privateState){
     requireStarterCatalog(env)
     // No request storage, token or cookie exists. Deny only the exact validated
     // member GET operations; never create a session or accept an identity.
     return json(request,{error:'AUTH_REQUIRED'},401)
   }
   const op=parseFastPublicRead(request,path.slice('/api/v2/'.length).split('/'),env)
   if(!op)return null
   let data=await rpc(env,op.name,op.args,read)
   if(data===null&&nullNotFound.has(op.name))throw new HttpError(404,'NOT_FOUND')
   if(decorated.has(op.name)){
     data=await decorateAuthorLabelsWith(data,async handles=>{
       // This service credential is used only for the same bounded public author
       // label lookup as the application route. Never include it in a response.
       const admin=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
       if(!admin)return null
       return rpc(env,'v2_author_labels',{p_handles:handles},read,admin,AbortSignal.timeout(1800))
     })
   }
   return json(request,{data})
 }catch(error){
   return error instanceof HttpError?json(request,{error:error.code},error.status):json(request,{error:'INTERNAL_ERROR'},500)
 }
}

function escapeXml(value:string){
 return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')
}

// A V2-only sitemap uses the exact same publication flag and current catalog
// completeness RPC as the framework. No cached/snapshot-only publication claim.
export async function serveCloudflareSitemap(request:Request,env:CloudflarePublicApiEnv,read:typeof fetch=fetch):Promise<Response|null>{
 if(!publicRequest(request)||env.RW_V2_ONLY!=='1'||new URL(request.url).pathname!=='/sitemap.xml')return null
 const url=new URL(request.url)
 const host=request.headers.get('host')??url.host
 const canonical=env.RW_CF_READ_ONLY_PREVIEW!=='1'&&host.toLowerCase()===url.host.toLowerCase()&&isCanonicalSearchHost(host,env)&&url.protocol==='https:'
 const headers:Record<string,string>={...securityHeaders,'Content-Type':'application/xml; charset=utf-8'}
 let rows=''
 if(canonical){
   const raw=env.NEXT_PUBLIC_SITE_URL||env.VERCEL_PROJECT_PRODUCTION_URL!
   const base=new URL(/^https:\/\//i.test(raw)?raw:'https://'+raw).origin
   rows='<url><loc>'+escapeXml(base+'/')+'</loc><changefreq>daily</changefreq><priority>1</priority></url>'
   if(isV2StarterIndexingEnabled(host,env)){
     try{
       const data=await rpc(env,'v2_starter_search',{p_limit:1},read)
       if(data&&typeof data==='object'&&'total' in data&&data.total===starterArticleIdManifest.length)
         rows+=starterArticleIdManifest.map(id=>'<url><loc>'+escapeXml(base+v2StarterPath(id))+'</loc></url>').join('')
     }catch{/* Same completeness gate: do not publish articles if database read fails. */}
   }
 }else headers['X-Robots-Tag']='noindex, nofollow'
 const body='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+rows+'</urlset>'
 return new Response(request.method==='HEAD'?null:body,{status:200,headers})
}
