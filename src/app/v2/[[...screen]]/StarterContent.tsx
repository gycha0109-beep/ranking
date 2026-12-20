'use client'
import { recordV2Analytics, useV2EditorialView } from '@/components/telemetry/V2LaunchAnalytics'
import { publicArticleId } from '@/lib/v2/launch-analytics-contract'
import Link from 'next/link'
import { displayAuthorName } from '@/lib/v2/author-display'
import {useEffect,useMemo,useState} from 'react'
import {ArrowUpRight,ArrowLeft,ChevronLeft,ChevronRight,ClipboardList,Crown,Share2,Search,Users,Bookmark,Heart} from 'lucide-react'
import catalog from './starter-content.json'
import details from './starter-details.json'
import articleDetails from './starter-article-details.json'
import workReferences from './starter-work-references.json'
import {StarterVisual,MediaCredit,starterPhotoFor, starterIllustrationFor,visualFor,type StarterAsset} from './StarterVisual'
export type StarterEntry=(typeof catalog)[number]
export const starterEntries:StarterEntry[]=catalog
export const starterById=(id?:string)=>starterEntries.find(x=>x.id.toLowerCase()===id?.toLowerCase())
type StarterDetails=Record<string,Record<string,{meta:string[];description:string}>>
const enriched=details as StarterDetails
const topicDetails=articleDetails as StarterDetails
const officialReferences=workReferences as Record<string,{publisher:string;url:string}>
const label=(t:string)=>t==='참여'?'시민 참여 주제':t==='객관'?'객관 데이터':'편집 추천'
const href=(x:Pick<StarterEntry,'id'>)=>'/v2/starter/'+x.id.toLowerCase()
const createHref=(x:Pick<StarterEntry,'id'>)=>'/v2/create-starter/'+x.id.toLowerCase()
const related=(x:StarterEntry)=>{const labels=new Set(x.items.map(i=>i.label));return starterEntries.filter(r=>r.id!==x.id&&r.category===x.category).map(r=>({r,n:r.items.filter(i=>labels.has(i.label)).length})).sort((a,b)=>b.n-a.n).slice(0,5).map(v=>v.r)}
function Share({id}:{id:string}){const [copied,setCopied]=useState(false);return <button className="btn secondary" onClick={async()=>{try{await navigator.clipboard.writeText(location.href);setCopied(true);const articleId=publicArticleId(id);if(articleId)recordV2Analytics({event:'link_copied',articleId})}catch{setCopied(false)}}}><Share2 size={16}/>{copied?'링크 복사됨':'공유'}</button>}
function Badge({entry:x}:{entry:Pick<StarterEntry,'type'>}){return <span className={'rw-kind '+(x.type==='참여'?'community':x.type==='객관'?'data':'editorial')}>{label(x.type)}</span>}
type CardEntry=Pick<StarterEntry,'id'|'type'|'category'|'title'|'body'|'items'> & {
 option_count?:number
 cover?:StarterAsset|null
}
type ApiDetailItem=StarterEntry['items'][number]&{
 meta:string[]
 description:string
 reference:{publisher:string;url:string}|null
 media:StarterAsset|null
}
export type StarterArticle=Omit<StarterEntry,'items'>&{items:ApiDetailItem[]}
type CatalogPage={items:CardEntry[];total:number}

