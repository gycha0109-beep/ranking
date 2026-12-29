import { normalizedEntryLabel } from './entry-label'
import {HttpError,invalid,text,uuid,integer,mapDatabaseError,parseFastPublicRead,requireStarterCatalog,type PublicApiEnv} from './public-api-contract'

const autoAuthor = new Set(['v2_create_post','v2_starter_create_post','v2_fork_post','v2_propose_item','v2_create_comment','v2_starter_actor_comments'])
const authorReads = new Set(['v2_browse','v2_get_topic','v2_get_item','v2_get_public_post','v2_list_author_posts','v2_list_comments','v2_starter_list_comments','v2_starter_reader_posts','v2_related_posts','v2_community_feed','v2_notifications','v2_comment_review_queue','v2_publication_queue'])

type Args = Record<string, unknown>
export type Operation = { name: string; args: Args; publicRead?: boolean; created?: boolean }
const HANDLE = /^[a-z0-9][a-z0-9_-]{2,29}$/
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/
const MAX_BODY_BYTES = 128 * 1024

function checkVisibility(value: unknown) {
  if (value !== 'public' && value !== 'unlisted' && value !== 'private') invalid()
  return value
}
function record(value: unknown): Args {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Args
}
function entries(value: unknown) {
  if (!Array.isArray(value) || value.length > 30) invalid()
  const labels=new Set<string>(), identities=new Set<string>()
  return value.map((raw: unknown) => {
    const e = record(raw)
    const item = e.item_id == null ? null : uuid(e.item_id)
    const proposal = e.proposal_id == null ? null : uuid(e.proposal_id)
    if ((item === null) === (proposal === null)) invalid()
    const label=text(e.label,200), normalized=normalizedEntryLabel(label), identity=item?'item:'+item:'proposal:'+proposal
    if(!normalized||labels.has(normalized)||identities.has(identity))invalid()
    labels.add(normalized);identities.add(identity)
    return { item_id: item, proposal_id: proposal, label, note: text(e.note ?? '', 2000) }
  })
}
function requestKey(request: Request) {
  return text(request.headers.get('idempotency-key'), 128, /^[\x21-\x7e]{1,128}$/)
}
function revision(request: Request) {
  const header = request.headers.get('if-match')
  if (!header) throw new HttpError(428, 'REVISION_REQUIRED')
  const match = /^(?:"(\d+)"|(\d+))$/.exec(header)
  if (!match) invalid()
  return integer(Number(match[1] ?? match[2]), 0, 2147483647)
}
function sameOrigin(request: Request, env:PublicApiEnv) {
  const configured = env.NEXT_PUBLIC_SITE_URL?.trim()
  const origin = configured ? new URL(configured).origin : new URL(request.url).origin
  if (request.headers.get('origin') !== origin) throw new HttpError(403, 'ORIGIN_NOT_ALLOWED')
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'ORIGIN_NOT_ALLOWED')
}
async function jsonBody(request: Request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'JSON_REQUIRED')
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE')
  const reader = request.body?.getReader()
  if (!reader) invalid()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new HttpError(413, 'BODY_TOO_LARGE') }
    chunks.push(value)
  }
  const bytes=new Uint8Array(size)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  try { return record(JSON.parse(new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes))) }
  catch { throw new HttpError(422, 'INVALID_JSON') }
}
function pageArgs(request: Request): Args {
  const query = new URL(request.url).searchParams
  const limit = integer(Number(query.get('limit') ?? 30), 1, 100)
  const before = query.get('before')
  const beforeId = query.get('before_id')
  if ((before === null) !== (beforeId === null)) invalid()
  if (before !== null && (before.length > 40 || !Number.isFinite(Date.parse(before)))) invalid()
  return { p_limit: limit, p_before: before, p_before_id: beforeId === null ? null : uuid(beforeId) }
}

function starterBookmark(mode:'state'|'set'|'list',id:string|null=null,enabled:boolean|null=null,offset:number|null=null,limit:number|null=null):Operation {
  return { name:'v2_starter_bookmarks',args:{p_mode:mode,p_id:id,p_enabled:enabled,p_offset:offset,p_limit:limit} }
}

