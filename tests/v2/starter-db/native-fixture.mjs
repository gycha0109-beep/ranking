import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {starterFixtureBatch} from '../../../scripts/v2-starter-catalog-seed.mjs'

const migration=readFileSync(new URL('../../../supabase/migrations/20261215081343_v2_starter_catalog.sql',import.meta.url),'utf8')
const name='rankingwiki-starter-test-'+randomUUID().slice(0,8)
function docker(args,options={}){
 const r=spawnSync('docker',args,{encoding:'utf8',timeout:90000,maxBuffer:8*1024*1024,...options})
 if(r.status!==0)throw Error(r.error?.message||String(r.stderr).slice(-1600)||'Docker command failed')
 return r.stdout.trim()
}
const sql=(text)=>docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:text})
let owned=false
try{
 const selectedHost=process.env.DOCKER_HOST||docker(['context','inspect','--format','{{.Endpoints.docker.Host}}'])
 assert(/^(unix|npipe):\/\//.test(selectedHost),'Fixture requires a local Docker socket')
 const container=docker(['run','--rm','-d','--network','none','--name',name,
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17.11'])
 owned=true
 assert(/^[a-f0-9]{64}$/.test(container))
 assert.equal(docker(['inspect','--format','{{.Id}} {{.Name}} {{.HostConfig.NetworkMode}}',name]),container+' /'+name+' none')
 let ready=false
 for(let i=0;i<40;i++){
  try{docker(['exec',name,'pg_isready','-h','127.0.0.1','-q']);ready=true;break}catch{}
  await new Promise(resolve=>setTimeout(resolve,500))
 }
 assert(ready,'The ephemeral PG17 fixture did not start')
 sql('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;\n'+migration)
 assert.equal(sql("SET ROLE anon; SELECT (public.v2_starter_get('RW001') IS NULL)::int;"),'1')
 const seed=starterFixtureBatch()
 sql('BEGIN;\n'+seed+'\nCOMMIT;')
 assert.equal(sql('SELECT count(*) FROM v2_starter.documents; SELECT count(*) FROM v2_starter.options;'),'600\n3704')
 sql('UPDATE v2_starter.read_gate SET enabled=true WHERE singleton;')
 const digestQuery=`SET ROLE anon;
 SELECT encode(sha256(convert_to(jsonb_agg(public.v2_starter_get(id) ORDER BY id)::text,'UTF8')),'hex') FROM v2_starter.documents;`
 const original=sql(digestQuery)
 assert(/^[a-f0-9]{64}$/.test(original))
 assert.equal(sql("SET ROLE anon; SELECT public.v2_starter_search('에도라스','영화','참여',0,24)->'items'->0->>'id';"),'RW009')
 assert.throws(()=>sql('SET ROLE authenticated; DELETE FROM v2_starter.documents;'),/permission denied/i)
 sql('BEGIN;\n'+seed+'\nCOMMIT;')
 assert.equal(sql(digestQuery),original,'an identical seed changed publicly readable data')
 console.log('PostgreSQL 17.11: 600 articles, 3,704 slots, bounded search, blocked writes, and identical replay.')
}finally{
 if(owned)docker(['stop','-t','1',name])
}