function Card({entry:x}:{entry:CardEntry}){
 const imageLabel=x.items.find(i=>visualFor(x.category,i.label,x.id))?.label??(x.category==='영화'?x.items.find(i=>['기생충','극한직업','괴물','암살','택시운전사','명량'].includes(i.label))?.label:undefined)
 return <Link className="rw-discovery-card" href={href(x)}><div className="rw-discovery-image"><StarterVisual category={x.category} topicId={x.id} label={imageLabel} cover={!imageLabel} assetOverride={x.cover}/><div className="rw-card-badge"><Badge entry={x}/></div><span className="rw-card-category">{x.category}</span></div><div className="rw-discovery-body"><h3>{x.title}</h3><p>{x.body}</p><div className="rw-card-preview">{x.items.slice(0,3).map((i,n)=><div key={i.label}><b>{x.type==='참여'?'·':x.type==='객관'?x.items.findIndex(v=>v.note===i.note)+1:n+1}</b><span>{i.label}</span></div>)}</div><footer><span>{x.option_count??x.items.length}개 항목</span><b>{x.type==='참여'?'참여하기':'랭킹 보기'} <ArrowUpRight size={13}/></b></footer></div></Link>
}
export function StarterRelated({id,verifiedIds}:{id?:string;verifiedIds?:string[]}){
 const x=starterById(id);if(!x)return null
 return <><section className="panel rw-related-panel"><h3>관련 랭킹</h3>{contextualRelated(x,verifiedIds).slice(0,4).map(r=><Link href={href(r)} key={r.id} className="rw-related-link"><StarterVisual category={r.category} topicId={r.id} label={r.items.find(i=>visualFor(r.category,i.label,r.id))?.label}/><div><small>{label(r.type)}</small><b>{r.title}</b></div><ChevronRight size={15}/></Link>)}</section><section className="rw-join-panel"><div className="eyebrow"><Users size={19}/> MY RANKING</div><h3>당신의 순위는 어떤가요?</h3><p>나만의 기준과 취향을 담아 직접 랭킹을 만들어 보세요.</p><Link href={x.type==='객관'?'/v2/create':createHref(x)} className="btn primary"><Crown size={17}/> 내 랭킹 만들기</Link></section></>
}
function editorialPositions(items:ReadonlyArray<{note:string}>,tieByNote:boolean){
 const values:number[]=[]
 for(let i=0;i<items.length;i++){
  values.push(tieByNote&&i>0&&items[i].note===items[i-1].note?values[i-1]:i+1)
 }
 return values
}
function Detail({entry:x,fromDb=false,verifiedIds}:{entry:StarterEntry|StarterArticle;fromDb?:boolean;verifiedIds?:string[]}){
 useV2EditorialView(fromDb?x.id:undefined)
 const dbItem=(i:StarterEntry['items'][number])=>fromDb?(i as ApiDetailItem):null
 const ordered=x.type!=='참여'
 const ranks=editorialPositions(x.items,x.type==='객관')
 const references=x.items.flatMap(i=>{const ref=fromDb?dbItem(i)?.reference:officialReferences[x.category+':'+i.label];return ref?[{...ref,name:i.label}]:[]})
 const sources=x.sources.filter(url=>!references.some(ref=>ref.url===url))
 const coverLabel=(x.items.find(i=>starterPhotoFor(x.category,i.label,x.id))??x.items.find(i=>starterIllustrationFor(x.category,i.label,x.id)))?.label
 const dbCover=fromDb
  ?x.items.map(dbItem).find(i=>i?.media&&!i.media.illustration)??x.items.map(dbItem).find(i=>i?.media)
  :null
 const coverAsset=fromDb?dbCover?.media:visualFor(x.category,coverLabel,x.id)
 const intro=!fromDb&&x.id==='RW001'?'한국 영화를 처음 접한다면 어디서 시작하면 좋을까요? 익숙한 가족 이야기부터 코미디, 괴수물, 시대극까지 서로 다른 장르의 매력을 만날 수 있는 여섯 편을 골랐습니다. 흥행 순위가 아니라 장르의 다양성과 입문 순서를 기준으로 한 편집 추천입니다.':x.body
 return <article className="rw-content-detail"><div className="rw-detail-top"><Link className="textlink" href="/v2/starter"><ArrowLeft size={15}/> 랭킹 탐색</Link><span>{x.category}</span><Badge entry={x}/></div><h1>{x.title}</h1><div className="rw-editorline"><span className="rw-editor-avatar">#1</span><b>랭킹위키 편집부</b><span>·</span><small>AI 활용 콘텐츠</small></div>
 <div className="rw-cover-hero"><StarterVisual category={x.category} topicId={x.id} label={fromDb?dbCover?.label:coverLabel} cover assetOverride={fromDb?dbCover?.media??null:undefined}/><div className="rw-hero-shade"/><div className="rw-hero-copy"><small>RANKINGWIKI / {x.category}</small><strong>{x.title}</strong><span>{x.items.length}개 항목 · {label(x.type)}</span></div>{['영화','드라마','게임','애니메이션','음악','스포츠'].includes(x.category)&&<div className="rw-hero-filmstrip">{x.items.slice(0,3).map(i=><StarterVisual key={i.label} category={x.category} topicId={x.id} label={i.label} assetOverride={fromDb?dbItem(i)?.media??null:undefined}/>)}</div>}</div>
 {coverAsset&&<MediaCredit asset={coverAsset}/>}
 <div className="rw-detail-intro"><div><h2>{x.type==='참여'?'당신은 어떤 선택을 하시겠어요?':'어떤 랭킹인가요?'}</h2><p>{intro}</p></div><aside><strong><ClipboardList size={17}/> 평가 기준</strong><p>{x.criteria}</p><small>{x.scope}</small></aside></div>
 <div className="rw-detail-actions">{x.type!=='객관'&&<Link className="btn primary" href={createHref(x)}><Crown size={18}/> 내 순위 만들기 <ChevronRight size={16}/></Link>}{fromDb&&<><StarterRecommend key={x.id+'-recommend'} id={x.id}/><StarterBookmark key={x.id} id={x.id}/></>}<Share id={x.id}/></div>
 <div className="rw-rank-heading"><h2>{ordered?'랭킹':'후보 항목 (무순위)'}</h2><span>{x.items.length}개 · {ordered?(x.type==='객관'?'수치 기준':'편집 순서'):'무순위'}</span></div>
 <div className="rw-editorial-list">{x.items.map((item,i)=>{
 const rank=ranks[i]
 const info=fromDb?dbItem(item):topicDetails[x.id]?.[item.label]??enriched[x.category]?.[item.label];const asset=fromDb?dbItem(item)?.media:visualFor(x.category,item.label,x.id)
 return <section className={'rw-rank-card '+(!ordered?'unranked':'')+(x.type==='객관'?' fact':'')} key={item.label}>
 {ordered?<div className={'rw-rank-number '+(rank<=3?'top-rank':'')}>{rank===1&&<Crown size={18}/>}<b>{rank}</b></div>:<div className="rw-rank-number unranked"><span>·</span></div>}
 <div className="rw-item-media"><StarterVisual category={x.category} topicId={x.id} label={item.label} assetOverride={fromDb?asset??null:undefined}/>{asset&&<MediaCredit asset={asset}/>}</div><div className="rw-item-copy"><div className="rw-item-title"><h3>{item.label}</h3>{x.type==='객관'&&<strong className="rw-fact-value">{item.note}</strong>}</div>
 {!!info?.meta?.length&&<div className="rw-item-meta">{info.meta.map(m=><span key={m}>{m}</span>)}</div>}
 {info?<p>{info.description}</p>:item.note&&x.type!=='객관'?<p>{item.note}</p>:null}
 {info&&item.note&&x.type==='편집'&&<div className="rw-reason"><b>선정 포인트</b> {item.note}</div>}
 {x.type==='참여'&&!info&&<small className="rw-candidate-caption">내 순위의 후보로 선택할 수 있습니다.</small>}
 </div></section>})}</div>
 {!!(sources.length||references.length)&&<section className="panel rw-source-panel"><h3>자료 출처</h3>{sources.map((url,i)=><a key={url} href={url} target="_blank" rel="noreferrer">원자료 {i+1} · {new URL(url).hostname} <ArrowUpRight size={14}/></a>)}{!!references.length&&<div aria-label="공식 작품 자료">{references.map(({name,url,publisher})=><a key={name} href={url} target="_blank" rel="noreferrer">{name} · {publisher} <ArrowUpRight size={14}/></a>)}</div>}</section>}
 <p className="rw-ranking-note">{x.type==='참여'?'이 목록은 무순위 후보입니다. 시민 통합 순위와 별개입니다.':x.type==='편집'?'편집부가 제시한 추천 순서입니다. 시민 투표 결과와 별개입니다.':'표시된 자료와 비교 기준에 따른 순위입니다.'}</p>
 {fromDb&&x.type==='참여'&&<StarterCitizenTopic id={x.id}/>}
 {fromDb&&x.type!=='객관'&&<StarterReaderPosts id={x.id}/>}
 <section className="rw-related-bottom"><h2>이런 랭킹도 함께 보세요</h2><div className="rw-discovery-grid">{contextualRelated(x,verifiedIds).slice(0,3).map(r=><Card key={r.id} entry={r}/>)}</div></section></article>
}
const PAGE=24
type ReadState<T>={url:string;value:T|null;failed:boolean}

