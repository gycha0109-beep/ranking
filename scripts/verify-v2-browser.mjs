// Actual browser/Auth/PostgREST test. Only loopback, synthetic disposable project.
import { createRequire } from 'node:module'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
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
const reviewerEmail='ui-reviewer-'+randomUUID().slice(0,8)+'@example.com'
async function user(email){const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:'UI fixture'}});if(error||!data.user)throw Error('fixture account creation failed');return data.user.id}
await user(authorEmail)
const moderator=await user(reviewerEmail)
if(!/^[a-f0-9-]{36}$/.test(moderator))throw Error('invalid fixture user')
execFileSync('docker',['exec',container,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"INSERT INTO public.user_roles(user_id,role) VALUES('"+moderator+"','moderator')"],{stdio:'ignore'})
const browser=await chromium.launch({headless:true,...(process.env.RW_CHROME_PATH?{executablePath:process.env.RW_CHROME_PATH}:{})})
const seen=[]
const discoveryOnly=process.argv.includes('--discovery-only')
const communityOnly=process.argv.includes('--community-only')
const writerHandle='ui-writer-'+randomUUID().slice(0,8)
async function check(label,fn){await fn();seen.push(label);console.log('PASS '+label)}
async function login(page,email,next){await page.goto(base+'/login?next='+encodeURIComponent(next));await page.locator('#email').fill(email);await page.locator('#password').fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();await page.waitForURL('**'+next,{timeout:45000})}
async function json(page,endpoint){const r=await page.request.get(base+'/api/v2/'+endpoint);assert.equal(r.status(),200);return (await r.json()).data}
try{
 const visitor=await browser.newContext({viewport:{width:1440,height:900}})
 const p=await visitor.newPage()
 if(!communityOnly&&!discoveryOnly) {
 await check('public home and actual topic preview',async()=>{await p.goto(base+'/v2');await p.getByRole('heading',{name:'세상의 취향을 발견하세요.'}).waitFor();await p.getByText('RPG game · overall preference',{exact:false}).first().waitFor();assert.equal(await p.locator('.rwv2').count(),1);assert.equal(await p.locator('.rw-legacy-header').isVisible(),false);const b=await json(p,'browse');assert.equal(b.posts.length,4);assert.equal(b.topics.length,2)})
 const data=await json(p,'browse')
 const topic=data.topics.find(x=>x.question.intent==='overall preference')
 await check('topic and current ranking labels',async()=>{await p.goto(base+'/v2/topic/'+topic.id);await p.getByRole('heading',{name:'통합 순위',exact:true}).waitFor();await p.getByText('Game A',{exact:true}).first().waitFor();await p.getByText('Game B',{exact:true}).first().waitFor();await p.getByRole('button',{name:'관련 랭킹',exact:true}).click();await p.getByText('rpg game · story',{exact:true}).first().waitFor()})
 await check('mobile navigation and no horizontal overflow',async()=>{await p.setViewportSize({width:390,height:844});await p.goto(base+'/v2');await p.locator('.mobilebar').waitFor({state:'visible'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2))})
 await check('public search',async()=>{await p.locator('.rwv2 input[aria-label="랭킹 검색"]').fill('RPG');await p.locator('.rwv2 input[aria-label="랭킹 검색"]').press('Enter');await p.getByRole('heading',{name:'“RPG” 검색 결과'}).waitFor()})
 }
 const context=await browser.newContext({viewport:{width:1440,height:900}})
 const a=await context.newPage()
 await check('actual login and author handle',async()=>{await login(a,authorEmail,'/v2/mine');await a.getByLabel('작성자 이름').fill(writerHandle);await a.getByRole('button',{name:'설정',exact:true}).click();await a.getByText('@'+writerHandle,{exact:true}).waitFor()})
 const reviewer=await browser.newContext({viewport:{width:1440,height:900}})
 const m=await reviewer.newPage()
 if(!communityOnly&&!discoveryOnly) {
 await check('editor selects canonical items, reorders and stores draft',async()=>{await a.goto(base+'/v2/create');await a.getByLabel('제목',{exact:true}).fill('UI fixture RPG');await a.getByLabel('평가 기준',{exact:true}).fill('Overall personal preference');await a.getByLabel('항목 이름').fill('Game');await a.getByRole('button',{name:'검색',exact:true}).click();await a.getByRole('button',{name:/Game A ·/}).click();await a.getByLabel('항목 이름').fill('Game');await a.getByRole('button',{name:'검색',exact:true}).click();await a.getByRole('button',{name:/Game B ·/}).click();await a.getByRole('button',{name:'위로',exact:true}).nth(1).click();await a.getByRole('button',{name:'초안 저장',exact:true}).click();await a.waitForURL('**/v2/edit/*');await a.reload();await a.getByLabel('제목',{exact:true}).waitFor();assert.equal(await a.getByLabel('제목',{exact:true}).inputValue(),'UI fixture RPG');assert.ok((await a.locator('.editorrow').first().innerText()).includes('Game B'))})
 const postId=a.url().split('/').at(-1)
 await check('publish requested and private until reviewed',async()=>{await a.getByRole('button',{name:'랭킹 발행하기',exact:true}).click();await a.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}).waitFor();const d=await json(a,'posts/'+postId+'/draft');assert.equal(d.latest_decision,'pending');const b=await json(p,'browse');assert.ok(!b.posts.some(x=>x.id===postId))})
 await check('moderator approval through existing permission system',async()=>{await login(m,reviewerEmail,'/v2/review');const row=m.locator('.draftrow').filter({hasText:'UI fixture RPG'});await row.getByRole('button',{name:'검수',exact:true}).click();await m.getByRole('button',{name:'공개 승인',exact:true}).click();await m.getByText('공개 승인했습니다. 평가 질문 검수로 이동할 수 있습니다.',{exact:true}).waitFor()})
 let published
 await check('public article and personal blog',async()=>{const b=await json(p,'browse');published=b.posts.find(x=>x.id===postId);assert.ok(published);await p.goto(base+'/v2/post/'+published.handle+'/'+published.slug);await p.getByRole('heading',{name:'UI fixture RPG',exact:true}).waitFor();assert.ok((await p.locator('.rankrow').first().innerText()).includes('Game B'));await p.goto(base+'/v2/profile/'+writerHandle);await p.getByRole('link',{name:'UI fixture RPG',exact:true}).waitFor()})
 await check('fork creates independent draft',async()=>{await a.goto(base+'/v2/post/author-a/games');await a.getByRole('button',{name:/내 순위로 다시 만들기/}).click();await a.waitForURL('**/v2/edit/*');await a.getByLabel('제목',{exact:true}).waitFor();assert.equal(await a.getByLabel('제목',{exact:true}).inputValue(),'Favorite RPG games');assert.notEqual(a.url().split('/').at(-1),postId)})
 await check('hide removes published content immediately',async()=>{await a.goto(base+'/v2/edit/'+postId);await a.getByRole('button',{name:'게시글 숨기기',exact:true}).waitFor();a.once('dialog',d=>d.accept());await a.getByRole('button',{name:'게시글 숨기기',exact:true}).click();await a.getByText('숨김 상태입니다.',{exact:true}).waitFor();const b=await json(p,'browse');assert.ok(!b.posts.some(x=>x.id===postId))})
 }else if(!discoveryOnly){await login(m,reviewerEmail,'/v2/review')}
 if(!discoveryOnly){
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
 if(!communityOnly){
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
 console.log('BROWSER_AUTH_UI_PASS='+seen.length)
}finally{await browser.close()}
