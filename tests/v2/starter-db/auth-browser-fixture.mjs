import assert from 'node:assert/strict'

export const actors={
 writer:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 other:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 reviewer:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
}
// A transport fixture only. These strings are never valid Supabase credentials.
// Allow-list exact tokens, named RPCs and fields; use database role checks for
// every SQL call. No fixture route is part of the Next application.
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
const expires=Math.floor(Date.now()/1000)+3600
const tokenFor=id=>encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aud:'authenticated'})+'.'+Buffer.from('loopback-fixture-token').toString('base64url')
const users=new Map(Object.values(actors).map(id=>[tokenFor(id),{id,aud:'authenticated',role:'authenticated',email:id.slice(0,8)+'@fixture.invalid',app_metadata:{},user_metadata:{},is_anonymous:false}]))
export const cookieName='sb-127-auth-token'
export const cookieFor=actor=>'base64-'+encode({access_token:tokenFor(actor),refresh_token:'fixture-only',expires_at:expires,expires_in:3600,token_type:'bearer',user:users.get(tokenFor(actor))})
export const fixtureAuth=header=>users.get((header??'').replace(/^Bearer /,''))
const api={
 v2_starter_bookmarks:['p_mode','p_id','p_enabled','p_offset','p_limit'],
 v2_starter_recommendation_count:['p_id'],
 v2_starter_recommendation:['p_id','p_enabled'],
 v2_starter_actor_comments:['p_mode','p_id','p_body','p_request_key'],
 v2_starter_list_comments:['p_id'],
 v2_comment_queue:[],
 v2_review_comment:['p_id','p_decision','p_reason'],
 v2_delete_comment:['p_id'],
 v2_starter_citizen_topic:['p_id'],
 v2_community_feed:['p_mode'],
 v2_browse:['p_query','p_limit'],
 v2_my_handle:[],
 v2_suggest_items:['p_query','p_limit'],
 v2_starter_create_post:['p_id','p_slug','p_request_key'],
 v2_save_draft:['p_post','p_revision','p_title','p_criteria','p_body','p_locale','p_visibility','p_entries'],
 v2_publish_post:['p_post','p_revision'],
 v2_get_my_draft:['p_post'],
 v2_list_pending_publications:['p_limit'],
 v2_get_review_candidate:['p_version'],
 v2_review_publication:['p_version','p_approve'],
}
export async function installAuthFixture(db,article,migrate){
 await db.exec("CREATE ROLE service_role NOLOGIN; ALTER TABLE public.items ADD COLUMN item_type text DEFAULT 'work',ADD COLUMN slug text")
 for(const m of ['20261212161310_v2_topic_persistence','20261212163100_v2_browse_ui','20261212170757_v2_community','20261213052733_v2_assisted_review_and_reports','20261213084330_v2_public_read_indexes','20261213092724_v2_browse_snapshot_work_bound',
  '20261215091157_v2_starter_bookmarks','20261215092031_v2_starter_recommendations','20261215092602_v2_starter_comments','20261215092941_v2_starter_citizen_topics'])await migrate(m)
 for(const [i,handle] of ['browser-author','browser-other','browser-reviewer'].entries()){
  await db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE authenticated')
   await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[Object.values(actors)[i]])
   await tx.query('SELECT public.v2_set_author_handle($1)',[handle])
  })
 }
 const [a,b]=article.items.map(i=>i.label)
 await db.query("UPDATE public.items SET title=CASE WHEN id='11111111-1111-4111-8111-111111111111' THEN $1 ELSE $2 END WHERE status='active'",[a,b])
 return {a,b}
}
export const handlesFixtureRpc=name=>Object.hasOwn(api,name)
export const runFixtureRpc=(db,name,args,actor)=>db.transaction(async tx=>{
 assert(handlesFixtureRpc(name))
 await tx.exec(actor?'SET LOCAL ROLE authenticated':'SET LOCAL ROLE anon')
 if(actor)await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[actor.id,JSON.stringify({is_anonymous:false})])
 const parameters=api[name].map(k=>k==='p_entries'?JSON.stringify(args[k]):args[k])
 const sql='SELECT public.'+name+'('+parameters.map((_,i)=>'$'+(i+1)).join(',')+') AS value'
 const value=(await tx.query(sql,parameters)).rows[0]?.value??null
 return name==='v2_starter_recommendation_count'&&value!==null?Number(value):value
})