function StarterRecommend({id}:{id:string}){
 const url='/api/v2/starter/'+encodeURIComponent(id)+'/recommendation'
 const [state,setState]=useState<{recommended:boolean|null;count:number}|null>(null)
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 const countValid=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
 useEffect(()=>{
  const c=new AbortController()
  void (async()=>{
   try{
    const r=await fetch(url+'-state',{cache:'no-store',signal:c.signal})
    if(c.signal.aborted)return
    if(r.status===401){
     const count=await fetch(url,{cache:'no-store',signal:c.signal})
     if(!count.ok)throw new Error()
     const {data}=await count.json()
     if(c.signal.aborted)return
     if(!countValid(data))throw new Error()
     setState({recommended:null,count:data})
     return
    }
    if(!r.ok)throw new Error()
    const {data}=await r.json()
    if(c.signal.aborted)return
    if(typeof data?.recommended!=='boolean'||!countValid(data.count))throw new Error()
    setState(data)
   }catch{if(!c.signal.aborted)setNotice('추천 수를 불러오지 못했습니다.')}
  })()
  return ()=>c.abort()
 },[url])
 async function toggle(){
  if(!state||state.recommended===null||busy)return
  setBusy(true);setNotice('')
  try{
   const r=await fetch(url,{method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:!state.recommended})})
   if(r.status===401){setState({count:state.count,recommended:null});return}
   if(!r.ok)throw new Error()
   const {data}=await r.json()
   if(typeof data?.recommended!=='boolean'||!countValid(data.count))throw new Error()
   setState(data)
  }catch{setNotice('추천을 변경하지 못했습니다. 다시 시도해 주세요.')}
  finally{setBusy(false)}
 }
 if(!state)return notice?<small role="status">{notice}</small>:null
 const count=state.count.toLocaleString('ko-KR')
 if(state.recommended===null)return <Link className="btn" href={'/login?next='+encodeURIComponent(href({id}))} aria-label={`추천 ${count} · 로그인`}><Heart size={17}/> 추천 {count}</Link>
 return <><button type="button" className="btn" aria-pressed={state.recommended} disabled={busy} onClick={toggle}><Heart size={17} fill={state.recommended?'currentColor':'none'}/> 추천 {count}</button>{notice&&<small role="status">{notice}</small>}</>
}

