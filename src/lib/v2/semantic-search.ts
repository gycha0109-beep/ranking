import { createClient } from '@supabase/supabase-js'

const MODEL='dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50'
type SearchPost={id:string;[key:string]:unknown}
type Browse={posts:SearchPost[];topics:unknown[]}
let busy=false
let nextAllowed=0

// Experimental local search only; disabled on ordinary deployments.
// A single in-flight request and short cooldown bound CPU consumption per process.
export async function semanticSupplement(query:string,base:Browse):Promise<Browse>{
 if(process.env.RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED!=='1'||!query.trim()||query.length>200||busy||Date.now()<nextAllowed)return base
 const token=process.env.RW_V2_QUERY_TOKEN
 const secret=process.env.SUPABASE_SERVICE_ROLE_KEY
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL
 if(!token||token.length<32||!secret||!url)return base
 // Keep the experimental search worker tied to local fixtures. Hosted topology needs its own review.
 if(url!=='http://127.0.0.1:55421'&&url!=='http://127.0.0.1:54321')return base
 busy=true
 try{
  const response=await fetch('http://127.0.0.1:8767/embed',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({query}),signal:AbortSignal.timeout(2500),cache:'no-store',redirect:'error'})
  if(!response.ok)return base
  const value=await response.json()
  if(value.model!==MODEL||!Array.isArray(value.embedding)||value.embedding.length!==384||value.embedding.some((x:unknown)=>typeof x!=='number'||!Number.isFinite(x))||!value.embedding.some((x:number)=>x!==0))return base
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(2500),redirect:'error'})}})
  const {data,error}=await db.rpc('v2_search_embedding',{p_model:MODEL,p_embedding:JSON.stringify(value.embedding),p_limit:24})
  if(error||!Array.isArray(data))return base
  // Preserve exact matches first; semantic candidates are additional results only.
  const seen=new Set(base.posts.map(p=>p.id))
  const additional=(data as SearchPost[]).filter(p=>typeof p.id==='string'&&!seen.has(p.id))
  return {...base,posts:[...base.posts,...additional].slice(0,24)}
 }catch{return base}
 finally{busy=false;nextAllowed=Date.now()+250}
}
