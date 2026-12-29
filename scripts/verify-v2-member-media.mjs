import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
const hooks=registerHooks({resolve(s,c,next){return s.startsWith('.')&&!/\.[cm]?[jt]sx?$/.test(s)&&c.parentURL?.includes('/src/lib/')?next(s+'.ts',c):next(s,c)}})
const {validateMemberWebP,canonicalizeMemberWebP,handleMemberMedia}=await import('../src/lib/v2/member-media.ts')
const fixtures=[
 'UklGRkIAAABXRUJQVlA4IDYAAAAQAwCdASogABgAPm0ylUekIyIhKAgAgA2JZQB2AACAoKAA/vAb3//V2J8KEE//rUyMfPuAAAA=',
 'UklGRmgAAABXRUJQVlA4WAoAAAAQAAAAHwAAFwAAQUxQSAoAAAABB1C8iAhERP8DVlA4IDgAAAAQAwCdASogABgAPm0ylUekIyIhKAgAgA2JZQB2AACArZgA/vgjb//V2J8KEE//rUIw5kn3mbAAAA==',
 'UklGRhwAAABXRUJQVlA4TBAAAAAvH8AFEAfQlqxW8QIR0f8A'
].map(x=>new Uint8Array(Buffer.from(x,'base64')))
for(const bytes of fixtures)assert.deepEqual(validateMemberWebP(bytes),{width:32,height:24})
const bytes=fixtures[0],id='00000000-0000-4000-8000-000000000001',url='https://ranking.example/api/v2/media'
const env={RANKINGWIKI_V2_ENABLED:'1',RW_V2_MEMBER_MEDIA:'1',NEXT_PUBLIC_SITE_URL:'https://ranking.example'}
const headers={'Content-Type':'image/webp',Origin:'https://ranking.example','Idempotency-Key':id}
let actor='writer',visible=false,stored=null,state='reserved',reservedHash=null,failCommit=false,allowedDelete=false,down=0
const ok=data=>({data,error:null})
const deps={
 actor:async()=>actor,visible:async()=>visible,
 reserve:async(owner,key,hash)=>{if(owner!=='writer'||key!==id||reservedHash&&reservedHash!==hash)return {error:{code:'23505'}};reservedHash=hash;return ok(state)},
 upload:async(_id,b)=>{if(stored)return{error:{message:'exists'}};stored=b;return{error:null}},
 download:async()=>{down++;return{data:stored?new Blob([stored],{type:'image/webp'}):null,error:stored?null:'missing'}},
 commit:async()=>{if(failCommit)return{data:null,error:{code:'internal'}};state='ready';return ok(true)},
 removeBegin:async()=>ok(allowedDelete),remove:async()=>{stored=null;return{error:null}},removeFinish:async()=>ok(true),cookies:r=>r
}
const upload=(body=bytes,h=headers,e=env)=>handleMemberMedia(new Request(url,{method:'POST',body,headers:h}),e,deps)
actor=null;assert.equal((await upload()).status,401);actor='writer'
assert.equal((await upload(bytes,{...headers,Origin:'https://elsewhere.invalid'})).status,403)
assert.equal((await upload(bytes,{...headers,'Content-Type':'image/svg+xml'})).status,415)
assert.equal((await upload(new TextEncoder().encode('<svg></svg>'))).status,422)
assert.equal((await upload(new Uint8Array([...bytes,0]))).status,422)
assert.equal((await upload(new Uint8Array(1048577))).status,413)
const badDimension=bytes.slice();badDimension[26]=255;badDimension[27]=63;assert.equal((await upload(badDimension)).status,422)
assert.equal((await upload(bytes,headers,{...env,RW_CF_READ_ONLY_PREVIEW:'1'})).status,404)
failCommit=true;assert.equal((await upload()).status,503);assert.equal(state,'reserved');failCommit=false
let r=await upload();assert.equal(r.status,201);assert.deepEqual(await r.json(),{data:{id}})
assert.equal((await upload()).status,201);assert.equal((await upload(fixtures[1])).status,409)
const get=()=>handleMemberMedia(new Request(url+'/'+id),env,deps)
const n=down;r=await get();assert.equal(r.status,404);assert.equal(down,n)
visible=true;r=await get();assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/webp');assert.match(r.headers.get('Cache-Control'),/no-store/);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes)
visible=false;assert.equal((await get()).status,404)
const remove=()=>handleMemberMedia(new Request(url+'/'+id,{method:'DELETE',headers:{Origin:'https://ranking.example'}}),env,deps)
assert.equal((await remove()).status,409);allowedDelete=true;assert.equal((await remove()).status,200);assert.equal(stored,null)
const {parseV2Operation}=await import('../src/lib/v2/api-dispatch.ts')
const post='00000000-0000-4000-8000-000000000010'
const draft=new Request('https://ranking.example/api/v2/posts/'+post+'/draft',{method:'PUT',headers:{Origin:'https://ranking.example','Content-Type':'application/json','If-Match':'0'},body:JSON.stringify({title:'New',criteria_text:'Test',body:'',locale:'ko-KR',visibility:'private',cover_image_id:id,category_hint:'food',entries:[{item_id:post,label:'A',image_id:id}]})})
const op=await parseV2Operation(draft,['posts',post,'draft'],env)
assert.equal(op.name,'v2_save_draft_media');assert.equal(op.args.p_cover_image_id,id);assert.deepEqual(op.args.p_image_ids,[id]);assert.equal(op.args.p_category_hint,'food');assert.equal(op.args.p_entries[0].image_id,undefined)
// Real Chromium Canvas toBlob WebP generated from the synthetic 480x300 QA PNG.
const chromeImage=new Uint8Array(readFileSync(new URL('../tests/v2/fixtures/chromium-canvas-profile.webp',import.meta.url)))
assert.throws(()=>validateMemberWebP(chromeImage),/INVALID_IMAGE/)
const canonical=canonicalizeMemberWebP(chromeImage)
assert.deepEqual(validateMemberWebP(canonical),{width:480,height:300})
assert.equal(chromeImage.length-canonical.length,464)
assert.equal(canonical[20]&0x20,0)
assert.deepEqual(canonicalizeMemberWebP(canonical),canonical)
const malformed=chromeImage.slice();malformed[38+36]=0
assert.throws(()=>canonicalizeMemberWebP(malformed),/INVALID_IMAGE/)
const forbidden=chromeImage.slice();forbidden[20]|=0x08
assert.throws(()=>canonicalizeMemberWebP(forbidden),/INVALID_IMAGE/)
const extra=new Uint8Array(chromeImage.length+10);extra.set(chromeImage);extra.set([69,88,73,70,2,0,0,0,1,1],chromeImage.length)
new DataView(extra.buffer).setUint32(4,extra.length-8,true)
assert.throws(()=>validateMemberWebP(canonicalizeMemberWebP(extra)),/INVALID_IMAGE/)
actor='writer';state='reserved';stored=null;reservedHash=null
const chromeUpload=await upload(chromeImage)
assert.equal(chromeUpload.status,201);assert.deepEqual(stored,canonical)
assert.equal((await upload(chromeImage)).status,201)
const {runMediaCleanupBatch,maybeRunScheduledMediaCleanup}=await import('../src/lib/v2/member-media-cleanup.ts')
const cleanupCalls=[]
const cleanRpc=async(name,args)=>{cleanupCalls.push(name);if(name==='v2_media_cleanup_claim'){assert.equal(args.p_limit,1);return {media:[id],gc:[]}}assert.equal(name,'v2_media_cleanup_finish');assert.deepEqual(args,{p_id:id,p_account_gc:false});return true}
let cleanup=await runMediaCleanupBatch(cleanRpc,async key=>key===id,Date.now()+10000)
assert.deepEqual(cleanup,{claimed:1,removed:1,failed:0});assert.deepEqual(cleanupCalls,['v2_media_cleanup_claim','v2_media_cleanup_finish'])
cleanupCalls.length=0;cleanup=await runMediaCleanupBatch(cleanRpc,async()=>false,Date.now()+10000);assert.deepEqual(cleanup,{claimed:1,removed:0,failed:1});assert.deepEqual(cleanupCalls,['v2_media_cleanup_claim'])
assert.equal(await maybeRunScheduledMediaCleanup({RW_V2_MEMBER_MEDIA:'0'},cleanRpc,3600,Date.now()+10000),undefined)
assert.equal(await maybeRunScheduledMediaCleanup({RW_V2_MEMBER_MEDIA:'1'},cleanRpc,4201,Date.now()+10000),undefined)
assert.equal(await maybeRunScheduledMediaCleanup({RW_V2_MEMBER_MEDIA:'1'},cleanRpc,3600,Date.now()+100),undefined)
const quotaDeps=code=>({...deps,reserve:async()=>({data:null,error:{code}})})
for(const [code,error] of [['P1001','MEDIA_USER_QUOTA'],['P1002','MEDIA_STORAGE_QUOTA']]){
 const response=await handleMemberMedia(new Request(url,{method:'POST',body:bytes,headers}),env,quotaDeps(code))
 assert.equal(response.status,413);assert.deepEqual(await response.json(),{error})
}

console.log('PASS real RGB/alpha/lossless WebP, wrong MIME/magic/length/dimension, size, auth/origin, no-read-before-authorized, immutable idempotent retry, private proxy headers, guarded cleanup, draft media contract')
hooks.deregister()