function StarterBookmark({id}:{id:string}){
 const [saved,setSaved]=useState<boolean|null>(null),[signIn,setSignIn]=useState(false),[notice,setNotice]=useState('')
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false)
 const url='/api/v2/starter/'+encodeURIComponent(id)+'/bookmark'
 useEffect(()=>{
  const c=new AbortController()
  void (async()=>{
   try{
    const r=await fetch(url,{cache:'no-store',signal:c.signal})
    if(c.signal.aborted)return
    if(r.status===401){setSignIn(true);return}
    if(!r.ok)throw new Error()
    const {data}=await r.json()
    if(c.signal.aborted)return
    if(typeof data?.saved!=='boolean')throw new Error()
    setSaved(data.saved);setReady(true)
   }catch{if(!c.signal.aborted)setNotice('저장 상태를 확인할 수 없습니다.')}
  })()
  return ()=>c.abort()
 },[url])
 async function toggle(){
  if(busy||!ready||saved===null)return
  setBusy(true);setNotice('')
  try{
   const r=await fetch(url,{method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:!saved})})
   if(r.status===401){setSignIn(true);setReady(false);return}
   if(!r.ok)throw new Error()
   const {data}=await r.json()
   if(typeof data?.saved!=='boolean')throw new Error()
   setSaved(data.saved)
  }catch{setNotice('저장을 변경하지 못했습니다. 다시 시도해 주세요.')}
  finally{setBusy(false)}
 }
 if(signIn)return <Link className="btn" href={'/login?next='+encodeURIComponent(href({id}))}><Bookmark size={17}/> 저장하려면 로그인</Link>
 if(!ready)return notice?<small role="status">{notice}</small>:null
 return <><button type="button" className="btn" aria-pressed={saved===true} disabled={busy} onClick={toggle}><Bookmark size={17} fill={saved?'currentColor':'none'}/>{saved?'저장됨':'저장'}</button>{notice&&<small role="status">{notice}</small>}</>
}

