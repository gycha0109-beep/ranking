import {HttpError,uuid,type PublicApiEnv} from './public-api-contract'
import {createCloudflareSession} from '../supabase/cloudflare-session'

export const MEMBER_MEDIA_BUCKET='rankingwiki-member-media'
const MAX=1048576, MAX_SIDE=1600
const headerSet={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}
const failure=(status:number,code:string)=>Response.json({error:code},{status,headers:headerSet})
const tag=(data:Uint8Array,index:number)=>String.fromCharCode(...data.subarray(index,index+4))
const u24=(b:Uint8Array,i:number)=>b[i]|b[i+1]<<8|b[i+2]<<16
const bad=()=>{throw new HttpError(422,'INVALID_IMAGE')}
export function validateMemberWebP(bytes:Uint8Array){
 if(bytes.length<20||bytes.length>MAX||tag(bytes,0)!=='RIFF'||tag(bytes,8)!=='WEBP')bad()
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 if(d.getUint32(4,true)!==bytes.length-8)bad()
 let pos=12,width=0,height=0,extWidth=0,extHeight=0,extended=false,alpha=false,alphaFlag=false,frame=false
 while(pos<bytes.length){
  if(pos+8>bytes.length)bad()
  const kind=tag(bytes,pos),n=d.getUint32(pos+4,true),start=pos+8,end=start+n
  if(n<1||end+(n&1)>bytes.length||(n&1&&bytes[end]!==0))bad()
  if(kind==='VP8X'){
   if(extended||pos!==12||n!==10||bytes[start]&~0x10||bytes[start+1]||bytes[start+2]||bytes[start+3])bad()
   extended=true;alphaFlag=!!(bytes[start]&0x10);extWidth=u24(bytes,start+4)+1;extHeight=u24(bytes,start+7)+1
  }else if(kind==='ALPH'){
   if(!extended||!alphaFlag||alpha||frame||n<2)bad()
   alpha=true
  }else if(kind==='VP8 '){
   if(frame||n<11||(bytes[start]&1)!==0||bytes[start+3]!==0x9d||bytes[start+4]!==1||bytes[start+5]!==0x2a)bad()
   const firstPartition=(u24(bytes,start)>>>5);if(firstPartition<1||firstPartition>n-10)bad()
   width=d.getUint16(start+6,true)&0x3fff;height=d.getUint16(start+8,true)&0x3fff;frame=true
   if(alphaFlag!==alpha)bad()
  }else if(kind==='VP8L'){
   if(frame||alpha||n<6||bytes[start]!==0x2f)bad()
   const bits=d.getUint32(start+1,true);if(bits>>>29)bad()
   width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;frame=true
   if(extended&&alphaFlag!==!!(bits&0x10000000))bad()
  }else bad() // No animation, EXIF, XMP, ICC, SVG or alternate/unknown chunks.
  pos=end+(n&1)
 }
 if(!frame||width<1||height<1||width>MAX_SIDE||height>MAX_SIDE||extended&&(width!==extWidth||height!==extHeight))bad()
 return {width,height}
}
// Chromium's canvas WebP encoder embeds an ICC color profile even after
// decoding/re-encoding a PNG. Remove that bounded profile from the bytes
// before hashing or storage; all other metadata remains prohibited.
export function canonicalizeMemberWebP(input:Uint8Array):Uint8Array{
 if(input.length<30||input.length>MAX||tag(input,0)!=='RIFF'||tag(input,8)!=='WEBP')return input
 const d=new DataView(input.buffer,input.byteOffset,input.byteLength)
 if(tag(input,12)!=='VP8X'||d.getUint32(16,true)!==10||!(input[20]&0x20))return input
 if(d.getUint32(4,true)!==input.length-8||input[20]&~0x30||input[21]||input[22]||input[23])bad()
 const pos=30
 if(pos+8>input.length||tag(input,pos)!=='ICCP')bad()
 const size=d.getUint32(pos+4,true),start=pos+8,end=start+size,after=end+(size&1)
 if(size<128||size>65536||after>=input.length||(size&1&&input[end]!==0)||d.getUint32(start,false)!==size||tag(input,start+36)!=='acsp')bad()
 const bytes=new Uint8Array(input.length-(after-pos))
 bytes.set(input.subarray(0,pos));bytes.set(input.subarray(after),pos);bytes[20]&=~0x20
 new DataView(bytes.buffer).setUint32(4,bytes.length-8,true)
 return bytes
}
async function boundedBody(request:Request){
 const contentLength=request.headers.get('content-length')
 if(contentLength!==null&&(!/^\d+$/.test(contentLength)||Number(contentLength)>MAX))throw new HttpError(413,'IMAGE_TOO_LARGE')
 if(!request.body)bad()
 const reader=request.body!.getReader(),chunks:Uint8Array[]=[];let total=0
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break
   total+=value.byteLength
   if(total>MAX){await reader.cancel().catch(()=>{});throw new HttpError(413,'IMAGE_TOO_LARGE')}
   chunks.push(value)
  }
 }finally{reader.releaseLock()}
 const all=new Uint8Array(total);let pos=0
 for(const chunk of chunks){all.set(chunk,pos);pos+=chunk.byteLength}
 return all
}
async function digest(bytes:Uint8Array){const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')}
function sameOrigin(request:Request,env:PublicApiEnv){
 const origin=env.NEXT_PUBLIC_SITE_URL?new URL(env.NEXT_PUBLIC_SITE_URL).origin:new URL(request.url).origin
 if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new HttpError(403,'ORIGIN_NOT_ALLOWED')
}
type RPCResult={data:unknown;error:{code?:string}|null}
type ObjectResult={data:Blob|null;error:unknown}
export type MemberMediaDeps={
 actor:()=>Promise<string|null>
 visible:(id:string)=>Promise<boolean>
 reserve:(owner:string,id:string,hash:string,size:number,w:number,h:number)=>Promise<RPCResult>
 upload:(id:string,bytes:Uint8Array)=>Promise<{error:unknown}>
 download:(id:string)=>Promise<ObjectResult>
 commit:(owner:string,id:string,hash:string)=>Promise<RPCResult>
 removeBegin:(owner:string,id:string)=>Promise<RPCResult>
 remove:(id:string)=>Promise<{error:unknown}>
 removeFinish:(owner:string,id:string)=>Promise<RPCResult>
 cookies:(r:Response)=>Response
}
function rpcFailure(error:{code?:string}|null):never{if(error?.code==='P1001')throw new HttpError(413,'MEDIA_USER_QUOTA');if(error?.code==='P1002')throw new HttpError(413,'MEDIA_STORAGE_QUOTA');if(error?.code==='23505')throw new HttpError(409,'CONFLICT');if(error?.code==='42501')throw new HttpError(403,'FORBIDDEN');if(error?.code==='22023')throw new HttpError(422,'INVALID_INPUT');throw new HttpError(503,'MEDIA_UNAVAILABLE')}
export async function handleMemberMedia(request:Request,env:PublicApiEnv,deps:MemberMediaDeps):Promise<Response>{
 let response:Response
 try{
  if(env.RANKINGWIKI_V2_ENABLED!=='1'||env.RW_V2_MEMBER_MEDIA!=='1'||env.RW_CF_READ_ONLY_PREVIEW==='1')throw new HttpError(404,'NOT_FOUND')
  const path=new URL(request.url).pathname
  if(path==='/api/v2/media'&&request.method==='POST'){
   sameOrigin(request,env)
   const owner=await deps.actor();if(!owner)throw new HttpError(401,'AUTH_REQUIRED')
   if(request.headers.get('content-type')?.trim().toLowerCase()!=='image/webp')throw new HttpError(415,'WEBP_REQUIRED')
   const id=uuid(request.headers.get('idempotency-key')).toLowerCase(),bytes=canonicalizeMemberWebP(await boundedBody(request))
   const {width,height}=validateMemberWebP(bytes),hash=await digest(bytes)
   const reserved=await deps.reserve(owner,id,hash,bytes.length,width,height)
   if(reserved.error)rpcFailure(reserved.error)
   if(reserved.data!=='ready'&&reserved.data!=='reserved')rpcFailure(null)
   if(reserved.data==='reserved'){
    const uploaded=await deps.upload(id,bytes)
    if(uploaded.error){
     // Idempotent retry when object exists but metadata commit was interrupted.
     const existing=await deps.download(id)
     if(existing.error||!existing.data||existing.data.size!==bytes.length||await digest(new Uint8Array(await existing.data.arrayBuffer()))!==hash)throw new HttpError(503,'UPLOAD_RETRY')
    }
    const committed=await deps.commit(owner,id,hash)
    if(committed.error||committed.data!==true)rpcFailure(committed.error)
   }
   response=Response.json({data:{id}},{status:201,headers:headerSet})
  }else{
   const match=/^\/api\/v2\/media\/([a-f0-9-]{36})$/i.exec(path)
   if(!match)throw new HttpError(404,'NOT_FOUND')
   const id=uuid(match[1]).toLowerCase()
   if(request.method==='GET'||request.method==='HEAD'){
    if(!await deps.visible(id))throw new HttpError(404,'NOT_FOUND')
    const loaded=await deps.download(id)
    if(loaded.error||!loaded.data||loaded.data.size<20||loaded.data.size>MAX)throw new HttpError(404,'NOT_FOUND')
    // Recheck structural content before proxying, even if storage metadata was stale.
    const bytes=new Uint8Array(await loaded.data.arrayBuffer());validateMemberWebP(bytes)
    response=new Response(request.method==='HEAD'?null:bytes,{headers:{...headerSet,'Content-Type':'image/webp','Content-Length':String(bytes.length),'Content-Security-Policy':"default-src 'none'"}})
   }else if(request.method==='DELETE'){
    sameOrigin(request,env)
    const owner=await deps.actor();if(!owner)throw new HttpError(401,'AUTH_REQUIRED')
    const begun=await deps.removeBegin(owner,id)
    if(begun.error)rpcFailure(begun.error)
    if(begun.data!==true)throw new HttpError(409,'MEDIA_IN_USE_OR_UNAVAILABLE')
    const removed=await deps.remove(id)
    if(removed.error)throw new HttpError(503,'REMOVE_RETRY')
    const completed=await deps.removeFinish(owner,id)
    if(completed.error||completed.data!==true)rpcFailure(completed.error)
    response=Response.json({data:true},{headers:headerSet})
   }else throw new HttpError(405,'METHOD_NOT_ALLOWED')
  }
 }catch(e){response=e instanceof HttpError?failure(e.status,e.code):failure(503,'MEDIA_UNAVAILABLE')}
 return deps.cookies(response)
}
export async function serveMemberMedia(request:Request,env:PublicApiEnv,read:typeof fetch=fetch){
 try{
  if(env.RANKINGWIKI_V2_ENABLED!=='1'||env.RW_V2_MEMBER_MEDIA!=='1'||env.RW_CF_READ_ONLY_PREVIEW==='1')return failure(404,'NOT_FOUND')
  const url=env.NEXT_PUBLIC_SUPABASE_URL,anon=env.NEXT_PUBLIC_SUPABASE_ANON_KEY,secret=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
  if(!url||!anon||!secret)return failure(503,'MEDIA_UNAVAILABLE')
  const {createClient}=await import('@supabase/supabase-js')
  const timedRead:typeof fetch=(input,init)=>{const prior=init?.signal??(input instanceof Request?input.signal:undefined);const deadline=AbortSignal.timeout(30000);return read(input,{...init,signal:prior?AbortSignal.any([prior,deadline]):deadline})}
  const opts={auth:{persistSession:false,autoRefreshToken:false},global:{fetch:timedRead}}
  const admin=createClient(url,secret,opts),publicDb=createClient(url,anon,opts),storage=admin.storage.from(MEMBER_MEDIA_BUCKET)
  const session=await createCloudflareSession(request,env,timedRead)
  let actorPromise:Promise<string|null>|undefined
  const actor=()=>actorPromise??=(async()=>{const {data,error}=await session.client.auth.getUser();return error||!data.user||data.user.is_anonymous?null:data.user.id})()
  const object=(id:string)=>id+'.webp'
  return await handleMemberMedia(request,env,{
   actor,
   visible:async id=>{
    const authenticated=await actor()
    const {data,error}=await (authenticated?session.client:publicDb).rpc('v2_media_visible',{p_id:id})
    return !error&&data===true
   },
   reserve:(p_owner,p_id,p_digest,p_size,p_width,p_height)=>Promise.resolve(admin.rpc('v2_media_reserve',{p_owner,p_id,p_digest,p_size,p_width,p_height})),
   upload:(id,bytes)=>storage.upload(object(id),bytes,{contentType:'image/webp',upsert:false}),
   download:id=>storage.download(object(id)),
   commit:(p_owner,p_id,p_digest)=>Promise.resolve(admin.rpc('v2_media_commit',{p_owner,p_id,p_digest})),
   removeBegin:(p_owner,p_id)=>Promise.resolve(admin.rpc('v2_media_remove_begin',{p_owner,p_id})),
   remove:id=>storage.remove([object(id)]),
   removeFinish:(p_owner,p_id)=>Promise.resolve(admin.rpc('v2_media_remove_finish',{p_owner,p_id})),
   cookies:session.applyCookies,
  })
 }catch{return failure(503,'MEDIA_UNAVAILABLE')}
}
