import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_UX_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.RW_UX_FIXTURE_ORIGIN||'http://127.0.0.1:57463'
assert.equal(new URL(base).hostname,'127.0.0.1','fixture only')
const browser=await chromium.launch({headless:true,...(process.env.RW_UX_CHROMIUM_PATH?{executablePath:process.env.RW_UX_CHROMIUM_PATH}:{})})
const report=[];let currentPage

try{
 for(const width of [1280,390]){
  const mobile=width===390,context=await browser.newContext({viewport:{width,height:844},isMobile:mobile,hasTouch:mobile})
  const posts=new Map(),media=new Map(),proposals=[],requests=[]
  let signedIn=true,failUpload=false
  const canonical={id:randomUUID(),title:'등록된 후보',item_type:'fixture'}
  const response=(route,data,status=200)=>route.fulfill({status,json:{data}})
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url())
   if(u.origin!==base)return route.abort()
   if(!u.pathname.startsWith('/api/v2/'))return route.continue()
   const endpoint=u.pathname.slice('/api/v2/'.length),method=req.method()
   requests.push({method,endpoint})
   if(endpoint==='auth/signin'){signedIn=true;return route.fulfill({status:200,json:{ok:true}})}
   if(endpoint==='me/identity')return signedIn?response(route,{handle:'fixture-writer',display_name:'Fixture author',recovery_key:'a'.repeat(64)}):route.fulfill({status:401,json:{error:'UNAUTHORIZED'}})
   if(endpoint==='browse')return response(route,{topics:[],posts:[...posts.values()].filter(d=>d.latest_decision==='approved').map(d=>({...d,handle:'fixture-writer',cover_image_id:undefined}))})
   if(endpoint==='media-covers')return response(route,Object.fromEntries([...posts.values()].filter(d=>d.latest_decision==='approved'&&d.cover_image_id).map(d=>[d.version_id,d.cover_image_id])))
   if(endpoint==='moderation/publications'&&method==='GET')return response(route,[...posts.values()].filter(d=>d.latest_decision==='pending'&&d.cover_image_id).map(d=>({version_id:d.version_id,title:d.title,handle:'fixture-writer'})))
   if(endpoint.startsWith('moderation/publications/')){const d=[...posts.values()].find(d=>d.version_id===endpoint.split('/')[2]);assert.ok(d);if(method==='PUT'){assert.equal(req.postDataJSON().images_reviewed,true);d.latest_decision='approved';return response(route,true)}return response(route,d)}
   if(endpoint.startsWith('users/fixture-writer/posts/')){const d=[...posts.values()].find(d=>d.slug===endpoint.split('/')[3]&&d.latest_decision==='approved');return d?response(route,{...d,handle:'fixture-writer'}):route.fulfill({status:404,json:{error:'NOT_FOUND'}})}
   if(endpoint==='items/suggest')return response(route,(u.searchParams.get('q')||'').includes('등록')?[canonical]:[])
   if(endpoint==='items/proposals'&&method==='POST'){const body=req.postDataJSON(),id=randomUUID();proposals.push({...body,id});return response(route,id,201)}
   if(endpoint==='media'&&method==='POST'){
    const bytes=req.postDataBuffer();assert.ok(bytes?.length>20&&bytes.length<1024*1024);assert.equal(req.headers()['content-type'],'image/webp')
    assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP')
    const id=req.headers()['idempotency-key'];assert.match(id,/^[a-f0-9-]{36}$/);media.set(id,bytes);if(failUpload){failUpload=false;return route.fulfill({status:503,json:{error:'FIXTURE'}})}return response(route,{id},201)
   }
   if(endpoint.startsWith('media/')&&method==='DELETE'){media.delete(endpoint.split('/')[1]);return response(route,true)}
   if(endpoint.startsWith('media/')&&method==='GET'){const data=media.get(endpoint.split('/')[1]);return data?route.fulfill({status:200,contentType:'image/webp',body:data}):route.fulfill({status:404})}
   if(endpoint==='posts'&&method==='POST'){const id=randomUUID(),b=req.postDataJSON();posts.set(id,{id,slug:b.slug,title:'',criteria_text:'',body:'',entries:[],revision:0,requested_visibility:'public',lifecycle:'active',latest_decision:null});return response(route,id,201)}
   if(endpoint==='posts'&&method==='GET')return response(route,[...posts.values()].map(d=>({id:d.id,title:d.title,revision:d.revision,slug:d.slug,decision:d.latest_decision,lifecycle:d.lifecycle,visibility:'private',published_version_id:null})))
   const [,id,action]=endpoint.split('/')
   if(id&&posts.has(id)){
    const d=posts.get(id)
    if(action==='draft'&&method==='GET')return response(route,d)
    if(action==='draft'&&method==='PUT'){assert.equal(req.headers()['if-match'],String(d.revision));const b=req.postDataJSON();Object.assign(d,b,{requested_visibility:b.visibility,revision:d.revision+1});return response(route,d.revision)}
    if(action==='publish'&&method==='POST'){assert.equal(req.headers()['if-match'],String(d.revision));d.latest_decision='pending';d.version_id=randomUUID();return response(route,{decision:'pending',version_id:d.version_id})}
   }
   return response(route,[])
  })
  const page=await context.newPage();currentPage=page;page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
  const action=async(label,fn)=>{const started=Date.now(),calls=requests.length;await fn();report.push({width,scenario:label,milliseconds:Date.now()-started,requests:requests.length-calls})}
  const title=()=>page.getByLabel('제목',{exact:true}),query=()=>page.getByLabel('항목 이름',{exact:true})
  const save=async()=>{await page.getByRole('button',{name:'초안 저장',exact:true}).click();await page.waitForURL('**/v2/edit/*');await title().waitFor();return posts.get(new URL(page.url()).pathname.split('/').at(-1))}
  async function goto(route){await page.goto(base+route);await title().waitFor({timeout:20000})}
  async function quick(name){await query().fill(name);await query().press('Enter')}
  await action('new ranking, direct Enter + multiline paste',async()=>{
   await goto('/v2/create');await title().fill('새로운 테스트 순위');await page.locator('.re-details > summary').click();await page.getByLabel('분야',{exact:false}).selectOption('음식');await page.getByLabel('설명',{exact:false}).fill('직접 작성하는 테스트입니다.')
   await quick('첫 번째 항목')
   await query().evaluate(el=>{const data=new DataTransfer();data.setData('text/plain','두 번째 항목\n세 번째 항목');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))})
   assert.equal(await page.locator('.re-row').count(),3);assert.equal(proposals.length,0)
   assert.equal(await page.getByRole('button',{name:'위로',exact:true}).first().isDisabled(),true)
   if(mobile){await page.getByRole('button',{name:'미리보기',exact:true}).click();await page.getByRole('complementary',{name:'실시간 미리보기'}).waitFor()}
   assert.equal(await page.locator('.re-preview-list>div').count(),3)
   if(process.env.RW_UX_SCREENSHOT_DIR){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/editor-new-'+width+'.png',fullPage:!mobile})}
   await page.getByRole('button',{name:'랭킹 발행하기',exact:true}).click();await page.waitForURL('**/v2/edit/*');await page.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}).waitFor()
   const d=[...posts.values()].at(-1);assert.equal(d.entries.length,3);assert.equal(d.criteria_text,d.title);assert.equal(d.category_hint,'음식')
  })
  await action('starter + existing selection + manual item + drag reorder',async()=>{
   await goto('/v2/create-starter/rw198');await page.getByRole('button',{name:'한국 음식',exact:true}).click();await page.locator('.re-row').first().waitFor()
   await query().fill('등록');await page.getByRole('button',{name:'기존 항목 검색',exact:true}).click();await page.getByRole('button',{name:'등록된 후보 · fixture',exact:true}).click()
   await quick('자유 후보');assert.equal(await page.locator('.re-row').count(),3)
   if(mobile){
    const session=await context.newCDPSession(page)
    await page.getByRole('button',{name:'3위 순서 끌기'}).evaluate(el=>el.scrollIntoView({block:'center'}));await page.waitForTimeout(200)
    const from=await page.getByRole('button',{name:'3위 순서 끌기'}).boundingBox(),to=await page.locator('.re-row').first().boundingBox();assert.ok(from.y>100&&from.y<700&&to.y>100&&to.y<700,JSON.stringify({from,to}))
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:from.x+from.width/2,y:from.y+from.height/2}]})
    for(let step=1;step<=5;step++){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+from.width/2,y:from.y+from.height/2+(to.y+to.height/2-from.y-from.height/2)*step/5}]});await page.waitForTimeout(50)}
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
   }else await page.locator('.re-row').last().dragTo(page.locator('.re-row').first())
   // Native touch/drag must move the last item into the first position.
   assert.equal(await page.getByLabel('1위 이름',{exact:true}).inputValue(),'자유 후보')
   const d=await save();assert.equal(d.entries[0].label,'자유 후보');assert.equal(d.entries[2].item_id,canonical.id)
  })
  await action('cover and ranked item image attachment, reorder, save',async()=>{
   await goto('/v2/create');await title().fill('사진 랭킹 테스트');await quick('첫 사진 항목');await quick('두 번째 항목')
   const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=360;c.height=240;const x=c.getContext('2d');x.fillStyle='#f2bd78';x.fillRect(0,0,360,240);x.fillStyle='#b7401b';x.beginPath();x.arc(270,50,100,0,Math.PI*2);x.fill();x.fillStyle='#17394a';x.fillRect(0,150,360,90);x.fillStyle='white';x.font='bold 30px sans-serif';x.fillText('QA PHOTO',24,195);return c.toDataURL('image/png').split(',')[1]}),'base64')
   failUpload=true;await page.getByLabel('대표 사진',{exact:true}).setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'재시도',exact:false}).click()
   await page.locator('.re-cover img').waitFor();await page.locator('.re-cover img').evaluate(img=>img.decode());assert.equal(media.size,1,'upload retry must reuse id')
   await page.getByLabel('1위 사진',{exact:true}).setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png})
   await page.locator('.re-row').first().locator('img').waitFor();await page.locator('.re-row').first().locator('img').evaluate(img=>img.decode());assert.equal(media.size,2)
   await page.getByRole('button',{name:'아래로',exact:true}).first().click()
   assert.equal(await page.locator('.re-row').last().locator('img').count(),1)
   if(mobile){await page.getByRole('button',{name:'미리보기',exact:true}).click();await page.getByRole('complementary',{name:'실시간 미리보기'}).waitFor()}
   assert.equal(await page.locator('.re-preview .re-preview-cover img').count(),0) // cover itself is img
   await page.locator('.re-preview img.re-preview-cover').waitFor()
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
   if(process.env.RW_UX_SCREENSHOT_DIR){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/editor-images-'+width+'.png',fullPage:!mobile});if(mobile){await page.locator('.re-preview').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/editor-preview-'+width+'.png'})}}
   const firstIds=[...media.keys()];await page.getByLabel('대표 사진',{exact:true}).setInputFiles({name:'replacement.png',mimeType:'image/png',buffer:png});await page.waitForFunction(()=>!document.querySelector('.re-photo-progress'));assert.equal(media.size,3);const ids=[...media.keys()],d=await save();assert.equal(d.cover_image_id,ids[2]);assert.equal(d.entries[1].image_id,ids[1]);assert.equal(media.has(firstIds[0]),false);assert.equal(d.entries[1].label,'첫 사진 항목')
   await page.reload();await title().waitFor();await page.locator('.re-cover img').waitFor();await page.locator('.re-row').last().locator('img').waitFor()
   await page.getByRole('button',{name:'랭킹 발행하기',exact:true}).click();await page.getByText('발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.',{exact:true}).waitFor()
   // Explicit synthetic moderator account: no actual production reviewer access.
   console.log(width,'open review');await page.goto(base+'/v2/review');await page.getByRole('button',{name:'검수',exact:true}).first().click()
   const approve=page.getByRole('button',{name:'공개 승인',exact:true});await approve.waitFor();assert.equal(await approve.isDisabled(),true)
   const check=page.getByRole('checkbox',{name:'위 사진을 직접 확인했고 공개에 적합합니다.'});await check.waitFor()
   console.log(width,'review images');await page.locator('.review-image-grid img').first().scrollIntoViewIfNeeded();await page.locator('.review-image-grid img').last().scrollIntoViewIfNeeded();await page.waitForFunction(()=>Array.from(document.querySelectorAll('.review-image-grid img')).every(x=>x.complete&&x.naturalWidth>0));await check.check();await approve.click();await page.getByText('공개 승인했습니다.',{exact:false}).waitFor()
   console.log(width,'approved; public feed');const visitor=await context.newPage();visitor.setDefaultTimeout(15000);await visitor.goto(base+'/v2/discover',{waitUntil:'domcontentloaded',timeout:15000});await visitor.locator('img.member-feed-cover').waitFor({timeout:15000});await visitor.locator('img.member-feed-cover').scrollIntoViewIfNeeded();await visitor.locator('img.member-feed-cover').evaluate(img=>{img.loading='eager'});await visitor.waitForFunction(()=>document.querySelector('img.member-feed-cover')?.naturalWidth>0,{},{timeout:10000})
   console.log(width,'public detail');await visitor.locator('img.member-feed-cover').click();await visitor.waitForURL('**/v2/post/fixture-writer/'+d.slug,{timeout:15000,waitUntil:'domcontentloaded'});await visitor.locator('img.member-post-cover').waitFor();await visitor.locator('img.member-post-entry-photo').waitFor()
   assert.equal(await visitor.locator('img.member-post-entry-photo').count(),1);await visitor.close()

  })
  assert.equal(errors.length,0,errors.join('\n'));await context.close()
 }
 console.log(JSON.stringify(report,null,2));console.log('PASS desktop and mobile actual browser: direct creation, mixed candidates, real touch/drag, image re-encoding/upload association, preview, saved reload. Synthetic API only.')
}catch(e){console.error('editor browser test failed',report,currentPage?.url());throw e}finally{await browser.close()}