type SavedPage={items:Pick<StarterEntry,'id'|'type'|'category'|'title'>[];total:number}
export function SavedStarterArticles(){
 const [offset,setOffset]=useState(0)
 const page=useStarterRead<SavedPage>('/api/v2/starter/bookmarks?limit=24&offset='+offset)
 return <section className="panel" aria-label="저장한 랭킹 콘텐츠">
  <h2>저장한 랭킹 콘텐츠</h2>
  {!page?<p role="status">불러오는 중…</p>:page.failed?<p>저장한 콘텐츠를 불러올 수 없습니다.</p>:page.value?.items.length?
   <ul>{page.value.items.map(x=><li key={x.id}><Badge entry={x}/>{' '}<Link className="textlink" href={href(x)}>{x.title}</Link>{' '}<small>{x.category}</small></li>)}</ul>:<p>저장한 랭킹 콘텐츠가 없습니다.</p>}
  {(offset>0||(page?.value?.total??0)>offset+24)&&<div className="headeractions">
   <button type="button" className="btn" disabled={offset===0||!page} onClick={()=>setOffset(n=>Math.max(0,n-24))}>이전</button>
   <button type="button" className="btn" disabled={(page?.value?.total??0)<=offset+24||!page} onClick={()=>setOffset(n=>n+24)}>다음</button>
  </div>}
 </section>
}

function useStarterRead<T>(url:string,delayMs=0) {
 const [state,setState]=useState<ReadState<T>|null>(null)
 useEffect(()=>{
  if(!url)return
  const controller=new AbortController()
  const timer=window.setTimeout(()=>{
   void fetch(url,{signal:controller.signal,cache:'no-store'}).then(async response=>{
    if(!response.ok)throw new Error('starter read failed')
    const result=await response.json() as {data:T}
    if(!result.data)throw new Error('starter data missing')
    if(!controller.signal.aborted)setState({url,value:result.data,failed:false})
   }).catch(()=>{if(!controller.signal.aborted)setState({url,value:null,failed:true})})
  },delayMs)
  return ()=>{window.clearTimeout(timer);controller.abort()}
 },[url,delayMs])
 return state?.url===url?state:null
}

