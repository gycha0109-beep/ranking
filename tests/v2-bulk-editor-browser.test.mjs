import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_UX_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.RW_UX_FIXTURE_ORIGIN||'http://127.0.0.1:57464'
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

  await action('ten ranks and bulk images, retry, reorder, save',async()=>{
   await goto('/v2/create');await title().fill('테스트 · 가고 싶은 여행지 TOP 10')
   const labels=['서울','부산','제주','경주','강릉','속초','전주','여수','춘천','통영']
   await query().evaluate((el,names)=>{const d=new DataTransfer();d.setData('text/plain',names.join('\n'));el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))},labels)
   assert.equal(await page.locator('.re-row').count(),10)
   const images=await page.evaluate(()=>Array.from({length:10},(_,i)=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle='hsl('+i*32+' 55% 55%)';x.fillRect(0,0,320,240);x.fillStyle='white';x.fillRect(15,15,290,210);x.fillStyle='hsl('+i*32+' 55% 38%)';x.font='bold 110px Arial';x.fillText(String(i+1),85,155);return c.toDataURL().split(',')[1]}))
   const files=images.map((s,i)=>({name:'photo-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(s,'base64')})).reverse()
   failUpload=true
   const start=Date.now()
   await page.getByLabel('사진 여러 장 선택',{exact:true}).setInputFiles(files)
   await page.getByText('사진 처리 완료 · 10/10 · 실패 1장',{exact:false}).waitFor({timeout:60000})
   assert.equal(await page.locator('.re-row img').count(),9)
   const firstId=[...media.keys()][0]
   await page.getByRole('button',{name:'재시도',exact:false}).click()
   await page.waitForFunction(()=>document.querySelectorAll('.re-row img').length===10)
   const uploadedMs=Date.now()-start,ids=[...media.keys()]
   assert.equal(ids.length,10);await page.getByText('사진 처리 완료 · 10/10',{exact:true}).waitFor();assert.equal(ids[0],firstId,'retry must reuse id')
   assert.equal(await page.locator('.re-row img').first().getAttribute('src'),'/api/v2/media/'+firstId)
   await page.getByRole('button',{name:'아래로',exact:true}).first().click()
   assert.equal(await page.getByLabel('2위 이름',{exact:true}).inputValue(),'서울')
   assert.equal(await page.locator('.re-row').nth(1).locator('img').getAttribute('src'),'/api/v2/media/'+firstId)
   if(process.env.RW_UX_SCREENSHOT_DIR){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/bulk-editor-'+width+'.png',fullPage:true})}
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
   const d=await save();assert.equal(d.entries.length,10);assert.equal(d.entries[1].label,'서울');assert.equal(d.entries[1].image_id,firstId)
   assert.equal(new Set(d.entries.map(e=>e.image_id)).size,10)
   await page.reload();await title().waitFor();await page.waitForFunction(()=>document.querySelectorAll('.re-row img').length===10)
   report.push({width,standardInputsBeforeSave:3,extraRecoveryAndReorderActions:2,uploadedMs,rankCount:10,uniqueImageCount:10,retrySameId:true})
  })
  await action('empty editor: Enter next row, paste image/drop, bulk filename rows',async()=>{
   await goto('/v2/create');await title().fill('직접 입력 시험')
   await page.getByRole('button',{name:'1위 항목 입력'}).click()
   await page.getByLabel('1위 이름',{exact:true}).fill('첫 번째')
   await page.getByLabel('1위 이름',{exact:true}).press('Enter')
   await page.getByLabel('2위 이름',{exact:true}).fill('두 번째')
   const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=100;c.height=100;c.getContext('2d').fillRect(0,0,100,100);return c.toDataURL().split(',')[1]})
   await page.getByRole('button',{name:'1위 사진 추가'}).evaluate((el,b64)=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'paste.png',{type:'image/png'}));el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))},png)
   await page.locator('.re-row').first().locator('img').waitFor()
   await page.getByRole('button',{name:'2위 사진 추가'}).evaluate((el,b64)=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'drop.png',{type:'image/png'}));el.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))},png)
   await page.locator('.re-row').nth(1).locator('img').waitFor()
   await page.getByLabel('사진 여러 장 선택',{exact:true}).setInputFiles([{name:'사진 12.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')},{name:'사진 3.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}])
   await page.getByText('사진 처리 완료 · 2/2',{exact:false}).waitFor()
   assert.equal(await page.getByLabel('3위 이름',{exact:true}).inputValue(),'사진 3');assert.equal(await page.getByLabel('4위 이름',{exact:true}).inputValue(),'사진 12')
   assert.equal(await page.locator('.re-row img').count(),4)
   const d=await save();assert.equal(d.entries.length,4)
  })
  await action('one-click 10 editable rank slots',async()=>{
   await goto('/v2/create');await page.getByRole('button',{name:'10위까지 입력칸'}).click()
   assert.equal(await page.locator('.re-row').count(),10)
   await page.getByLabel('1위 이름',{exact:true}).fill('첫 순위')
   await page.getByLabel('1위 이름',{exact:true}).press('Enter')
   await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='2위 이름')
   assert.equal(await page.getByLabel('10위 이름',{exact:true}).inputValue(),'')
  })
  assert.equal(errors.length,0,errors.join('\n'));await context.close()
 }
 console.log(JSON.stringify(report,null,2));console.log('PASS actual local browser, synthetic API only.')
}catch(e){console.error('bulk editor browser test failed',report,currentPage?.url());throw e}finally{await browser.close()}
