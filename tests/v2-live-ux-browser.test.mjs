import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_UX_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.RW_UX_FIXTURE_ORIGIN||'http://127.0.0.1:57463'
assert.equal(new URL(base).hostname,'127.0.0.1','fixture only')
const browser=await chromium.launch({headless:true,...(process.env.RW_UX_CHROMIUM_PATH?{executablePath:process.env.RW_UX_CHROMIUM_PATH}:{})})
const context=await browser.newContext()
const posts=new Map(), proposals=[], requests=[], pageErrors=[]
let signedIn=false
const mockItem={id:randomUUID(),title:'Fixture canonical item',item_type:'fixture'}
const respond=(route,data,status=200)=>route.fulfill({status,json:{data}})
await context.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url())
 if(u.origin!==base)return route.abort()
 if(!u.pathname.startsWith('/api/v2/'))return route.continue()
 const endpoint=u.pathname.slice('/api/v2/'.length), method=req.method()
 requests.push({method,endpoint})
 if(endpoint==='auth/signin'){signedIn=true;return route.fulfill({status:200,json:{ok:true}})}
 if(endpoint==='me/identity')return signedIn?respond(route,{handle:'fixture-writer',display_name:'Fixture author'}):route.fulfill({status:401,json:{error:'UNAUTHORIZED'}})
 if(endpoint==='browse')return respond(route,{topics:[],posts:[]})
 if(endpoint==='items/suggest'){
   const q=u.searchParams.get('q')||''
   if(q==='fixture error')return route.fulfill({status:500,json:{error:'TEST'}})
   return respond(route,q.includes('canonical')?[mockItem]:[])
 }
 if(endpoint==='items/proposals'&&method==='POST'){
   const body=req.postDataJSON(),id=randomUUID();proposals.push({...body,id});return respond(route,id,201)
 }
 if(endpoint==='posts'&&method==='POST'){
   const id=randomUUID(),b=req.postDataJSON()
   posts.set(id,{id,slug:b.slug,title:'',criteria_text:'',body:'',entries:[],revision:0,requested_visibility:'public',lifecycle:'active',latest_decision:null})
   return respond(route,id,201)
 }
 if(endpoint==='posts'&&method==='GET')return respond(route,[...posts.values()].map(d=>({id:d.id,title:d.title,revision:d.revision,slug:d.slug,decision:d.latest_decision,lifecycle:d.lifecycle,visibility:'private',published_version_id:null})))
 const [,id,action]=endpoint.split('/')
 if(id&&posts.has(id)){
   const d=posts.get(id)
   if(action==='draft'&&method==='GET')return respond(route,d)
   if(action==='draft'&&method==='PUT'){
     assert.equal(req.headers()['if-match'],String(d.revision))
     const b=req.postDataJSON();Object.assign(d,b,{requested_visibility:b.visibility,revision:d.revision+1})
     return respond(route,d.revision)
   }
   if(action==='publish'&&method==='POST'){assert.equal(req.headers()['if-match'],String(d.revision));d.latest_decision='pending';return respond(route,{decision:'pending',version_id:randomUUID()})}
 }
 return respond(route,[])
})
const page=await context.newPage()
page.on('pageerror',error=>pageErrors.push(error.message))
const visible=async (locator)=>locator.waitFor({state:'visible',timeout:20000})
try{
 let response=await page.goto(base+'/v2/create');assert.equal(response.status(),200);assert.equal(response.headers()['x-rw-shell'],undefined)
 await visible(page.getByRole('link',{name:'로그인',exact:true}))
 await page.goto(base+'/v2/create-starter/rw198')
 const login=page.getByRole('link',{name:'로그인',exact:true});await visible(login)
 assert.equal(await login.getAttribute('href'),'/login?next=%2Fv2%2Fcreate-starter%2Frw198')
 await login.click();await page.waitForURL(u=>u.pathname==='/login'&&u.searchParams.get('next')==='/v2/create-starter/rw198')
 await page.locator('#email').fill('fixture@example.test')
 await page.locator('#password').fill('fixture-password-only')
 await page.locator('form:has(#email) button[type="submit"]').click()
 await page.waitForURL('**/v2/create-starter/rw198')
 await visible(page.getByLabel('제목',{exact:true}))
 for(const label of ['한국 음식','일본 음식']){
   await page.getByRole('button',{name:label,exact:true}).click()
   await visible(page.locator('.editorrow').filter({hasText:label}))
   assert.equal(await page.getByRole('button',{name:label+' · 추가됨',exact:true}).isEnabled(),false)
 }
 assert.equal(proposals.length,2)
 assert.ok(proposals.every(x=>x.discriminator==='starter:RW198'))
 assert.equal(await page.locator('.editorrow').count(),2)
 await page.getByLabel('항목 이름').fill('fixture nonexistent');await page.getByRole('button',{name:'검색',exact:true}).click()
 await visible(page.getByText('일치하는 등록 항목이 없습니다. 새 항목을 제안할 수 있습니다.',{exact:true}))
 await page.getByLabel('항목 이름').fill('fixture error');await page.getByRole('button',{name:'검색',exact:true}).click()
 await visible(page.getByText('검색에 실패했습니다. 다시 검색해 주세요.',{exact:true}))
 await page.getByLabel('항목 이름').fill('canonical');await page.getByLabel('항목 이름').press('Enter')
 await visible(page.getByRole('button',{name:'Fixture canonical item · fixture',exact:true}))
 assert.equal(posts.size,0,'Enter search must not publish')
 await page.getByRole('button',{name:'Fixture canonical item · fixture',exact:true}).click()
 await visible(page.locator('.editorrow').filter({hasText:mockItem.title}))
 await page.getByRole('button',{name:'위로',exact:true}).nth(1).click()
 assert.match(await page.locator('.editorrow').first().innerText(),/일본 음식/)
 await page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}).fill('Fixture initial publication')
 await page.getByRole('button',{name:'랭킹 발행하기',exact:true}).click()
 await page.waitForURL('**/v2/edit/*')
 const postPath=new URL(page.url()).pathname,id=postPath.split('/').at(-1)
 await visible(page.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}))
 assert.equal(posts.get(id).latest_decision,'pending')
 if(process.env.RW_UX_SCREENSHOT_DIR)await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/editor-pending.png',fullPage:true})
 await page.reload()
 await visible(page.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}))
 assert.equal(await page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}).inputValue(),'Fixture initial publication')
 await page.getByRole('link',{name:'내 랭킹에서 확인',exact:true}).click()
 await page.waitForURL('**/v2/mine')
 await visible(page.getByText('검수 대기',{exact:true}))
 await visible(page.getByText(posts.get(id).title,{exact:true}))
 if(process.env.RW_UX_SCREENSHOT_DIR)await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/mine-pending.png',fullPage:true})
 await page.locator('.draftrow').filter({hasText:posts.get(id).title}).getByRole('link',{name:'수정',exact:true}).click()
 await page.waitForURL('**'+postPath)
 await visible(page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}))
 await page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}).fill('Fixture edited draft')
 await page.getByRole('button',{name:'초안 저장',exact:true}).click()
 await visible(page.getByText('초안을 저장했습니다.',{exact:true}))
 await page.reload();await visible(page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}))
 assert.equal(await page.getByPlaceholder('순위에 담긴 나의 생각',{exact:true}).inputValue(),'Fixture edited draft')
 assert.equal(posts.get(id).entries.length,3);assert.equal(posts.get(id).entries[2].item_id,mockItem.id)
 for(const name of ['create','mine','discover','saved','recommended','following','taste','notifications']){
   response=await page.goto(base+'/v2/'+name);assert.equal(response.status(),200);assert.equal(response.headers()['x-rw-shell'],undefined)
   await visible(page.getByRole('main',{name:'랭킹위키 본문'}))
 }
 assert.equal(pageErrors.length,0,pageErrors.join('\n'))
 console.log('PASS actual local Chromium: guest return, fixture sign-in, starter selection, canonical search, empty/error, Enter, reordered rank, first publish, durable reload, my posts, edit and routes. API fixture only; no production mutations.')
}catch(error){console.error("fixture page",page.url(),pageErrors,await page.locator("body").innerText().catch(()=>"unavailable"));throw error}finally{await browser.close()}