type StarterReferenceRelated={items:{id:string;matching_references:number}[]}
export function useStarterReferenceRelated(id?:string):string[]{
 const result=useStarterRead<StarterReferenceRelated>(id?'/api/v2/starter/'+encodeURIComponent(id)+'/reference-related':'')
 return Array.isArray(result?.value?.items)?result.value.items.flatMap(item=>
  typeof item?.id==='string'&&Number.isSafeInteger(item.matching_references)&&item.matching_references>0?[item.id]:[]):[]
}
function contextualRelated(entry:StarterEntry|StarterArticle,verifiedIds:string[]=[]){
 const verified=verifiedIds.map(starterById).filter((candidate):candidate is StarterEntry=>!!candidate&&candidate.id!==entry.id)
 return [...new Map([...verified,...related(entry)].map(card=>[card.id,card])).values()]
}

type CitizenTopicLink={id:string;question:{subject:string;intent:string};state:string;rankedAuthors:number|null}
function StarterCitizenTopic({id}:{id:string}){
 const rs=useStarterRead<{topic:CitizenTopicLink|null}>('/api/v2/starter/'+encodeURIComponent(id)+'/citizen-topic')
 const topic=rs?.value?.topic
 return <section className="panel" aria-label="시민 통합 순위">
  <h2>시민 통합 순위</h2>
  {!rs?<p role="status">연결된 통합 순위를 확인 중입니다.</p>:rs.failed?<p>통합 순위를 불러오지 못했습니다.</p>:topic?
   <><p>{topic.question.subject} · {topic.question.intent}</p><p className="muted">{topic.state==='live'?(topic.rankedAuthors===null?'대표 참여 수 확인 중':('대표 순위를 제출한 '+topic.rankedAuthors+'명 기준')):topic.state==='updating'?'집계 갱신 중입니다.':'잠정 주제입니다. 공개 순위가 아직 확정되지 않았습니다.'}</p>
    <Link className="textlink" href={'/v2/topic/'+encodeURIComponent(topic.id)}>시민 통합 주제 보기 <ChevronRight size={15}/></Link></>:<p className="muted">아직 연결된 시민 통합 순위가 없습니다.</p>}
 </section>
}
type ReaderPost={id:string;title:string;handle:string;display_name?:string;slug:string}
function StarterReaderPosts({id}:{id:string}){
 const rs=useStarterRead<ReaderPost[]>('/api/v2/starter/'+encodeURIComponent(id)+'/posts')
 return <section className="panel" aria-label="이 글에서 출발한 개인 랭킹"><h2>이 글에서 출발한 개인 랭킹</h2>
  <p className="muted">공개 승인된 글만 표시하며, 통합 순위 집계와는 별개입니다.</p>
  {!rs?<p role="status">공개 글을 불러오는 중입니다.</p>:rs.failed?<p role="status">공개 글을 불러오지 못했습니다.</p>
   :rs.value?.length?<ul>{rs.value.map(post=><li key={post.id}><Link className="textlink" href={'/v2/post/'+encodeURIComponent(post.handle)+'/'+encodeURIComponent(post.slug)}>{post.title}</Link> <small>{displayAuthorName(post.handle,post.display_name)}</small></li>)}</ul>
   :<p>아직 공개된 개인 랭킹이 없습니다.</p>}
 </section>
}

