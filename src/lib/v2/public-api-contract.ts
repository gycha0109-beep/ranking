export type PublicApiEnv = {
 RW_V2_MEMBER_MEDIA?:string; RW_V2_ONLY?:string; RANKINGWIKI_V2_ENABLED?:string; RW_V2_STARTER_PREVIEW?:string; RW_V2_STARTER_DB_READS?:string;
 RW_DEPLOYMENT_ENV?:string; VERCEL_ENV?:string; RW_V2_SEARCH_INDEX_ENABLED?:string; RW_V2_VISUAL_PREVIEW?:string;
 RW_FIXTURE_KONG?:string; RW_CF_READ_ONLY_PREVIEW?:string; VERCEL_PROJECT_PRODUCTION_URL?:string;
 NEXT_PUBLIC_SITE_URL?:string; NEXT_PUBLIC_SUPABASE_URL?:string; NEXT_PUBLIC_SUPABASE_ANON_KEY?:string;
 SUPABASE_SECRET_KEY?:string; SUPABASE_SERVICE_ROLE_KEY?:string; RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED?:string;
 RANKINGWIKI_V2_RF1_ENABLED?:string;
}
export type PublicRead = { name: string; args: Record<string,unknown>; publicRead: true }
export class HttpError extends Error {
  readonly status: number; readonly code: string; constructor(status: number, code: string) { super(code); this.status=status; this.code=code }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function invalid(): never { throw new HttpError(422, 'INVALID_INPUT') }
export function text(value: unknown, max: number, pattern?: RegExp) {
  if (typeof value !== 'string' || value.length > max || (pattern && !pattern.test(value))) invalid()
  return value
}
export function uuid(value: unknown) { return text(value, 36, UUID) }
export function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalid()
  return value
}
export function mapDatabaseError(code: string) {
  if (code === '42501' || code === 'P0003') return new HttpError(403, 'FORBIDDEN')
  if (code === 'P0002') return new HttpError(404, 'NOT_FOUND')
  if (code === '23505' || code === '40001') return new HttpError(409, 'CONFLICT')
  if (['22023', '22P02', '23514', '23502', '23503', '22001'].includes(code)) return new HttpError(422, 'INVALID_INPUT')
  return new HttpError(500, 'STORAGE_ERROR')
}

export function requireStarterCatalog(env: PublicApiEnv) {
  if(env.RW_V2_STARTER_PREVIEW!=='1'||env.RW_V2_STARTER_DB_READS!=='1')throw new HttpError(404,'NOT_FOUND')
}

export function parseFastPublicRead(request: Request, path: string[], env: PublicApiEnv): PublicRead | null {
  if(path.length===1&&path[0]==='browse')return {name:'v2_browse',args:{p_query:text(new URL(request.url).searchParams.get('q')??'',200),p_limit:24},publicRead:true}
  if(path.length===1&&path[0]==='media-covers'){
    if(env.RW_V2_MEMBER_MEDIA!=='1'||env.RW_CF_READ_ONLY_PREVIEW==='1')throw new HttpError(404,'NOT_FOUND')
    const params=new URL(request.url).searchParams
    if(params.getAll('versions').length>1)invalid()
    const raw=params.get('versions')??''
    if(raw.length>37*24)invalid()
    const list=raw?raw.split(','):[]
    if(list.length>24)invalid()
    return {name:'v2_member_public_covers',args:{p_versions:[...new Set(list.map(x=>uuid(x).toLowerCase()))]},publicRead:true}
  }
  if(path.length===1&&path[0]==='home-visuals'){
    const query=new URL(request.url).searchParams
    const ids=(key:string,max:number)=>{
      const raw=query.get(key)??''
      if(!raw)return []
      if(raw.length>37*max)invalid()
      const list=raw.split(',')
      if(list.length>max)invalid()
      return [...new Set(list.map(uuid))]
    }
    return {name:'v2_home_visuals',args:{p_versions:ids('versions',24),p_topics:ids('topics',6)},publicRead:true}
  }
  if(path[0]!=='starter')return null
  if(path.length===1){
    requireStarterCatalog(env)
    const query=new URL(request.url).searchParams
    return {name:'v2_starter_search',args:{
      p_query:text(query.get('q')??'',200),
      p_category:text(query.get('category')??'',80),
      p_kind:text(query.get('kind')??'',2,/^(?:편집|객관|참여)?$/),
      p_offset:integer(Number(query.get('offset')??0),0,10000),
      p_limit:integer(Number(query.get('limit')??24),1,30),
    },publicRead:true}
  }
  const names:Record<string,string> = {
    'reference-related':'v2_starter_reference_related', recommendation:'v2_starter_recommendation_count',
    comments:'v2_starter_list_comments', 'citizen-topic':'v2_starter_citizen_topic', posts:'v2_starter_reader_posts',
  }
  if((path.length===2&&path[1]!=='bookmarks')||(path.length===3&&Object.hasOwn(names,path[2]))){
    requireStarterCatalog(env)
    return {name:path.length===2?'v2_starter_get':names[path[2]],args:{p_id:text(path[1],5,/^rw[0-9]{3}$/i)},publicRead:true}
  }
  return null
}

