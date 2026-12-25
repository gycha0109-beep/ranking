import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createPublicRpcClient} from '../src/lib/supabase/public-rpc.ts'

const seen=[]
const fixture=createServer(async(req,res)=>{
 let text=''; for await(const chunk of req)text+=chunk
 seen.push({url:req.url,method:req.method,headers:req.headers,body:JSON.parse(text)})
 res.setHeader('content-type','application/json')
 if(req.url==='/rest/v1/rpc/v2_starter_get'){
   res.statusCode=404; res.end(JSON.stringify({message:'Not found',code:'P0002',details:null,hint:null}))
 } else res.end(JSON.stringify({posts:[],topics:[]}))
})
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve))
try{
 process.env.NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:'+fixture.address().port
 process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='local-anon-fixture'
 process.env.SUPABASE_SERVICE_ROLE_KEY='must-not-be-sent'
 const result=await createPublicRpcClient().rpc('v2_browse',{p_query:'test'})
 assert.deepEqual(result.data,{posts:[],topics:[]})
 assert.equal(result.error,null)
 const error=await createPublicRpcClient().rpc('v2_starter_get',{p_id:'RW999'})
 assert.equal(error.error.code,'P0002')
 assert.deepEqual(seen.map(x=>x.url),['/rest/v1/rpc/v2_browse','/rest/v1/rpc/v2_starter_get'])
 for(const r of seen){
   assert.equal(r.method,'POST');assert.equal(r.headers.apikey,'local-anon-fixture')
   assert.equal(r.headers.authorization,'Bearer local-anon-fixture')
   assert.equal(r.headers.cookie,undefined)
   assert.match(r.headers['content-type'],/application\/json/)
   assert.doesNotMatch(JSON.stringify(r),/must-not-be-sent/)
 }
 assert.deepEqual(seen[0].body,{p_query:'test'})
 console.log('Public RPC preserves anonymous keys, RPC arguments and DB errors without auth or service role')
}finally{await new Promise(resolve=>fixture.close(resolve))}