export function StarterCatalog({id,initialQuery='',fromDb=false,verifiedIds,initialArticle}:{id?:string;initialQuery?:string;fromDb?:boolean;verifiedIds?:string[];initialArticle?:StarterArticle}){
 const [category,setCategory]=useState(''),[query,setQuery]=useState(initialQuery),[kind,setKind]=useState(''),[page,setPage]=useState(1)
 const entry=starterById(id);const categories=[...new Set(starterEntries.map(x=>x.category))]
 const filtered=useMemo(()=>starterEntries.filter(x=>(!category||x.category===category)&&(!kind||x.type===kind)&&(!query||[x.title,x.category,x.criteria,...x.items.map(i=>i.label)].join(' ').toLowerCase().includes(query.toLowerCase()))),[category,kind,query])
 const params=new URLSearchParams({q:query,category,kind,offset:String((page-1)*PAGE),limit:String(PAGE)})
 const dbPage=useStarterRead<CatalogPage>(fromDb&&!id?'/api/v2/starter?'+params:'',160)
 const dbDetail=useStarterRead<StarterArticle>(fromDb&&id&&!initialArticle?'/api/v2/starter/'+encodeURIComponent(id):'')
 if(fromDb&&id){
  if(initialArticle)return <Detail entry={initialArticle} fromDb verifiedIds={verifiedIds}/>
  if(!dbDetail)return <div className="panel" role="status">콘텐츠를 불러오는 중입니다.</div>
  if(dbDetail.failed||!dbDetail.value)return <div className="panel">콘텐츠를 불러올 수 없습니다. <Link href="/v2/starter">목록으로</Link></div>
  return <Detail entry={dbDetail.value} fromDb verifiedIds={verifiedIds}/>
 }
 if(id&&!entry)return <div className="panel">콘텐츠를 찾을 수 없습니다. <Link href="/v2/starter">목록으로</Link></div>
 if(entry)return <Detail entry={entry}/>
 const total=fromDb?dbPage?.value?.total??0:filtered.length
 const pages=Math.max(1,Math.ceil(total/PAGE)),current=fromDb?page:Math.min(page,pages)
 const cards=fromDb?dbPage?.value?.items??[]:filtered.slice((current-1)*PAGE,current*PAGE)
 return <section className="rw-discovery"><div className="rw-discover-heading"><span className="eyebrow">EXPLORE RANKINGS</span><h1>세상의 모든 랭킹</h1><p>취향을 발견하고, 새로운 주제에 참여해 보세요.</p></div><div className="rw-discovery-controls"><div className="rw-discovery-search"><Search size={19}/><input id="starter-search" aria-label="콘텐츠 검색" value={query} maxLength={200} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="궁금한 주제 또는 항목 검색"/></div><select id="starter-category" aria-label="분야" value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">전체 분야</option>{categories.map(c=><option key={c}>{c}</option>)}</select><select id="starter-kind" aria-label="유형" value={kind} onChange={e=>{setKind(e.target.value);setPage(1)}}><option value="">모든 유형</option><option>객관</option><option>편집</option><option>참여</option></select></div><div className="rw-category-chips"><button onClick={()=>{setCategory('');setPage(1)}} className={!category?'active':''}>전체</button>{categories.map(c=><button key={c} onClick={()=>{setCategory(c);setPage(1)}} className={c===category?'active':''}>{c}</button>)}</div><div className="rw-result-count"><b>총 {total}개 콘텐츠</b><span>{current} / {pages} 페이지</span></div><div className="rw-discovery-grid">{cards.map(x=><Card key={x.id} entry={x}/>)}</div>{fromDb&&!dbPage?<div className="panel" role="status">콘텐츠를 불러오는 중입니다.</div>:fromDb&&dbPage?.failed?<div className="panel" role="status">콘텐츠를 불러올 수 없습니다.</div>:!total&&<div className="panel">검색 결과가 없습니다.</div>}<div className="rw-pagination"><button className="btn secondary" disabled={current<=1} onClick={()=>{setPage(current-1);window.scrollTo(0,0)}}><ChevronLeft size={16}/> 이전</button><span>{current} / {pages}</span><button className="btn secondary" disabled={current>=pages} onClick={()=>{setPage(current+1);window.scrollTo(0,0)}}>다음 <ChevronRight size={16}/></button></div></section>
}
export function StarterHome(){
 const picks=['RW001','RW493','RW198','RW103','RW553','RW588'].map(starterById).filter((x):x is StarterEntry=>!!x)
 return <section className="rw-home-content"><div className="sectionhead"><h2>랭킹위키 콘텐츠</h2><Link className="textlink" href="/v2/starter">전체 {starterEntries.length}개 보기 →</Link></div><div className="rw-discovery-grid">{picks.map(x=><Card key={x.id} entry={x}/>)}</div></section>
}
