import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? '')
const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
assert.equal(site.origin, 'https://rankingwiki.pages.dev')
assert.equal(db.origin, 'https://yjdubukqkcvkymabskzd.supabase.co')
assert.ok(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'public Supabase key required')
assert.ok(['preview','production'].includes(process.env.RW_DEPLOYMENT_ENV), 'explicit release mode required')
assert.equal(process.env.RW_CF_ARTICLE_SNAPSHOTS,'1')
assert.equal(process.env.RANKINGWIKI_V2_ENABLED,'1')
assert.equal(process.env.RW_V2_STARTER_DB_READS,'1')
if(process.env.RW_DEPLOYMENT_ENV==='preview') assert.equal(process.env.RW_CF_READ_ONLY_PREVIEW,'1')
else assert.equal(process.env.RW_CF_READ_ONLY_PREVIEW,'0')
const env = {...process.env}
// Build artifacts never require server-role credentials. Only the loopback renderer
// needs a value for the binding declaration; public captures use the public key.
delete env.SUPABASE_SERVICE_ROLE_KEY
delete env.SUPABASE_SECRET_KEY
delete env.RW_V2_ANALYTICS_SECRET
delete env.RW_V2_TOPIC_SCHEDULE_SECRET
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const capture = fileURLToPath(new URL('./capture-cloudflare-article-snapshots.mjs',import.meta.url))
const done = child => new Promise((resolve,reject)=>{
  child.once('error',reject); child.once('exit',(code,signal)=>code===0?resolve():reject(Error(`Child failed: ${code??signal}`)))
})
const run=(args,variables=env)=>spawn(process.execPath,args,{env:variables,stdio:'inherit',windowsHide:true})
if (process.env.RW_PAGES_REUSE_BUILD !== '1') await done(run([vite,'build']))
const port=57640, local=`http://127.0.0.1:${port}`
const renderEnv={...env,SUPABASE_SERVICE_ROLE_KEY:env.NEXT_PUBLIC_SUPABASE_ANON_KEY}
// Local renderer does not use these values to sign actual production traffic.
// Keep real signing secrets exclusively in the deployed Worker.
if(env.RW_V2_ANALYTICS_ENABLED==='1') renderEnv.RW_V2_ANALYTICS_SECRET=randomBytes(32).toString('hex')
if(env.RW_V2_TOPIC_SCHEDULE_ENABLED==='1') renderEnv.RW_V2_TOPIC_SCHEDULE_SECRET=randomBytes(32).toString('hex')
const renderer=run([fileURLToPath(new URL('./pages-render-local.mjs',import.meta.url)),'--serve'],renderEnv)
try{
  for(let i=0;i<100;i++){
    if(renderer.exitCode!==null)throw Error('Loopback renderer exited')
    try {if((await fetch(local+'/robots.txt',{signal:AbortSignal.timeout(1500)})).ok)break}catch{}
    if(i===99)throw Error('Loopback renderer did not become ready')
    await sleep(300)
  }
  await done(run([capture,...process.argv.slice(2)],{...env,RW_SNAPSHOT_RENDER_ORIGIN:local}))
}finally{
  if(renderer.exitCode===null&&renderer.signalCode===null){
    const ended=new Promise(resolve=>renderer.once('exit',resolve));renderer.kill();await ended
  }
}
console.log('Exact Worker output ready; deploy with cf deploy --prebuilt (never rebuild after capture).')