export async function parseV2Operation(request: Request, path: string[], env:PublicApiEnv): Promise<Operation> {
  const method = request.method
  if ((method==='GET'||method==='PUT') && path[0]==='moderation' && path[1]==='starter-topics' && path.length===3) {
    requireStarterCatalog(env)
    const id=text(path[2],5,/^rw[0-9]{3}$/i)
    if (method==='GET') return {name:'v2_starter_review_citizen_topic',args:{p_mode:'candidates',p_id:id,p_topic:null,p_reason:null}}
    sameOrigin(request,env)
    const body=await jsonBody(request)
    return {name:'v2_starter_review_citizen_topic',args:{p_mode:text(body.decision,6,/^(link|unlink)$/),p_id:id,p_topic:uuid(body.topic_id),p_reason:text(body.reason,1000)}}
  }
  if (method==='POST' && path[0]==='starter' && path.length===3 && path[2]==='comments') {
    sameOrigin(request,env)
    requireStarterCatalog(env)
    const id=text(path[1],5,/^rw[0-9]{3}$/i)
    const body=await jsonBody(request)
    return {name:'v2_starter_actor_comments',args:{p_mode:'create',p_id:id,p_body:text(body.body,2000),p_request_key:requestKey(request)},created:true}
  }
  if (method==='PUT' && path[0]==='starter' && path.length===3 && path[2]==='recommendation') {
    sameOrigin(request,env)
    requireStarterCatalog(env)
    const id=text(path[1],5,/^rw[0-9]{3}$/i)
    const body=await jsonBody(request)
    if (typeof body.enabled!=='boolean') invalid()
    return {name:'v2_starter_recommendation',args:{p_id:id,p_enabled:body.enabled}}
  }
  if (method==='PUT' && path[0]==='starter' && path.length===3 && path[2]==='bookmark') {
    sameOrigin(request,env)
    requireStarterCatalog(env)
    const id=text(path[1],5,/^rw[0-9]{3}$/i)
    const body=await jsonBody(request)
    if (typeof body.enabled!=='boolean') invalid()
    return starterBookmark('set',id,body.enabled)
  }
  if (method === 'GET') {
    const shared = parseFastPublicRead(request,path,env)
    if(shared)return shared
    if (path[0] === 'starter') {
      requireStarterCatalog(env)
      if (path.length===2 && path[1]==='bookmarks') {
        const query=new URL(request.url).searchParams
        return starterBookmark('list',null,null,integer(Number(query.get('offset')??0),0,10000),integer(Number(query.get('limit')??24),1,30))
      }
      if (path.length===3 && path[2]==='recommendation-state') return {name:'v2_starter_recommendation',args:{p_id:text(path[1],5,/^rw[0-9]{3}$/i),p_enabled:null}}
      if (path.length===3 && path[2]==='my-comments') return {name:'v2_starter_actor_comments',args:{p_mode:'mine',p_id:text(path[1],5,/^rw[0-9]{3}$/i),p_body:null,p_request_key:null}}
      if (path.length===3 && path[2]==='bookmark') return starterBookmark('state',text(path[1],5,/^rw[0-9]{3}$/i))
      if (path.length === 3 && path[1] === 'origin') return { name:'v2_starter_post_origin', args:{ p_post:uuid(path[2]) }, publicRead:true }
      throw new HttpError(404, 'NOT_FOUND')
    }
    if (path[0]==='posts' && path.length===3 && path[2]==='question-suggestion') return {name:'v2_my_question_suggestion',args:{p_version:uuid(path[1])}}
    if (path[0]==='moderation' && path[1]==='question-queue' && path.length===2) return {name:'v2_question_review_queue',args:{}}
    if (path[0]==='moderation' && path[1]==='item-proposals' && path.length===2) return {name:'v2_item_proposal_queue',args:{}}
    if (path[0]==='moderation' && path[1]==='reports' && path.length===2) return {name:'v2_report_queue',args:{}}
    if (path.length===1 && path[0]==='declaration-available') return {name:'v2_declaration_available',args:{},publicRead:true}
    if (path.length===2 && path[0]==='me' && path[1]==='taste-consent') return {name:'v2_taste_consent',args:{}}
    if (path.length===2 && path[0]==='taste-compare') return {name:'v2_compare_taste',args:{p_handle:text(path[1],30,HANDLE)}}
    if (path[0] === 'items' && path.length === 2 && path[1] !== 'suggest') return {name:'v2_get_item',args:{p_item:uuid(path[1])},publicRead:true}
    if (path[0] === 'posts' && path.length === 3 && path[2] === 'related') return {name:'v2_related_posts',args:{p_version:uuid(path[1])},publicRead:true}
    if (path[0] === 'me' && path[1] === 'taste' && path.length === 2) return {name:'v2_my_taste',args:{}}
    if (path[0] === 'topics' && path.length === 3 && path[2] === 'prefill') return {name:'v2_topic_prefill',args:{p_topic:uuid(path[1])}}
    if (path[0] === 'community' && path.length === 3) {
      const v = uuid(path[1])
      if (path[2] === 'counts') return {name:'v2_community_counts',args:{p_version:v},publicRead:true}
      if (path[2] === 'state') return {name:'v2_community_state',args:{p_version:v}}
      if (path[2] === 'comments') return {name:'v2_list_comments',args:{p_version:v},publicRead:true}
      if (path[2] === 'my-comments') return {name:'v2_my_comments',args:{p_version:v}}
    }
    if (path[0] === 'follow' && path.length === 2) return {name:'v2_follow_state',args:{p_handle:text(path[1],30,HANDLE)}}
    if (path[0] === 'feed' && path.length === 2) return {name:'v2_community_feed',args:{p_mode:text(path[1],20,/^(following|saved|recommended)$/)}}
    if (path[0] === 'notifications' && path.length === 1) return {name:'v2_notifications',args:{}}
    if (path[0] === 'moderation' && path[1] === 'comments' && path.length === 2) return {name:'v2_comment_queue',args:{}}
    if (path.length === 2 && path[0] === 'items' && path[1] === 'suggest') return { name: 'v2_suggest_items', args: { p_query: text(new URL(request.url).searchParams.get('q') ?? '', 200), p_limit: 10 }, publicRead: true }
    if (path.length === 2 && path[0] === 'me' && path[1] === 'handle') return { name: 'v2_my_handle', args: {} }
    if (path.length === 2 && path[0] === 'me' && path[1] === 'identity') return { name: 'v2_my_author_identity', args: {} }
    if (path.length===3 && path[0]==='topics' && path[2]==='starter-sources') {
      requireStarterCatalog(env)
      return {name:'v2_starter_topic_sources',args:{p_topic:uuid(path[1])},publicRead:true}
    }
    if (path.length === 3 && path[0] === 'topics' && path[2] === 'labels') return { name: 'v2_topic_item_labels', args: { p_topic: uuid(path[1]) }, publicRead: true }
    if (path.length === 3 && path[0] === 'moderation' && path[1] === 'questions') return { name: 'v2_get_question_review', args: { p_version: uuid(path[2]) } }
    if (path.length === 2 && path[0] === 'topics') return { name: 'v2_get_topic', args: { p_topic: uuid(path[1]) }, publicRead: true }
    if (path.length === 1 && path[0] === 'posts') return { name: 'v2_list_my_posts', args: pageArgs(request) }
    if (path.length === 3 && path[0] === 'posts' && path[2] === 'draft') return { name: 'v2_get_my_draft', args: { p_post: uuid(path[1]) } }
    if (path[0] === 'users' && path[2] === 'posts' && path.length === 3) {
      return { name: 'v2_list_author_posts', args: { p_handle: text(path[1], 30, HANDLE), ...pageArgs(request) }, publicRead: true }
    }
    if (path[0] === 'users' && path[2] === 'posts' && path.length === 4) {
      return { name: 'v2_get_public_post', args: { p_handle: text(path[1], 30, HANDLE), p_slug: text(path[3], 80, SLUG) }, publicRead: true }
    }
    if (path[0] === 'moderation' && path[1] === 'publications' && path.length === 2) {
      return { name: 'v2_list_pending_publications', args: { p_limit: integer(Number(new URL(request.url).searchParams.get('limit') ?? 30), 1, 100) } }
    }
    if (path[0] === 'moderation' && path[1] === 'publications' && path.length === 3) return { name: 'v2_get_review_candidate', args: { p_version: uuid(path[2]) } }
    throw new HttpError(404, 'NOT_FOUND')
  }
  sameOrigin(request,env)
  if(method==='POST' && path.length===1 && path[0]==='reports'){
    const b=await jsonBody(request)
    return {name:'v2_submit_report',args:{p_kind:text(b.kind,12,/^(post|comment)$/),p_target:uuid(b.target),p_reason:text(b.reason,24,/^(spam|abuse|misleading|rights|other)$/),p_detail:text(b.detail??'',1000)},created:true}
  }
  if(method==='PUT' && path[0]==='moderation' && path[1]==='item-proposals' && path.length===3){
    const b=await jsonBody(request)
    return {name:'v2_review_item_proposal',args:{p_proposal:uuid(path[2]),p_decision:text(b.decision,20,/^(resolved|rejected)$/),p_item:b.item_id==null?null:uuid(b.item_id),p_reason:text(b.reason,1000)}}
  }
  if(method==='PUT' && path[0]==='moderation' && path[1]==='reports' && path.length===3){
    const b=await jsonBody(request)
    return {name:'v2_resolve_report',args:{p_report:uuid(path[2]),p_decision:text(b.decision,20,/^(dismissed|confirmed|hidden)$/),p_reason:text(b.reason,1000)}}
  }
  if(method==='PUT' && path.length===2 && path[0]==='me' && path[1]==='taste-consent'){
    const b=await jsonBody(request)
    if(typeof b.enabled!=='boolean') invalid()
    return {name:'v2_set_taste_consent',args:{p_enabled:b.enabled}}
  }
  if(method==='PUT' && path.length===3 && path[0]==='posts' && path[2]==='declare-question'){
    const b=await jsonBody(request)
    return {name:'v2_declare_question',args:{p_version:uuid(path[1]),p_question:record(b.question)}}
  }
  if (method === 'PUT' && path[0] === 'community' && path.length === 3 && ['like','save'].includes(path[2])) {
    const b=await jsonBody(request)
    if(typeof b.enabled !== 'boolean') invalid()
    return {name:'v2_set_interaction',args:{p_version:uuid(path[1]),p_kind:path[2],p_enabled:b.enabled}}
  }
  if (method === 'POST' && path[0] === 'community' && path.length === 3 && path[2] === 'comments') {
    const b=await jsonBody(request)
    return {name:'v2_create_comment',args:{p_version:uuid(path[1]),p_body:text(b.body,2000),p_request_key:requestKey(request)},created:true}
  }
  if (method === 'POST' && path[0] === 'comments' && path.length === 3 && path[2] === 'delete') return {name:'v2_delete_comment',args:{p_id:uuid(path[1])}}
  if (method === 'PUT' && path[0] === 'follow' && path.length === 2) {
    const b=await jsonBody(request)
    if(typeof b.enabled !== 'boolean') invalid()
    return {name:'v2_set_follow',args:{p_handle:text(path[1],30,HANDLE),p_enabled:b.enabled}}
  }
  if (method === 'PUT' && path[0] === 'moderation' && path[1] === 'comments' && path.length === 3) {
    const b=await jsonBody(request)
    return {name:'v2_review_comment',args:{p_id:uuid(path[2]),p_decision:text(b.decision,20,/^(approved|rejected|hidden)$/),p_reason:text(b.reason,1000)}}
  }
  if (method === 'POST' && path[0] === 'notifications' && path[1] === 'read' && path.length === 2) return {name:'v2_read_notifications',args:{}}
  if (method === 'PUT' && path.length === 3 && path[0] === 'topics' && path[2] === 'contribution') {
    const b = await jsonBody(request)
    return { name: 'v2_select_topic_post', args: { p_topic: uuid(path[1]), p_post: b.post_id === null ? null : uuid(b.post_id) } }
  }
  if (method === 'POST' && path.length === 4 && path[0] === 'moderation' && path[1] === 'questions' && path[3] === 'revoke') {
    const b = await jsonBody(request)
    return { name: 'v2_revoke_question', args: { p_version: uuid(path[2]), p_reason: text(b.reason, 1000) } }
  }
  if (method === 'PUT' && path.length === 3 && path[0] === 'moderation' && path[1] === 'questions') {
    const b = await jsonBody(request)
    return { name: 'v2_confirm_question', args: { p_version: uuid(path[2]), p_question: record(b.question) } }
  }
  if (method === 'POST' && path.length === 2 && path[0] === 'items' && path[1] === 'proposals') {
    const b = await jsonBody(request)
    return { name: 'v2_propose_item', args: { p_label: text(b.label, 200), p_type: text(b.type, 80), p_discriminator: text(b.discriminator ?? '', 200) }, created: true }
  }
  if (method === 'POST' && path.length === 1 && path[0] === 'posts') {
    const b = await jsonBody(request)
    const args={p_slug:text(b.slug,80,SLUG),p_request_key:requestKey(request)}
    if(b.starter_id!==undefined){
      if(env.RW_V2_STARTER_PREVIEW!=='1'||env.RW_V2_STARTER_DB_READS!=='1')throw new HttpError(404,'NOT_FOUND')
      return {name:'v2_starter_create_post',args:{...args,p_id:text(b.starter_id,5,/^rw[0-9]{3}$/i)},created:true}
    }
    return {name:'v2_create_post',args:{...args,p_fork_version:null},created:true}
  }
  if (path[0] === 'posts' && path.length === 3) {
    const post = uuid(path[1])
    if (method === 'PUT' && path[2] === 'draft') {
      const b = await jsonBody(request)
      const base={p_post:post,p_revision:revision(request),p_title:text(b.title,200),p_criteria:text(b.criteria_text,2000),p_body:text(b.body??'',12000),p_locale:text(b.locale??'ko-KR',6,/^[a-z]{2,3}(-[A-Z]{2})?$/),p_visibility:checkVisibility(b.visibility),p_entries:entries(b.entries)}
      const raw=b.entries as unknown[]
      if(b.cover_image_id!==undefined||b.category_hint!==undefined||raw.some(e=>record(e).image_id!==undefined)){
        if(env.RW_V2_MEMBER_MEDIA!=='1')throw new HttpError(404,'MEDIA_DISABLED')
        return {name:'v2_save_draft_media',args:{...base,p_cover_image_id:b.cover_image_id==null?null:uuid(b.cover_image_id),p_image_ids:raw.map(e=>record(e).image_id==null?null:uuid(record(e).image_id)),p_category_hint:text(b.category_hint??'',80)}}
      }
      return {name:'v2_save_draft',args:base}
    }
    if (method === 'POST' && path[2] === 'publish') {
      return { name: 'v2_publish_post', args: { p_post: post, p_revision: revision(request) } }
    }
    if (method === 'POST' && path[2] === 'fork') {
      const b = await jsonBody(request)
      return { name: 'v2_fork_post', args: { p_source_post: post, p_source_version: uuid(b.version_id), p_slug: text(b.slug, 80, SLUG), p_request_key: requestKey(request) }, created: true }
    }
    if (method === 'POST' && path[2] === 'hide') return { name: 'v2_hide_post', args: { p_post: post } }
  }
  if (method === 'PUT' && path.length === 3 && path[0] === 'moderation' && path[1] === 'publications') {
    const b = await jsonBody(request)
    if (typeof b.approve !== 'boolean') invalid()
    if(b.images_reviewed!==undefined){
      if(env.RW_V2_MEMBER_MEDIA!=='1')throw new HttpError(404,'MEDIA_DISABLED')
      if(typeof b.images_reviewed!=='boolean')invalid()
      return {name:'v2_review_publication_media',args:{p_version:uuid(path[2]),p_approve:b.approve,p_images_reviewed:b.images_reviewed}}
    }
    return {name:'v2_review_publication',args:{p_version:uuid(path[2]),p_approve:b.approve}}
  }
  throw new HttpError(404, 'NOT_FOUND')
}


