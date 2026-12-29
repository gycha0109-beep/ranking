// Actual browser/Auth/PostgREST test. Only loopback, synthetic disposable project.
import { createRequire } from 'node:module'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readStarterSeed, starterFixtureBatch } from './v2-starter-catalog-seed.mjs'
const base='http://127.0.0.1:3047'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL
const container=process.env.RW_UI_FIXTURE_CONTAINER
if(url!=='http://127.0.0.1:55421'||!/^supabase_db_rankingwiki-v2-replay-[a-f0-9]{10}$/.test(container??''))throw Error('local fixture required')
const identity=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0]
if(identity.Name!=='/'+container||!identity.State.Running)throw Error('wrong fixture')
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_PLAYWRIGHT_MODULE)
const admin=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const password='Fixture-'+randomUUID()+'!'
const authorEmail='ui-writer-'+randomUUID().slice(0,8)+'@example.com'
const twinEmail='ui-twin-'+randomUUID().slice(0,8)+'@example.com'
const publicName='랭킹 한글 작성자 '+randomUUID().slice(0,8)
const twinName='랭킹 한글 회원 '+randomUUID().slice(0,8)
const reviewerEmail='ui-reviewer-'+randomUUID().slice(0,8)+'@example.com'
async function user(email){const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:email===reviewerEmail?'UI fixture '+randomUUID().slice(0,8):email===twinEmail?twinName:publicName,rankingwiki_signup:'v2'}});if(error||!data.user)throw Error('fixture account creation failed');return data.user.id}
await user(authorEmail)
await user(twinEmail)
const moderator=await user(reviewerEmail)
if(!/^[a-f0-9-]{36}$/.test(moderator))throw Error('invalid fixture user')
execFileSync('docker',['exec',container,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"INSERT INTO public.user_roles(user_id,role) VALUES('"+moderator+"','moderator')"],{stdio:'ignore'})
const browser=await chromium.launch({headless:true,...(process.env.RW_CHROME_PATH?{executablePath:process.env.RW_CHROME_PATH}:{})})
const seen=[]
const starterBrowser=process.env.RW_V2_STARTER_PREVIEW==='1'&&process.env.RW_V2_STARTER_DB_READS==='1'
let starterSample
if(starterBrowser){
  const records=readStarterSeed()
  starterSample=records.find(row=>row.id==='RW001')
  const citizenSample=records.find(row=>row.id==='RW009'&&row.type==='참여')
  assert.ok(starterSample&&citizenSample)
  // The named disposable, loopback-only test container was checked above.
  execFileSync('docker',['exec','-i',container,'psql','-X','-q','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{
    input:'BEGIN;\n'+starterFixtureBatch([starterSample,citizenSample])+'\nUPDATE v2_starter.read_gate SET enabled=true WHERE singleton;\nCOMMIT;\n',stdio:['pipe','ignore','pipe']
  })
}
const discoveryOnly=process.argv.includes('--discovery-only')
const safetyOnly=process.argv.includes('--safety-only')
const communityOnly=process.argv.includes('--community-only')
let writerHandle=''
async function check(label,fn){await fn();seen.push(label);console.log('PASS '+label)}
async function login(page,email,next){await page.goto(base+'/login?next='+encodeURIComponent(next));await page.locator('#email').fill(email);await page.locator('#password').fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();await page.waitForURL('**'+next,{timeout:45000})}
async function json(page,endpoint){const r=await page.request.get(base+'/api/v2/'+endpoint);assert.equal(r.status(),200);return (await r.json()).data}
try{
 const visitor=await browser.newContext({viewport:{width:1440,height:900}})
 const p=await visitor.newPage()
 if(!communityOnly&&!discoveryOnly&&!safetyOnly) {
 await check('public home and actual topic preview',async()=>{await p.goto(base+'/v2');await p.getByRole('heading',{name:'세상의 취향을 발견하세요.'}).waitFor();await p.getByText('RPG game · overall preference',{exact:false}).first().waitFor();assert.equal(await p.locator('.rwv2').count(),1);assert.equal(await p.locator('.rw-legacy-header').isVisible(),false);const b=await json(p,'browse');assert.equal(b.posts.length,4);assert.equal(b.topics.length,2);await p.locator('.brand img').waitFor();assert.ok((await p.locator('.brand img').getAttribute('src')).includes('rankingwiki-v2-mark.svg'));await p.locator('.hero-covers .visualcover').first().waitFor();await p.locator('.debate .choicebar').waitFor();assert.equal(await p.locator('.debate .duel .visualcover').count(),2);assert.equal(await p.locator('.feed-grid .compact-post').count(),4);const visuals=await json(p,'home-visuals?versions='+b.posts.map(x=>x.version_id).join(',')+'&topics='+b.topics.map(x=>x.id).join(','));assert.equal(Object.keys(visuals.posts).length,4);assert.ok(Object.values(visuals.topics).some(x=>x.first_choice_total===3&&x.choices.length===2));assert.equal((await p.request.get(base+'/api/v2/home-visuals?versions=not-a-uuid')).status(),422)})
 const data=await json(p,'browse')
 const topic=data.topics.find(x=>x.question.intent==='overall preference')
 await check('topic and current ranking labels',async()=>{await p.goto(base+'/v2/topic/'+topic.id);await p.getByRole('heading',{name:'통합 순위',exact:true}).waitFor();await p.getByText('Game A',{exact:true}).first().waitFor();await p.getByText('Game B',{exact:true}).first().waitFor();await p.getByRole('button',{name:'관련 랭킹',exact:true}).click();await p.getByText('rpg game · story',{exact:true}).first().waitFor()})
 await check('mobile navigation and no horizontal overflow',async()=>{await p.setViewportSize({width:390,height:844});await p.goto(base+'/v2');await p.locator('.mobilebar').waitFor({state:'visible'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2))})
 await check('public search',async()=>{await p.locator('.rwv2 input[aria-label="랭킹 검색"]').fill('RPG');await p.locator('.rwv2 input[aria-label="랭킹 검색"]').press('Enter');await p.getByRole('heading',{name:'“RPG” 검색 결과'}).waitFor()})
 }
 await check('concurrent equivalent nicknames admit only one new account',async()=>{
   const suffix=randomUUID().slice(0,8)
   const names=['중복 QA '+suffix,' 중복 ｑａ '+suffix+' ']
   const result=await Promise.all(names.map((display_name,i)=>admin.auth.admin.createUser({
     email:'nick-race-'+suffix+'-'+i+'@ranking.invalid',password,email_confirm:true,
     user_metadata:{display_name,rankingwiki_signup:'v2'},
   })))
   assert.equal(result.filter(x=>!x.error&&x.data.user).length,1)
   const taken=await admin.rpc('v2_signup_nickname_taken',{p_name:names[1]})
   assert.ifError(taken.error);assert.equal(taken.data,true)
   const duplicateContext=await browser.newContext()
   try{
     const d=await duplicateContext.newPage()
     await d.goto(base+'/login?next=%2Fv2%2Fmine')
     await d.getByRole('button',{name:'회원가입',exact:true}).click()
     await d.locator('#display-name').fill(names[1])
     await d.locator('#email').fill('nick-duplicate-'+suffix+'@example.com')
     await d.locator('#password').fill(password)
     await d.locator('form:has(#email) button[type="submit"]').click()
     await d.getByRole('alert').getByText(/이미 사용 중인 닉네임/).waitFor()
   }finally{await duplicateContext.close()}
 })
 const context=await browser.newContext({viewport:{width:1440,height:900}})
 const a=await context.newPage()
 await check('confirmed member writes without a second author name',async()=>{
   await login(a,authorEmail,'/v2/mine')
   await a.getByText(publicName,{exact:true}).first().waitFor()
   assert.equal(await a.getByLabel('작성자 이름',{exact:true}).count(),0)
   const newIdentity=await json(a,'me/identity');assert.equal(newIdentity.handle,null);assert.equal(newIdentity.display_name,publicName);assert.match(newIdentity.recovery_key,/^[a-f0-9]{64}$/)
   await a.goto(base+'/v2/create')
   await a.getByLabel('제목',{exact:true}).fill('First automatic draft')
   await a.getByRole('button',{name:'초안 저장',exact:true}).click()
   await a.waitForURL('**/v2/edit/*')
   const author=await json(a,'me/identity')
   assert.equal(author.display_name,publicName)
   assert.match(author.handle,/^rw-[a-f0-9]{27}$/)
   writerHandle=author.handle
 })
 const reviewer=await browser.newContext({viewport:{width:1440,height:900}})
 const m=await reviewer.newPage()
 if(!communityOnly&&!discoveryOnly&&!safetyOnly) {
 await check('editor selects canonical items, reorders and stores draft',async()=>{await a.goto(base+'/v2/create');await a.getByLabel('제목',{exact:true}).fill('UI fixture RPG');await a.getByLabel('평가 기준',{exact:true}).fill('Overall personal preference');await a.getByLabel('항목 이름').fill('Game');await a.getByRole('button',{name:'검색',exact:true}).click();await a.getByRole('button',{name:/Game A ·/}).click();await a.getByLabel('항목 이름').fill('Game');await a.getByRole('button',{name:'검색',exact:true}).click();await a.getByRole('button',{name:/Game B ·/}).click();await a.getByRole('button',{name:'위로',exact:true}).nth(1).click();await a.getByRole('button',{name:'초안 저장',exact:true}).click();await a.waitForURL('**/v2/edit/*');await a.reload();await a.getByLabel('제목',{exact:true}).waitFor();assert.equal(await a.getByLabel('제목',{exact:true}).inputValue(),'UI fixture RPG');assert.ok((await a.locator('.editorrow').first().innerText()).includes('Game B'))})
 const postId=a.url().split('/').at(-1)
 await check('publish requested and private until reviewed',async()=>{await a.getByRole('button',{name:'랭킹 발행하기',exact:true}).click();await a.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}).waitFor();const d=await json(a,'posts/'+postId+'/draft');assert.equal(d.latest_decision,'pending');const b=await json(p,'browse');assert.ok(!b.posts.some(x=>x.id===postId))})
 await check('moderator approval through existing permission system',async()=>{await login(m,reviewerEmail,'/v2/review');const row=m.locator('.draftrow').filter({hasText:'UI fixture RPG'});await row.getByRole('button',{name:'검수',exact:true}).click();await m.getByRole('button',{name:'공개 승인',exact:true}).click();await m.getByText('공개 승인했습니다. 평가 질문 검수로 이동할 수 있습니다.',{exact:true}).waitFor()})
 let published
 await check('public article and personal blog',async()=>{const b=await json(p,'browse');published=b.posts.find(x=>x.id===postId);assert.ok(published);await p.goto(base+'/v2/post/'+published.handle+'/'+published.slug);await p.getByRole('heading',{name:'UI fixture RPG',exact:true}).waitFor();assert.ok((await p.locator('.rankrow').first().innerText()).includes('Game B'));await p.goto(base+'/v2/profile/'+writerHandle);await p.getByRole('link',{name:'UI fixture RPG',exact:true}).waitFor()})
 await check('fork creates independent draft',async()=>{await a.goto(base+'/v2/post/author-a/games');await a.getByRole('button',{name:/내 순위로 다시 만들기/}).click();await a.waitForURL('**/v2/edit/*');await a.getByLabel('제목',{exact:true}).waitFor();assert.equal(await a.getByLabel('제목',{exact:true}).inputValue(),'Favorite RPG games');assert.notEqual(a.url().split('/').at(-1),postId)})
 await check('distinct signup names keep independent URLs and can fork and comment',async()=>{
   const extra=await browser.newContext()
   try{
     const t=await extra.newPage()
     await login(t,twinEmail,'/v2/mine')
     await t.getByText(twinName,{exact:true}).first().waitFor()
     assert.equal(await t.getByLabel('작성자 이름',{exact:true}).count(),0)
     assert.equal((await json(t,'me/identity')).handle,null)
     await t.goto(base+'/v2/post/author-a/games')
     await t.getByLabel('댓글 작성').fill('Two distinct author identities fixture')
     await t.getByRole('button',{name:'댓글 등록',exact:true}).click()
     await t.getByText('Two distinct author identities fixture',{exact:true}).waitFor()
     const twin=await json(t,'me/identity')
     assert.equal(twin.display_name,twinName)
     assert.match(twin.handle,/^rw-[a-f0-9]{27}$/)
     assert.notEqual(writerHandle,twin.handle)
     await t.getByRole('button',{name:/내 순위로 다시 만들기/}).click()
     await t.waitForURL('**/v2/edit/*')
     await t.getByLabel('제목',{exact:true}).fill('Duplicate display name fixture publication')
     await t.getByRole('button',{name:'랭킹 발행하기',exact:true}).click()
     await t.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}).waitFor()
     const twinPost=t.url().split('/').at(-1)
     await m.goto(base+'/v2/review')
     await m.locator('.draftrow').filter({hasText:'Duplicate display name fixture publication'}).getByRole('button',{name:'검수',exact:true}).click()
     await m.getByRole('button',{name:'공개 승인',exact:true}).click()
     await m.getByText('공개 승인했습니다. 평가 질문 검수로 이동할 수 있습니다.',{exact:true}).waitFor()
     for(const [h,label] of [[writerHandle,publicName],[twin.handle,twinName]]){
       await p.goto(base+'/v2/profile/'+h)
       await p.getByRole('heading',{name:label,exact:true}).waitFor()
     }
     const legacy=await json(p,'users/author-a/posts/games')
     assert.equal(legacy.handle,'author-a')
     assert.ok(!(await p.locator('body').innerText()).includes(twinEmail))
     await t.goto(base+'/v2/edit/'+twinPost)
     t.once('dialog',d=>d.accept())
     await t.getByRole('button',{name:'게시글 숨기기',exact:true}).click()
     await t.getByText('숨김 상태입니다.',{exact:true}).waitFor()
   } finally {await extra.close()}
 })
 await check('hide removes published content immediately',async()=>{await a.goto(base+'/v2/edit/'+postId);await a.getByRole('button',{name:'게시글 숨기기',exact:true}).waitFor();a.once('dialog',d=>d.accept());await a.getByRole('button',{name:'게시글 숨기기',exact:true}).click();await a.getByText('숨김 상태입니다.',{exact:true}).waitFor();const b=await json(p,'browse');assert.ok(!b.posts.some(x=>x.id===postId))})
 }else if(!discoveryOnly){await login(m,reviewerEmail,'/v2/review')}
 if(!discoveryOnly&&!safetyOnly){
 await check('follow and bookmark persist across page reload',async()=>{
   await a.goto(base+'/v2/post/author-a/games')
   await a.getByRole('button',{name:'＋ 팔로우',exact:true}).click()
   await a.getByRole('button',{name:'팔로잉',exact:true}).waitFor()
   await a.getByRole('button',{name:'♥ 추천 0',exact:true}).click()
   await a.getByRole('button',{name:'♥ 추천 1',exact:true}).waitFor()
   await a.getByRole('button',{name:'☆ 저장',exact:true}).click()
   await a.getByRole('button',{name:'★ 저장됨',exact:true}).waitFor()
   await a.reload()
   await a.getByRole('button',{name:'★ 저장됨',exact:true}).waitFor()
   await a.getByRole('button',{name:'팔로잉',exact:true}).waitFor()
   await a.goto(base+'/v2/saved')
   await a.getByRole('link',{name:'Favorite RPG games',exact:true}).waitFor()
   await a.goto(base+'/v2/following')
   await a.getByRole('link',{name:'RPG stories',exact:true}).waitFor()
   await a.goto(base+'/v2/recommended')
   await a.getByRole('link',{name:'RPG stories',exact:true}).waitFor()
 })
 if(starterBrowser)await check('starter bookmark is private and persists across browser reload',async()=>{
   const endpoint='starter/rw001/bookmark'
   assert.equal((await p.request.get(base+'/api/v2/'+endpoint)).status(),401)
   await p.goto(base+'/v2/starter/rw001')
   await p.getByRole('link',{name:'저장하려면 로그인',exact:true}).waitFor()
   await a.goto(base+'/v2/starter/rw001')
   const save=a.getByRole('button',{name:'저장',exact:true})
   await save.click()
   await a.getByRole('button',{name:'저장됨',exact:true}).waitFor()
   await a.reload()
   await a.getByRole('button',{name:'저장됨',exact:true}).waitFor()
   assert.deepEqual(await json(m,endpoint),{saved:false})
   assert.deepEqual(await json(m,'starter/bookmarks'),{items:[],total:0})
   await a.setViewportSize({width:390,height:844})
   try{
     await a.goto(base+'/v2/saved')
     const section=a.getByRole('region',{name:'저장한 랭킹 콘텐츠'})
     await section.getByRole('link',{name:starterSample.title,exact:true}).click()
     await a.getByRole('button',{name:'저장됨',exact:true}).click()
     await a.getByRole('button',{name:'저장',exact:true}).waitFor()
     assert.deepEqual(await json(a,'starter/bookmarks'),{items:[],total:0})
   }finally{await a.setViewportSize({width:1440,height:900})}
 })
 if(starterBrowser)await check('starter recommendations count once and do not become ranking votes',async()=>{
   const state='starter/rw001/recommendation-state'
   const count='starter/rw001/recommendation'
   assert.equal(await json(p,count),0)
   assert.equal((await p.request.get(base+'/api/v2/'+state)).status(),401)
   const before=await json(p,'starter/rw001')
   await a.goto(base+'/v2/starter/rw001')
   await a.getByRole('button',{name:'추천 0',exact:true}).click()
   await a.getByRole('button',{name:'추천 1',exact:true}).waitFor()
   assert.equal(await a.getByRole('button',{name:'추천 1',exact:true}).getAttribute('aria-pressed'),'true')
   assert.deepEqual(await json(m,state),{recommended:false,count:1})
   assert.deepEqual(await json(p,'starter/rw001'),before)
   await a.reload()
   await a.getByRole('button',{name:'추천 1',exact:true}).click()
   await a.getByRole('button',{name:'추천 0',exact:true}).waitFor()
   assert.equal(await json(p,count),0)
 })
 if(starterBrowser)await check('starter comments are private until review and can be withdrawn',async()=>{
   const url=base+'/v2/starter/rw001'
   const section=(page)=>page.getByRole('region',{name:'콘텐츠 댓글'})
   const text='Browser starter fixture comment'
   await a.goto(url)
   await section(a).getByLabel('댓글 작성').fill(text)
   await section(a).getByRole('button',{name:'댓글 등록',exact:true}).click()
   await section(a).getByText('댓글을 등록했습니다. 검수 후 공개됩니다.',{exact:true}).waitFor()
   await p.goto(url)
   assert.deepEqual(await json(p,'starter/rw001/comments'),[])
   await m.goto(base+'/v2/review')
   await m.getByLabel('검수 사유',{exact:true}).fill('Starter comment fixture review')
   await m.locator('.commentrow').filter({hasText:text}).getByRole('button',{name:'댓글 승인',exact:true}).click()
   await m.getByText('검수 결과를 저장했습니다.',{exact:true}).waitFor()
   await p.reload()
   await section(p).getByText(text,{exact:true}).waitFor()
   await a.reload()
   await section(a).locator('.commentown').getByRole('button',{name:'삭제',exact:true}).click()
   await section(a).getByText('댓글을 삭제했습니다.',{exact:true}).waitFor()
   assert.deepEqual(await json(p,'starter/rw001/comments'),[])
 })
 if(starterBrowser)await check('verified starter topic links only after explicit author choice and moderator review',async()=>{
   const fixture='rw009'
   const endpoint='moderation/starter-topics/'+fixture
   const current='starter/'+fixture+'/citizen-topic'
   async function write(page,endpoint,method,data,extra={}){
    const r=await page.request.fetch(base+'/api/v2/'+endpoint,{method,headers:{Origin:base,...extra},...(data!==undefined?{data}:{})})
    assert.ok(r.ok(),endpoint+' HTTP '+r.status())
    return (await r.json()).data
   }
   assert.equal((await a.request.get(base+'/api/v2/'+endpoint)).status(),403)
   // Reuse the disposable story topic. A newly created topic remains pending for
   // a worker after its last member is hidden, which would pollute withdrawal tests.
   const existing=(await json(p,'browse')).topics.find(t=>t.question.intent==='story')
   assert.ok(existing,'seeded story topic missing')
   const initial=await json(p,'topics/'+existing.id)
   const slug='starter-topic-'+randomUUID()
   const post=await write(a,'posts','POST',{slug,starter_id:fixture},{'Idempotency-Key':slug})
   const rev=await write(a,'posts/'+post+'/draft','PUT',{title:'Starter topic synthetic ranking',criteria_text:'Fixture preference',locale:'ko-KR',visibility:'public',
    entries:[{item_id:'11111111-1111-4111-8111-111111111111',label:'Game A'},{item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'}]},{'If-Match':'0'})
   const v=await write(a,'posts/'+post+'/publish','POST',undefined,{'If-Match':String(rev)})
   await write(m,'moderation/publications/'+v.version_id,'PUT',{approve:true})
   const tid=await write(m,'moderation/questions/'+v.version_id,'PUT',{question:existing.question})
   assert.equal(tid,existing.id)
   assert.deepEqual(await json(m,endpoint),{linked:null,candidates:[]})
   await write(a,'topics/'+tid+'/contribution','PUT',{post_id:post})
   assert.deepEqual(await json(p,current),{topic:null})
   const before=await json(p,'topics/'+tid)
   await m.goto(base+'/v2/review')
   const box=m.getByRole('region',{name:'시민 통합 주제 연결 검수'})
   await box.getByLabel('참여 글 번호').fill(fixture)
   await box.getByRole('button',{name:'연결 후보 찾기'}).click()
   await box.getByLabel('검수할 통합 주제').selectOption(tid)
   await box.getByLabel('연결 검수 사유').fill('Synthetic matching question')
   await box.getByRole('button',{name:'연결 승인',exact:true}).click()
   await box.getByText('시민 통합 주제 연결을 승인했습니다.',{exact:true}).waitFor()
   await p.goto(base+'/v2/starter/'+fixture)
   const link=p.getByRole('link',{name:'시민 통합 주제 보기',exact:true})
   await link.waitFor()
   assert.equal(await link.getAttribute('href'),'/v2/topic/'+tid)
   assert.deepEqual(await json(p,'topics/'+tid),before)
   await link.click()
   const backlink=p.getByRole('region',{name:'이 주제로 이끈 참여 글'}).getByRole('link')
   await backlink.waitFor()
   assert.equal(await backlink.getAttribute('href'),'/v2/starter/'+fixture)
   await backlink.click()
   await link.waitFor()
   await write(a,'topics/'+tid+'/contribution','PUT',{post_id:null})
   await p.reload()
   await p.getByText('아직 연결된 시민 통합 순위가 없습니다.',{exact:true}).waitFor()
   assert.deepEqual(await json(p,'topics/'+tid+'/starter-sources'),[])
   await write(m,endpoint,'PUT',{decision:'unlink',topic_id:tid,reason:'Fixture cleanup'})
   await write(m,'moderation/questions/'+v.version_id+'/revoke','POST',{reason:'Remove browser fixture membership'})
   await write(a,'posts/'+post+'/hide','POST')
   assert.deepEqual(await json(p,'topics/'+tid),initial)
 })
 await check('comment approval and removal through browser',async()=>{
   await a.goto(base+'/v2/post/author-a/games')
   await a.getByLabel('댓글 작성').fill('Browser fixture comment')
   await a.getByRole('button',{name:'댓글 등록',exact:true}).click()
   await a.getByText('댓글을 등록했습니다. 검수 후 공개됩니다.',{exact:true}).waitFor()
   await m.goto(base+'/v2/review')
   await m.getByLabel('검수 사유',{exact:true}).fill('Browser fixture approval')
   const c=m.locator('.commentrow').filter({hasText:'Browser fixture comment'})
   await c.getByRole('button',{name:'댓글 승인',exact:true}).click()
   await m.getByText('검수 결과를 저장했습니다.',{exact:true}).waitFor()
   await p.goto(base+'/v2/post/author-a/games')
   await p.locator('.commentrow').filter({hasText:'Browser fixture comment'}).waitFor()
   await a.reload()
   await a.locator('.commentown').getByRole('button',{name:'삭제',exact:true}).click()
   await a.locator('.commentown').waitFor({state:'hidden'})
   await p.reload()
   await p.getByRole('heading',{name:'댓글 0',exact:true}).waitFor()
 })
 }
 if(!communityOnly&&!safetyOnly){
 await check('item detail, related posts and actual aggregate prefill',async()=>{
   const b=await json(p,'browse')
   const topic=b.topics.find(t=>t.question.intent==='overall preference')
   await p.goto(base+'/v2/topic/'+topic.id)
   await p.getByRole('link',{name:'Game A',exact:true}).click()
   await p.waitForURL('**/v2/item/*')
   await p.getByRole('heading',{name:'Game A',exact:true}).waitFor()
   await p.getByRole('heading',{name:'통합 순위에서의 위치',exact:true}).waitFor()
   await p.getByRole('link',{name:'Favorite RPG games',exact:true}).first().click()
   await p.getByRole('heading',{name:'함께 읽을 랭킹',exact:true}).waitFor()
   await p.getByRole('link',{name:'RPG stories',exact:true}).first().waitFor()
   await a.goto(base+'/v2/topic/'+topic.id)
   await a.getByRole('button',{name:/내 기준으로 순위 만들기/}).click()
   await a.waitForURL('**/v2/create-topic/*')
   await a.getByLabel('제목',{exact:true}).waitFor()
   assert.equal(await a.locator('.editorrow').count(),2)
   assert.ok((await a.locator('.editorrow').first().innerText()).includes('Game A'))
   await a.getByRole('button',{name:'위로',exact:true}).nth(1).click()
   assert.ok((await a.locator('.editorrow').first().innerText()).includes('Game B'))
   await a.getByRole('button',{name:'초안 저장',exact:true}).click()
   await a.waitForURL('**/v2/edit/*')
   await a.reload()
   await a.getByLabel('제목',{exact:true}).waitFor()
   assert.ok((await a.locator('.editorrow').first().innerText()).includes('Game B'))
 })
 await check('private taste record empty state',async()=>{
   await a.goto(base+'/v2/taste')
   await a.getByRole('heading',{name:'아직 취향 기록이 없습니다',exact:true}).waitFor()
   const r=await p.request.get(base+'/api/v2/me/taste')
   assert.equal(r.status(),401)
 })
 }
 // Assisted review and reports use the same actual browser cookies and disposable Auth/PostgREST.
 if(!communityOnly&&!discoveryOnly){
 await check('moderator resolves an actual proposed item in the browser',async()=>{
   const slug='proposal-'+randomUUID()
   async function write(page,endpoint,method,data,extra={}){
     const r=await page.request.fetch(base+'/api/v2/'+endpoint,{method,headers:{Origin:base,...extra},...(data!==undefined?{data}:{})})
     assert.ok(r.ok(),endpoint+' HTTP '+r.status());return (await r.json()).data
   }
   const q=await write(a,'items/proposals','POST',{label:'Browser Game A alias',type:'game',discriminator:'same edition'})
   const id=await write(a,'posts','POST',{slug},{'Idempotency-Key':slug})
   const rev=await write(a,'posts/'+id+'/draft','PUT',{title:'Browser alias fixture',criteria_text:'Personal preference',body:'',locale:'ko-KR',visibility:'public',entries:[{proposal_id:q,label:'Browser Game A alias'},{item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'}]},{'If-Match':'0'})
   const pub=await write(a,'posts/'+id+'/publish','POST',undefined,{'If-Match':String(rev)})
   assert.equal((await a.request.get(base+'/api/v2/moderation/item-proposals')).status(),403)
   assert.equal((await p.request.get(base+'/api/v2/moderation/item-proposals')).status(),401)
   await m.goto(base+'/v2/review')
   const row=m.locator('.commentrow').filter({has:m.getByRole('heading',{name:'Browser Game A alias',exact:true})})
   await row.getByLabel('기존 항목 검색').fill('Game A')
   await row.getByRole('button',{name:'검색',exact:true}).click()
   await row.getByRole('button',{name:'Game A (game)',exact:true}).click()
   await row.getByLabel('검수 근거').fill('Same canonical game and edition')
   m.once('dialog',d=>d.accept())
   await row.getByRole('button',{name:'동일 항목으로 연결',exact:true}).click()
   await row.waitFor({state:'detached'})
   assert.ok(!(await json(m,'moderation/item-proposals')).some(x=>x.id===q))
   assert.equal(await write(m,'moderation/publications/'+pub.version_id,'PUT',{approve:true}),'approved')
   const post=await json(p,'users/'+writerHandle+'/posts/'+slug)
   assert.equal(post.entries[0].item_id,'11111111-1111-4111-8111-111111111111')
   assert.equal(post.entries[0].unresolved,false)
   await write(a,'posts/'+id+'/hide','POST')
 })
 await check('AI suggestion loads only for owner and requires explicit missing conditions',async()=>{
   const {readFileSync}=await import('node:fs')
   const corpus=JSON.parse(readFileSync(new URL('../tests/v2/question-extraction-smoke.json',import.meta.url),'utf8'))
   const result=JSON.parse(readFileSync(new URL('../tests/v2/question-extraction-smoke-result.json',import.meta.url),'utf8'))
   const c=corpus.cases[0],s=result.suggestions[0]
   const slug='assisted-'+randomUUID()
   async function write(page,endpoint,method,data,extra={}){
     const r=await page.request.fetch(base+'/api/v2/'+endpoint,{method,headers:{Origin:base,...extra},...(data!==undefined?{data}:{})})
     assert.ok(r.ok(),endpoint+' HTTP '+r.status());return (await r.json()).data
   }
   const id=await write(a,'posts','POST',{slug},{'Idempotency-Key':slug})
   const rev=await write(a,'posts/'+id+'/draft','PUT',{title:c.title,criteria_text:c.criteria,body:'',locale:'ko-KR',visibility:'public',entries:[{item_id:'11111111-1111-4111-8111-111111111111',label:'Game A'},{item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'}]},{'If-Match':'0'})
   const published=await write(a,'posts/'+id+'/publish','POST',undefined,{'If-Match':String(rev)})
   const version=published.version_id
   assert.equal(await write(m,'moderation/publications/'+version,'PUT',{approve:true}),'approved')
   const provider='gemini-3.5-flash-lite@question-extract-v1'
   execFileSync('docker',['exec',container,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"UPDATE private.v2_author_question_policy SET enabled=true; UPDATE private.v2_question_providers SET enabled=true WHERE provider='"+provider+"';"],{stdio:'ignore'})
   const jobs=await admin.rpc('v2_question_sources',{p_provider:provider,p_limit:10})
   assert.ifError(jobs.error)
   const job=jobs.data.find(x=>x.version_id===version);assert.ok(job)
   const saved=await admin.rpc('v2_store_question_suggestion',{p_version:version,p_provider:provider,p_input_hash:job.input_hash,p_lease:job.lease_token,p_suggestion:s})
   assert.ifError(saved.error);assert.equal(saved.data,true)
   const anonymous=await p.request.get(base+'/api/v2/posts/'+version+'/question-suggestion');assert.equal(anonymous.status(),401)
   const forbidden=await m.request.get(base+'/api/v2/posts/'+version+'/question-suggestion');assert.equal(forbidden.status(),403)
   await a.goto(base+'/v2/post/'+writerHandle+'/'+slug)
   await a.getByRole('button',{name:'AI 분석 결과 불러오기',exact:true}).click()
   await a.getByText('AI 초안입니다. 원문 근거를 확인하고 잘못된 내용이나 비어 있는 조건을 직접 수정하세요.',{exact:true}).waitFor()
   assert.equal(await a.getByLabel('비교 대상',{exact:true}).inputValue(),s.question.subject)
   assert.equal(await a.getByLabel('예산·가격',{exact:true}).inputValue(),'')
   assert.equal(await a.getByRole('button',{name:'평가 질문 연결',exact:true}).isEnabled(),false)
   await a.getByRole('checkbox').check()
   assert.equal(await a.getByRole('button',{name:'평가 질문 연결',exact:true}).isEnabled(),false)
   await a.getByLabel('비교 대상',{exact:true}).fill('Corrected fixture')
   assert.equal(await a.getByRole('checkbox').isChecked(),false)
   await m.goto(base+'/v2/review')
   await m.getByRole('heading',{name:'평가 질문 검수 대기',exact:true}).waitFor()
   await m.getByText(version,{exact:true}).waitFor()
   const q=await json(m,'moderation/question-queue');assert.ok(q.some(x=>x.version_id===version&&x.has_suggestion))
   // Hide own unconfirmed test post to leave the topic fixture unchanged.
   await write(a,'posts/'+id+'/hide','POST')
 })
 await check('report submission and moderator dismissal via browser',async()=>{
   await a.goto(base+'/v2/post/author-a/games')
   await a.getByRole('button',{name:'게시글 신고',exact:true}).click()
   await a.getByLabel('신고 사유',{exact:true}).selectOption('spam')
   await a.getByLabel('상세 내용 (선택)',{exact:true}).fill('browser report fixture')
   await a.getByRole('button',{name:'신고 접수',exact:true}).click()
   await a.getByText('신고를 접수했습니다. 검수 결과에 따라 처리됩니다.',{exact:true}).waitFor()
   const denied=await a.request.get(base+'/api/v2/moderation/reports');assert.equal(denied.status(),403)
   await m.goto(base+'/v2/review')
   await m.getByLabel('신고 처리 근거',{exact:true}).fill('fixture dismissal')
   const row=m.locator('.commentrow').filter({hasText:'browser report fixture'})
   await row.getByRole('button',{name:'기각',exact:true}).click()
   await m.getByText('처리 결과를 저장했습니다.',{exact:true}).waitFor()
   assert.equal((await json(m,'moderation/reports')).length,0)
   await p.goto(base+'/v2/post/author-a/games')
   await p.getByRole('heading',{name:'Favorite RPG games',exact:true}).waitFor()
 })
 }

 await check('actual sign out clears browser authorization and allows login again',async()=>{
   await a.goto(base+'/v2/mine')
   await a.getByRole('button',{name:'로그아웃',exact:true}).click()
   await a.waitForURL(base+'/v2')
   assert.equal((await a.request.get(base+'/api/v2/me/handle')).status(),401)
   await a.goto(base+'/v2/mine')
   await a.getByRole('link',{name:'로그인',exact:true}).waitFor()
   await login(a,authorEmail,'/v2/mine')
   assert.equal(await json(a,'me/handle'),writerHandle)
 })
 console.log('BROWSER_AUTH_UI_PASS='+seen.length)
}finally{await browser.close()}