export async function checkAuthBrowser({base,sourcePath,cdp,js,until,choices}){
 const action='[aria-label="콘텐츠 댓글"]'
 const own=action+' .commentown'
 const response=async(path,init={})=>js(`fetch(${JSON.stringify('/api/v2/'+path)},${JSON.stringify(init)}).then(async r=>({code:r.status,...await r.json()}))`)
 const session=async actor=>{
  if(actor)assert((await cdp('Network.setCookie',{url:base,name:cookieName,value:cookieFor(actor),httpOnly:true,sameSite:'Lax'})).success)
  else await cdp('Network.deleteCookies',{url:base,name:cookieName})
 }
 const navigate=async path=>cdp('Page.navigate',{url:base+path})
 const article='/v2/starter/'+sourcePath,prefix='starter/'+sourcePath+'/'
 const click=async(filter)=>assert(await js(`(()=>{const node=[...document.querySelectorAll('button')].find(b=>!b.disabled&&(${filter}));if(!node)return false;node.click();return true})()`),filter)
 const fill=async(selector,value)=>assert(await js(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)return false;const proto=node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});node.dispatchEvent(new Event('input',{bubbles:true}));return true})()`),selector)
 const bodyAt=s=>'document.querySelector('+JSON.stringify(s)+')?.innerText'
 for(const width of [1440,390]){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:false,deviceScaleFactor:1})
  await session(null);await navigate(article)
  await until(`document.body.innerText.includes('로그인하고 댓글 쓰기')`)
  assert.equal((await response(prefix+'bookmark')).code,401)
  assert.equal((await response(prefix+'recommendation-state')).code,401)
  assert.equal((await response(prefix+'my-comments')).code,401)
  await session(actors.writer);await navigate(article)
  await until(`document.querySelector(${JSON.stringify(action+' textarea')})&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='저장')`)
  await click("b.textContent.trim()==='저장'")
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='저장됨'&&b.getAttribute('aria-pressed')==='true')")
  assert((await response('starter/bookmarks')).data.items.some(x=>x.id.toLowerCase()===sourcePath))
  await click("b.textContent.trim()==='저장됨'")
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='저장'&&b.getAttribute('aria-pressed')==='false')")
  assert.deepEqual((await response('starter/bookmarks')).data.items,[])
  await click("b.textContent.trim()==='추천 0'")
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='추천 1'&&b.getAttribute('aria-pressed')==='true')")
  assert.equal((await response(prefix+'recommendation')).data,1)
  await click("b.textContent.trim()==='추천 1'")
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='추천 0'&&b.getAttribute('aria-pressed')==='false')")
  assert.equal((await response(prefix+'recommendation')).data,0)
  const body='격리 브라우저 댓글 '+width
  await fill(action+' textarea',body)
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='댓글 등록'&&!b.disabled)")
  await click("b.textContent.trim()==='댓글 등록'")
  await until(`${bodyAt(own)}?.includes(${JSON.stringify(body)})`)
  const mine=(await response(prefix+'my-comments')).data.find(c=>c.body===body)
  assert.equal(mine.state,'pending')
  assert(!(await response(prefix+'comments')).data.some(c=>c.id===mine.id))
  await session(actors.other);await navigate(article)
  await until(`Boolean(document.querySelector(${JSON.stringify(action+' textarea')}))`)
  assert(!(await response(prefix+'my-comments')).data.some(c=>c.id===mine.id))
  assert.equal((await response('moderation/comments')).code,403)
  assert.deepEqual(await response('comments/'+mine.id+'/delete',{method:'POST'}),{code:200,data:false})
  await session(actors.reviewer);await navigate('/v2/review')
  await until(`[...document.querySelectorAll('.commentrow')].some(e=>e.textContent.includes(${JSON.stringify(body)}))`)
  await fill('label.field:has(input[maxlength="1000"]) input','fixture review reason')
  // Select the one matching the known body, not another pending comment.
  await click("b.textContent.trim()==='댓글 승인'&&b.closest('.commentrow')?.textContent.includes("+JSON.stringify(body)+")")
  await until("document.body.innerText.includes('검수 결과를 저장했습니다.')")
  assert((await response(prefix+'comments')).data.some(c=>c.id===mine.id))
  await session(actors.writer);await navigate(article)
  await until(`${bodyAt(own)}?.includes(${JSON.stringify(body)})`)
  await click("b.textContent.trim()==='삭제'&&b.closest('.draftrow')?.textContent.includes("+JSON.stringify(body)+")")
  await until("document.body.innerText.includes('댓글을 삭제했습니다.')")
  assert(!(await response(prefix+'comments')).data.some(c=>c.id===mine.id))
  console.log(width+'px authenticated: bookmark/unbookmark, recommend/retract, comment pending/approve/delete, 401/403 gates')
 }
 await navigate(article)
 await until(`Boolean(document.querySelector('a[href="/v2/create-starter/${sourcePath}"]'))`)
 await js(`document.querySelector('a[href="/v2/create-starter/${sourcePath}"]').click();true`)
 await until("document.body.innerText.includes('나만의 랭킹 만들기')&&Boolean(document.querySelector('.suggestions button'))")
 for(const label of [choices.a,choices.b]){
  await click("b.textContent.trim()==="+JSON.stringify(label)+"&&b.closest('.suggestions')")
  await until("[...document.querySelectorAll('.suggestions button')].some(b=>b.textContent.trim()==="+JSON.stringify(label+' · work')+")")
  await click("b.textContent.trim()==="+JSON.stringify(label+' · work'))
 }
 await fill('input[placeholder="예: 인생 최고의 RPG 게임 TOP 10"]','격리 시민 UI 발행')
 await click("b.textContent.trim()==='랭킹 발행하기'")
 const post=await until("location.pathname.startsWith('/v2/edit/')&&location.pathname.split('/').at(-1)")
 const draft=(await response('posts/'+post+'/draft')).data
 assert.equal(draft.title,'격리 시민 UI 발행')
 assert.deepEqual(draft.entries.map(e=>e.label),[choices.a,choices.b])
 assert.equal((await response('starter/origin/'+post)).data,null)
 await session(actors.reviewer);await navigate('/v2/review')
 await until("document.body.innerText.includes('격리 시민 UI 발행')")
 await click("b.textContent.trim()==='검수'&&b.closest('.draftrow')?.textContent.includes('격리 시민 UI 발행')")
 await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='공개 승인'&&!b.disabled)")
 await click("b.textContent.trim()==='공개 승인'")
 await until("document.body.innerText.includes('공개 승인했습니다.')")
 assert.equal((await response('starter/origin/'+post)).data.id.toLowerCase(),sourcePath)
 await session(null);await navigate(article)
 await until("document.querySelector('[aria-label=\"이 글에서 출발한 개인 랭킹\"]')?.innerText.includes('격리 시민 UI 발행')")
 console.log('390px authenticated: original → actual editor item pick → requested publication → separate moderator UI approval → public origin ↔ reader listing')
 await session(actors.other);await navigate('/v2/recommended')
 await until("document.body.innerText.includes('추천 랭킹')&&document.body.innerText.includes('격리 시민 UI 발행')")
 const feed=(await response('feed/recommended')).data
 assert.deepEqual(feed.map(p=>[p.title,p.reason]),[['격리 시민 UI 발행','recent']])
 assert(feed.every(p=>!p.id.startsWith('RW')))
 console.log('Default recommendation algorithm returns approved citizen content; starter likes are not feed results')

}