type RpcResult={data:any;error:{code:string}|null}
type RpcClient={rpc(name:string,args?:Record<string,unknown>):PromiseLike<RpcResult>}
type PrivateRpcClient=RpcClient&{auth:{getUser():PromiseLike<{data:{user:{id?:string;is_anonymous?:boolean}|null};error:unknown}>}}
export type V2DispatchDependencies={
  createPublicClient():RpcClient|Promise<RpcClient>
  createPrivateClient():PrivateRpcClient|Promise<PrivateRpcClient>
  decorate(data:unknown):Promise<unknown>
  rankFeed(data:any):Promise<unknown>
  semantic(query:string,data:any):Promise<unknown>
}
type DispatchResult={body:unknown;status:number}
const reply=(body:unknown,status=200):DispatchResult=>({body,status})

export async function dispatchV2(request:Request,path:string[],env:PublicApiEnv,deps:V2DispatchDependencies):Promise<DispatchResult>{
 if(env.RANKINGWIKI_V2_ENABLED!=='1')return reply({error:'NOT_FOUND'},404)
 try{
   const op=await parseV2Operation(request,path,env)
   const privateDb=op.publicRead?null:await deps.createPrivateClient()
   const db=privateDb??await deps.createPublicClient()
   let actorId:string|undefined
   if(privateDb){
     const {data,error}=await privateDb.auth.getUser()
     if(error||!data.user||data.user.is_anonymous)throw new HttpError(401,'AUTH_REQUIRED')
     actorId=data.user.id
   }
   if(!op.publicRead&&request.method==='POST'&&autoAuthor.has(op.name)){
     const ensured=await db.rpc('v2_ensure_author_identity')
     if(ensured.error)throw mapDatabaseError(ensured.error.code)
   }
   if(op.name==='v2_community_feed'&&op.args.p_mode==='recommended'&&env.RANKINGWIKI_V2_RF1_ENABLED==='1'){
     const inputs=await db.rpc('v2_rf1_inputs')
     if(inputs.error)throw mapDatabaseError(inputs.error.code)
     return reply({data:await deps.decorate(await deps.rankFeed(inputs.data))})
   }
   const {data,error}=await db.rpc(op.name,op.args)
   if(error)throw mapDatabaseError(error.code)
   if(data===null&&['v2_get_public_post','v2_get_topic','v2_get_question_review','v2_get_item','v2_starter_get','v2_starter_reference_related','v2_starter_recommendation_count','v2_starter_list_comments','v2_starter_citizen_topic'].includes(op.name))throw new HttpError(404,'NOT_FOUND')
   if(op.name==='v2_my_author_identity'&&actorId&&data&&typeof data==='object'){
     // Account-scoped recovery, including new authors without a public handle.
     // Return only a purpose-specific hash to the authenticated caller, never
     // an auth UUID or a public profile lookup.
     const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('rankingwiki-editor-recovery-v1:'+actorId))
     const recovery_key=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
     return reply({data:{...data,recovery_key}})
   }
   if(op.name==='v2_browse'&&data&&typeof op.args.p_query==='string'&&env.RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED==='1')
     return reply({data:await deps.decorate(await deps.semantic(op.args.p_query,data))})
   return reply({data:request.method==='GET'&&authorReads.has(op.name)?await deps.decorate(data):data},op.created?201:200)
 }catch(error){
   return error instanceof HttpError?reply({error:error.code},error.status):reply({error:'INTERNAL_ERROR'},500)
 }
}
