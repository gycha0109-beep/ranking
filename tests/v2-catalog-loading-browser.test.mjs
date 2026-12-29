import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_UX_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.RW_UX_FIXTURE_ORIGIN||'http://127.0.0.1:57463'
assert.equal(new URL(base).hostname,'127.0.0.1','fixture only')
const catalog=JSON.parse(await readFile(new URL('../src/app/v2/[[...screen]]/starter-content.json',import.meta.url),'utf8'))
const browser=await chromium.launch({headless:true,...(process.env.RW_UX_CHROMIUM_PATH?{executablePath:process.env.RW_UX_CHROMIUM_PATH}:{})})
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
const page=await context.newPage()
const errors=[];page.on('pageerror',e=>errors.push(e.message))
await context.route('**/*',async route=>{
 const url=new URL(route.request().url())
 if(url.origin!==base)return route.abort()
 if(!url.pathname.startsWith('/api/v2/'))return route.continue()
 let data=[]
 if(url.pathname==='/api/v2/browse')data={topics:[],posts:[]}
 if(url.pathname==='/api/v2/starter'){
  await new Promise(resolve=>setTimeout(resolve,900))
  const q=url.searchParams.get('q'),category=url.searchParams.get('category')
  if(q==='fixture error')return route.fulfill({status:503,json:{error:'FIXTURE'}})
  const rows=catalog.filter(x=>(!category||x.category===category)&&(!q||x.title.includes(q)))
  data={items:rows.slice(0,24),total:rows.length}
 }
 return route.fulfill({status:200,json:{data}})
})
try{
 await page.goto(base+'/v2/discover')
 await page.locator('main h1').waitFor({timeout:20000})
 assert.equal(await page.locator('main h1').count(),1)
 await page.getByRole('heading',{name:'랭킹위키 콘텐츠',exact:true}).waitFor({timeout:20000})
 assert.equal(await page.getByRole('heading',{name:'랭킹위키 콘텐츠',exact:true}).count(),1)
 await page.getByText('총 600개 콘텐츠',{exact:true}).waitFor()
 await page.getByRole('button',{name:'음식',exact:true}).click()
 await page.getByText('콘텐츠 검색 중…',{exact:true}).waitFor()
 assert.equal(await page.getByText('총 0개 콘텐츠',{exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'다음',exact:true}).isDisabled(),true)
 await page.getByText('총 21개 콘텐츠',{exact:true}).waitFor()
 await page.getByRole('textbox',{name:'콘텐츠 검색'}).fill('fixture nonexistent')
 await page.getByText('콘텐츠 검색 중…',{exact:true}).waitFor()
 await page.getByText('총 0개 콘텐츠',{exact:true}).waitFor()
 await page.getByText('검색 결과가 없습니다.',{exact:true}).waitFor()
 await page.getByRole('textbox',{name:'콘텐츠 검색'}).fill('fixture error')
 await page.getByText('검색 결과를 불러오지 못했습니다.',{exact:true}).waitFor()
 assert.equal(await page.getByText('총 0개 콘텐츠',{exact:true}).count(),0)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
 assert.equal(errors.length,0,errors.join('\n'))
 if(process.env.RW_UX_SCREENSHOT_DIR)await page.screenshot({path:process.env.RW_UX_SCREENSHOT_DIR+'/catalog-filter-error.png',fullPage:true})
 console.log('PASS mobile real browser: one page heading, loading vs true zero/error, filter counts, disabled pagination, no horizontal overflow. Local synthetic API only.')
}catch(e){console.error(page.url(),await page.locator('body').innerText().catch(()=>''));throw e}finally{await browser.close()}
