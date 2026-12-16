import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const source = readFileSync(new URL('../src/lib/v2/aggregate-core.ts', import.meta.url), 'utf8')
const { aggregate } = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText).toString('base64'))
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hash = /^[a-f0-9]{64}$/
const quote = v => "'" + String(v).replaceAll("'", "''") + "'"

function fixtureRpc(container) {
  if (!/^supabase_db_rankingwiki-v2-replay-[a-f0-9]{10}$/.test(container)) throw Error('not disposable fixture')
  const identity = JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0]
  if (identity.Name !== '/'+container || !identity.State.Running) throw Error('invalid fixture')
  return async (name,args) => {
    let sql
    switch(name) {
      case 'v2_pending_topics': sql = 'select coalesce(jsonb_agg(t),\'[]\'::jsonb) from public.v2_pending_topics('+Number(args.p_limit)+') t'; break
      case 'v2_get_topic_work': sql = 'select coalesce(public.v2_get_topic_work('+quote(args.p_topic)+'::uuid),\'null\'::jsonb)'; break
      case 'v2_commit_topic_snapshot': sql = 'select to_jsonb(public.v2_commit_topic_snapshot('+quote(args.p_topic)+'::uuid,'+quote(args.p_input_hash)+','+quote(JSON.stringify(args.p_result))+'::jsonb))'; break
      default: throw Error('unexpected rpc')
    }
    return JSON.parse(execFileSync('docker',['exec','-i',container,'psql','-U','postgres','-d','postgres','-Atq','-v','ON_ERROR_STOP=1'],{
      input:"set role service_role; set standard_conforming_strings=on; "+sql+";", encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['pipe','pipe','pipe']
    }).trim())
  }
}
function httpRpc() {
  if(process.env.RW_V2_TOPIC_WORKER_ENABLED!=='1')throw Error('worker disabled')
  const url=new URL(process.env.RW_V2_SUPABASE_URL??'')
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||
     (url.protocol!=='https:' && !(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw Error('invalid URL')
  const key=process.env.RW_V2_SERVICE_ROLE_KEY
  if(!key)throw Error('missing worker key')
  return async (name,args)=>{
    const response=await fetch(new URL('/rest/v1/rpc/'+name,url),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(20000)})
    if(!response.ok)throw Error('rpc failure '+response.status)
    return response.json()
  }
}
export async function runTopicWorker(rpc,limit) {
  const topics=await rpc('v2_pending_topics',{p_limit:limit})
  if(!Array.isArray(topics)||topics.length>limit||topics.some(t=>!uuid.test(t)))throw Error('invalid topic list')
  const stats={pending:topics.length,completed:0,stale:0,failed:0}
  for(const topic of topics) {
    try {
      const work=await rpc('v2_get_topic_work',{p_topic:topic})
      if(!work){stats.stale++;continue}
      if(work.topicId!==topic||!hash.test(work.inputHash)||!Array.isArray(work.members))throw Error('invalid work')
      // Inputs are authoritative server rows; never use client/model approval flags.
      const members=work.members
      if(members.length>10000||members.some(m=>!uuid.test(m.postId)||!uuid.test(m.versionId)||!uuid.test(m.authorId)||typeof m.selected!=='boolean'||!Array.isArray(m.itemIds)||m.itemIds.some(i=>!uuid.test(i))))throw Error('invalid members')
      const result=aggregate(members.filter(m=>m.selected).map(m=>({authorId:m.authorId,versionId:m.versionId,itemIds:m.itemIds})))
      const accepted=await rpc('v2_commit_topic_snapshot',{p_topic:topic,p_input_hash:work.inputHash,p_result:result})
      if(accepted===true)stats.completed++;else stats.stale++
    }catch{stats.failed++}
  }
  return stats
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) try {
  const args=process.argv.slice(2)
  const container=args[0]==='--fixture-container'?args[1]:null
  if(args.length && (!container||args.length!==2))throw Error('invalid arguments')
  const stats=await runTopicWorker(container?fixtureRpc(container):httpRpc(),20)
  console.log(JSON.stringify(stats))
  if(stats.failed)process.exitCode=1
}catch{console.error('topic worker failed');process.exitCode=1}
