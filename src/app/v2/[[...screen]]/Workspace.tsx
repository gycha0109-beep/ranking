'use client'
import Link from '@/components/RankingLink'
import PurchaseAffiliate from '@/components/ads/PurchaseAffiliate'
import type { PurchaseLink } from '@/lib/v2/purchase-affiliate'
import AdSensePlacement from '@/components/ads/AdSensePlacement'
import type { AdSensePlacementConfig } from '@/lib/v2/adsense-config'
import { displayAuthorName } from '@/lib/v2/author-display'
import { normalizedEntryLabel } from '@/lib/v2/entry-label'
import RankingEditorImage,{MemberImage,memberImageUrl,type BulkPhotoTask} from './RankingEditorImage'
import Image from 'next/image'
import SafeImage from '@/components/SafeImage'
import { recordV2Analytics, V2LaunchAnalytics } from '@/components/telemetry/V2LaunchAnalytics'
import {signOutV2} from './account-actions'
import {submitCloudflareAuth} from '@/lib/v2/cloudflare-auth-client'
import type {StarterArticle, StarterEntry, PreviewDetailData} from './StarterContent'
import {useStarterReferenceRelated} from './starter-read'
import {lazy, Suspense} from 'react'
const StarterCatalog=lazy(()=>import('./StarterContent').then(module=>({default:module.StarterCatalog})))
const StarterHome=lazy(()=>process.env.NODE_ENV==='development' ? import('./StarterContent').then(module=>({default:module.StarterHome})) : import('./StarterHomeCompact').then(module=>({default:module.StarterHome})))
const StarterRelated=lazy(()=>import('./StarterContent').then(module=>({default:module.StarterRelated})))
const SavedStarterArticles=lazy(()=>import('./StarterContent').then(module=>({default:module.SavedStarterArticles})))
import {House,Grid2X2,Layers,Sparkles,Users,Bookmark,Bell,UserRound,Search,Plus,ChevronRight,Flame,ArrowRight,ListOrdered,TrendingUp,Trophy,Hash} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

type Q={subject:string;intent:string;limits?:Record<string,{kind:string;value?:string}>}
type Entry={item_id?:string|null;proposal_id?:string|null;label:string;note?:string;pending_discriminator?:string;image_id?:string|null;local_id?:string}
type AuthorIdentity={handle:string|null;display_name:string;recovery_key?:string}
type Post={cover_image_id?:string|null;category_hint?:string;display_name?:string;reason?:string;id:string;handle:string;slug:string;version_id:string;title:string;criteria_text:string;published_at?:string;preview?:string[];topic_id?:string;body?:string;entries?:Entry[];selected?:boolean}
type Topic={id:string;question:Q;member_count:number;state:string;preview:{label:string;rank:number}[]}
type TopicDetail={id:string;question:Q;memberCount:number;state:string;posts:Post[];relatedTopicIds:string[];ranking:null|{rankedAuthorCount:number;items:{id:string;rank:number|null;support:number;scoreExact:string|null;status:string}[]}}
type Browse={topics:Topic[];posts:Post[]}
type Draft={cover_image_id?:string|null;category_hint?:string;revision:number;title:string;criteria_text:string;body:string;requested_visibility:string;entries:Entry[];latest_decision?:string;visibility?:string;lifecycle:string;slug:string}
type MyPost={id:string;title:string;revision:number;slug:string;decision:string|null;lifecycle:string;visibility:string;published_version_id:string|null}
type Item={id:string;title:string;item_type:string}
const blank:Browse={posts:[],topics:[]}
const path=(s='')=>'/v2'+(s?'/'+s:'')
const postPath=(p:Pick<Post,'handle'|'slug'>)=>path('post/'+encodeURIComponent(p.handle)+'/'+encodeURIComponent(p.slug))
const topicTitle=(q:Q)=>q.subject+' · '+q.intent
const stateLabel=(s:string)=>({live:'통합 랭킹',provisional:'잠정 주제',updating:'집계 갱신 중',pending:'검수 대기',approved:'공개 승인',private:'비공개',rejected:'반려',hidden:'숨김'}[s]??'초안')
class ApiError extends Error { constructor(readonly status:number,readonly code:string){super(code)} }
async function api<T>(url:string,method='GET',body?:unknown,headers:Record<string,string>={}):Promise<T>{
  const r=await fetch('/api/v2/'+url,{method,credentials:'same-origin',cache:'no-store',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})})
  const j=await r.json()
  if(!r.ok)throw new ApiError(r.status,j.error??'ERROR')
  return j.data as T
}
function message(e:unknown){if(e instanceof ApiError){if(e.status===401)return '로그인이 필요합니다.';if(e.status===403)return '접근할 수 없거나 권한이 없습니다.';if(e.status===409)return '다른 수정과 충돌했습니다. 새로고침 후 다시 시도하세요.';if(e.status===422)return '입력 내용을 확인해 주세요.';if(e.status===404)return '내용을 찾을 수 없거나 기능이 비활성화되어 있습니다.'}return '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'}
function useLoad<T>(url:string){
  const [state,setState]=useState<{value:T|null;error:string;loading:boolean}>({value:null,error:'',loading:true})
  useEffect(()=>{if(!url)return;let live=true;api<T>(url).then(value=>{if(live)setState({value,error:'',loading:false})}).catch(e=>{if(live)setState({value:null,error:message(e),loading:false})});return()=>{live=false}},[url])
  return url?state:{value:null,error:'',loading:false}
}
function Empty({title,detail}:{title:string;detail?:string}){return <div className="empty"><h3>{title}</h3>{detail&&<p>{detail}</p>}</div>}
function Notice({children}:{children:ReactNode}){return <div className="notice" role="status">{children}</div>}
function Person({handle,displayName}:{handle?:string;displayName?:string}){
 const name=displayAuthorName(handle,displayName)
 const label=<><span className="avatar">{Array.from(name)[0]?.toUpperCase()}</span><span>{name}</span></>
 return handle?<Link className="person" href={path('profile/'+encodeURIComponent(handle))}>{label}</Link>:<span className="person">{label}</span>
}
type VisualItem={label:string;rank?:number;image_url?:string|null;count?:number;id?:string}
type TopicVisual={items:VisualItem[];choices:VisualItem[];first_choice_total:number}
type Visuals={posts:Record<string,VisualItem[]>;topics:Record<string,TopicVisual>}
function Cover({item,index=0,number=false}:{item:VisualItem;index?:number;number?:boolean}){
 return <div className={'visualcover shade-'+(index%4)}>{item.image_url?<SafeImage src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="coverimage"/>:<div className="coverfallback" aria-hidden="true"><Hash size={42} strokeWidth={1.4}/></div>}{number&&<span className={'position pos-'+(item.rank??index+1)}>{item.rank??index+1}위</span>}<span className="coverlabel">{item.label}</span></div>
}
function TopicCard({t,visual}:{t:Topic;visual?:TopicVisual}){
 const item:VisualItem|undefined=visual?.items[0]??t.preview[0]
 return <Link className="topiccard" href={path('topic/'+t.id)}><div className="topic-art">{item?.image_url?<SafeImage src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="coverimage"/>:null}<span className="topic-subject">{t.question.subject}</span></div><div className="topic-body"><h3>{topicTitle(t.question)}</h3>{item&&<div className="topic-leader"><span>{item.rank??1}위</span> {item.label}</div>}<small><Users size={14}/> 참여 랭킹 {t.member_count}개 <span className="tag">{stateLabel(t.state)}</span></small></div></Link>
}
function PostCard({p,visual,compact=false}:{p:Post;visual?:VisualItem[];compact?:boolean}){
 const items=visual?.length?visual:(p.preview??[]).slice(0,3).map((label,index)=>({label,rank:index+1}))
 return <article className={'postcard '+(compact?'compact-post':'')}><div className="posttop"><Person handle={p.handle} displayName={p.display_name}/><span className="tag">{p.selected?'대표 랭킹':'개인 랭킹'}</span></div>{p.cover_image_id&&<Link href={postPath(p)}><MemberImage id={p.cover_image_id} alt={p.title+' 대표 사진'} className="member-feed-cover"/></Link>}{compact&&!p.cover_image_id&&!!items.length&&<div className="postcovers" style={{gridTemplateColumns:"repeat("+Math.min(items.length,3)+",minmax(0,1fr))"}}>{items.map((s,i)=><Link key={i} href={postPath(p)}><Cover item={s} index={i} number/></Link>)}</div>}<Link className="post-title" href={postPath(p)}>{p.title}</Link>{!compact&&<p className="post-desc">{p.criteria_text}</p>}{!compact&&!p.cover_image_id&&!!items.length&&<div className="postcovers" style={{gridTemplateColumns:"repeat("+Math.min(items.length,3)+",minmax(0,1fr))"}}>{items.map((s,i)=><Link key={i} href={postPath(p)}><Cover item={s} index={i} number/></Link>)}</div>}<div className="postfoot"><small>{p.reason==='followed_author'?'팔로우한 작성자 · ':p.reason==='shared_items'?'공통 항목 · ':''}{p.published_at?new Date(p.published_at).toLocaleDateString('ko-KR'):''}</small><Link className="textlink" href={p.topic_id?path('topic/'+p.topic_id):postPath(p)}>{p.topic_id?'주제로 이동':'랭킹 보기'} <ChevronRight size={14}/></Link></div></article>
}
function Feed({posts,visuals,compact=false,mediaEnabled=false}:{posts:Post[];visuals?:Record<string,VisualItem[]>;compact?:boolean;mediaEnabled?:boolean}){const versions=[...new Set(posts.map(p=>p.version_id).filter(Boolean))].slice(0,24);const covers=useLoad<Record<string,string>>(mediaEnabled&&versions.length?'media-covers?versions='+encodeURIComponent(versions.join(',')):'');return <div className={'feed '+(compact?'feed-grid':'')}>{posts.length?posts.map(p=><PostCard key={p.id} p={{...p,cover_image_id:covers.value?.[p.version_id]??p.cover_image_id}} visual={visuals?.[p.version_id]} compact={compact}/>):<Empty title="아직 공개 랭킹이 없습니다" detail="새로운 랭킹을 작성해 보세요."/>}</div>}
function Debate({topic,visual}:{topic?:Topic;visual?:TopicVisual}){
 const choices=visual?.choices??[],total=visual?.first_choice_total??0
 if(!topic||choices.length<2||total<3)return <section className="panel debate"><div className="section-label"><Flame size={22}/> 뜨거운 논쟁</div><div className="debate-empty"><ListOrdered size={36} strokeWidth={1.4}/><h3>당신의 1위는?</h3><p>다른 사람의 순위를 확인하고, 나만의 기준으로 랭킹을 만들어 보세요.</p><Link className="btn secondary" href={path('create')}>랭킹 만들기 <ArrowRight size={15}/></Link></div></section>
 const percentages=choices.map(x=>(x.count??0)/total*100)
 return <section className="panel debate"><div className="panelhead"><div className="section-label"><Flame size={21}/> 뜨거운 논쟁</div><Link className="textlink" href={path('topic/'+topic.id)}>전체 보기 <ChevronRight size={14}/></Link></div><h3>{topicTitle(topic.question)}</h3><p className="muted debate-sub">대표 랭킹의 1위 선택이 갈린 주제</p><div className="duel"><Cover item={choices[0]} index={1}/><span className="versus">VS</span><Cover item={choices[1]} index={2}/></div><p className="choice-title">1위 선택 비율</p><div className="choicebar"><span style={{width:percentages[0]+'%'}}>{Math.round(percentages[0])}%</span><span style={{width:percentages[1]+'%'}}>{Math.round(percentages[1])}%</span>{total>(choices[0].count??0)+(choices[1].count??0)&&<span className="otherchoice" title="기타 선택"/>}</div><div className="debate-foot"><Users size={16}/> 확인된 1위 선택 {total}개</div></section>
}
function BrowseView({data,discover,search,starterEnabled=false,starterDbEnabled=false,feedError='',feedLoading=false,mediaEnabled=false}:{mediaEnabled?:boolean;data:Browse;discover:boolean;search:string;starterEnabled?:boolean;starterDbEnabled?:boolean;feedError?:string;feedLoading?:boolean}){
 const t=data.topics.find(t=>t.state==='live')??data.topics[0]
 const vs=data.posts.slice(0,24).map(x=>x.version_id).filter(Boolean).join(',')
 const ts=data.topics.slice(0,6).map(x=>x.id).join(',')
 const result=useLoad<Visuals>(vs||ts?'home-visuals?versions='+encodeURIComponent(vs)+'&topics='+encodeURIComponent(ts):'')
 const visuals=result.value
 const isHome=!discover&&!search
 const debateTopic=data.topics.slice(0,6).find(x=>x.id!==t?.id&&(visuals?.topics[x.id]?.choices.length??0)>1)??data.topics.slice(0,6).find(x=>(visuals?.topics[x.id]?.choices.length??0)>1)
 const homeCards=data.topics.filter(x=>x.id!==t?.id&&x.id!==debateTopic?.id).slice(0,3)
 const featured:VisualItem[]=t?(visuals?.topics[t.id]?.items.length?visuals.topics[t.id].items:t.preview):[]
 return <><div className={'welcome '+(isHome?'home-welcome':'')}><div><h1>{search?'“'+search+'” 검색 결과':discover?'세상의 모든 주제를 탐색':'세상의 취향을 발견하세요.'}</h1>{!isHome&&<p>다른 사람이 만든 랭킹과 다양한 주제를 찾아보세요.</p>}</div>{isHome&&<Link className="textlink" href={path('discover')}>주제 탐색 <ChevronRight size={16}/></Link>}</div>
 {isHome&&(!starterEnabled||!!t)&&<div className="hero-grid">{t?<section className="hero featured-hero">{featured[0]?.image_url&&<SafeImage src={featured[0].image_url} alt="" referrerPolicy="no-referrer" className="hero-backdrop"/>}<div className="hero-content"><div className="hero-kicker"><Trophy size={18}/> 오늘의 랭킹 <span>{stateLabel(t.state)}</span></div><h2>{topicTitle(t.question)}</h2><p>서로 다른 취향이 모여 완성되는 순위</p><div className="hero-covers" style={{gridTemplateColumns:featured.length?"repeat("+Math.min(featured.length,3)+",minmax(0,1fr))":undefined}}>{featured.length?featured.map((item,i)=><Link key={i} href={path('topic/'+t.id)}><Cover item={item} index={i} number/></Link>):<div className="hero-no-rank">아직 통합 순위가 확정되지 않았습니다.</div>}</div><div className="hero-footer"><span><Users size={17}/> 참여 랭킹 {t.member_count}개</span><Link className="btn primary" href={t.state==='live'?path('create-topic/'+t.id):path('topic/'+t.id)}>{t.state==='live'?'내 순위 만들기':'주제에 참여하기'} <ArrowRight size={16}/></Link></div></div></section>:<section className="hero featured-hero"><div className="hero-content"><div className="hero-kicker"><Trophy size={18}/> 오늘의 랭킹</div><h2>세상의 모든 취향, 첫 번째 순위부터.</h2><p>당신만의 기준을 담아 첫 랭킹을 만들어 보세요.</p><Link className="btn primary" href={path('create')}>랭킹 만들기 <ArrowRight size={16}/></Link></div></section>}<Debate topic={debateTopic} visual={debateTopic?visuals?.topics[debateTopic.id]:undefined}/></div>}
 {starterEnabled&&isHome&&<StarterHome/>}{starterEnabled&&!isHome&&<StarterCatalog key={search} initialQuery={search} fromDb={starterDbEnabled} nested/>}
 {feedLoading?<Empty title="시민 랭킹을 불러오는 중"/>:feedError?<Notice>시민 랭킹을 불러오지 못했습니다. {starterEnabled?'편집 콘텐츠는 위에서 찾아볼 수 있습니다.':''}</Notice>:<>
 <div className="sectionhead"><h2><TrendingUp size={23}/>{discover||search?'발견한 주제':'시민 참여 랭킹'}</h2>{isHome&&<Link className="textlink" href={path('discover')}>더 많은 랭킹 보기 <ChevronRight size={16}/></Link>}</div>
 {data.topics.length?<div className="topicgrid">{(isHome&&homeCards.length?homeCards:isHome?data.topics.slice(0,3):data.topics).map(x=><TopicCard key={x.id} t={x} visual={visuals?.topics[x.id]}/>)}</div>:<Empty title="아직 주제가 없습니다" detail="게시글의 평가 기준이 확인되면 새 주제가 만들어집니다."/>}
 <div className="sectionhead feed-heading"><h2><Users size={23}/> 다른 사람의 랭킹</h2><div className="tabs"><button className="active">최신</button><Link href={path('recommended')}>추천</Link><Link href={path('following')}>팔로잉</Link></div></div><Feed mediaEnabled={mediaEnabled} posts={data.posts} visuals={visuals?.posts} compact/></>}</>
}

function Share(){const [done,setDone]=useState(false);return <button className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(location.href);setDone(true);recordV2Analytics({event:'link_copied'})}catch{setDone(false)}}}>{done?'링크 복사됨':'↗ 공유'}</button>}
function TopicStarterSources({id}:{id:string}){
 const {value}=useLoad<{id:string;title:string}[]>('topics/'+encodeURIComponent(id)+'/starter-sources')
 if(!value?.length)return null
 return <section className="panel" aria-label="이 주제로 이끈 참여 글" style={{marginTop:16}}>
  <h2>이 주제로 이끈 참여 글</h2>
  <p className="muted">같은 기준으로 연결을 승인받은 원본 콘텐츠입니다.</p>
  <ul>{value.map(entry=><li key={entry.id}><Link className="textlink" href={path('starter/'+encodeURIComponent(entry.id.toLowerCase()))}>{entry.title}</Link></li>)}</ul>
 </section>
}
function TopicView({id,topics,starterDbEnabled=false,mediaEnabled=false}:{id:string;topics:Topic[];starterDbEnabled?:boolean;mediaEnabled?:boolean}){
  const result=useLoad<TopicDetail>('topics/'+id)
  const labels=useLoad<Record<string,string>>('topics/'+id+'/labels')
  const [tab,setTab]=useState('집계 참여')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const router=useRouter()
  async function rerank(p:Post){setBusy(true);try{const full=await api<Post>('users/'+p.handle+'/posts/'+p.slug);await fork(full,router.push)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  if(result.loading)return <Empty title="주제를 불러오는 중입니다."/>
  const t=result.value;if(!t)return <Notice>{result.error}</Notice>
  const related=topics.filter(x=>t.relatedTopicIds.includes(x.id))
  const ranked=t.ranking?.items.filter(item=>item.status==='ranked'&&item.rank!==null)??[]
  async function withdraw(){setBusy(true);try{await api('topics/'+id+'/contribution','PUT',{post_id:null});location.reload()}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  return <><div className="crumb"><Link href={path()}>홈</Link> › 주제 스레드</div><section className="topicheader"><div className="topicbanner"><span className="tag">{stateLabel(t.state)}</span></div><div className="topicheaderbody"><div className="eyebrow">참여로 만들어지는 순위</div><h1>{topicTitle(t.question)}</h1><div className="stats"><span><b>{t.memberCount}</b>개 공개 글</span><span><b>{t.ranking?.rankedAuthorCount??0}</b>명 집계 참여</span></div><div className="headeractions"><button className="btn primary" disabled={busy||!t.posts.length} onClick={()=>{if(t.state==='live')router.push(path('create-topic/'+id));else void rerank(t.posts[0])}}>⑂ 내 기준으로 순위 만들기</button><Share/><button className="btn" disabled={busy} onClick={withdraw}>내 기여 철회</button></div>{notice&&<Notice>{notice}</Notice>}</div></section>{starterDbEnabled&&<TopicStarterSources id={id}/>}<div className="sectionhead"><div><h2>통합 순위</h2><p>평가 기준: {t.question.intent}</p></div></div><div className="panel"><div className="panelhead"><h3>현재 순위</h3><span className="tag green">{stateLabel(t.state)}</span></div>{t.state==='updating'?<Empty title="집계를 갱신하고 있습니다"/>:!ranked.length?<Empty title="아직 통합 순위가 없습니다" detail="비교 가능한 독립 작성자 3명 이상의 참여가 필요합니다."/>:ranked.map(r=><div className="rankrow" key={r.id}><span className="rankno">{r.rank??'–'}</span><span className="rankthumb">{r.rank??'?'}</span><div><Link className="rankname textlink" href={path("item/"+r.id)}>{labels.value?.[r.id]??'항목 정보 불러오는 중'}</Link><small>{r.support}개 랭킹에 등장</small></div><small>{r.rank===null?'비교 부족':r.scoreExact}</small></div>)}</div><div className="sectionhead"><h2>이 주제의 랭킹 스레드</h2></div><div className="tabs">{['집계 참여','관련 랭킹','집계 정보'].map(x=><button className={tab===x?'active':''} key={x} onClick={()=>setTab(x)}>{x}</button>)}</div>{tab==='집계 정보'?<div className="panel"><h3>집계 원칙</h3><p className="post-desc">같은 질문만 통합하고 작성자당 대표 랭킹 한 개를 반영합니다. 미기재 항목을 낮은 평가로 취급하지 않습니다. 현재는 검수된 평가 기준에 한해 집계합니다.</p><pre className="reviewjson">{JSON.stringify(t.question.limits,null,2)}</pre></div>:tab==='관련 랭킹'?related.length?<div className="topicgrid">{related.map(x=><TopicCard key={x.id} t={x}/>)}</div>:<Empty title="관련 주제가 아직 없습니다"/>:<><Feed mediaEnabled={mediaEnabled} posts={t.posts.filter(p=>p.selected)}/><div className="sectionhead"><h3>같은 질문의 개인 랭킹</h3></div><Feed mediaEnabled={mediaEnabled} posts={t.posts.filter(p=>!p.selected)}/></>}</>
}
async function fork(p:Post,push:(url:string)=>void){
  const slug='rank-'+crypto.randomUUID()
  const id=await api<string>('posts/'+p.id+'/fork','POST',{slug,version_id:p.version_id},{'Idempotency-Key':slug})
  recordV2Analytics({event:'ranking_created'})
  push(path('edit/'+id))
}
function StarterOriginLink({postId}:{postId:string}){
 const {value}=useLoad<{id:string;title:string}>('starter/origin/'+encodeURIComponent(postId))
 if(!value)return null
 return <div className="panel"><small>출발한 콘텐츠</small> <Link className="textlink" href={'/v2/starter/'+encodeURIComponent(value.id.toLowerCase())}>{value.title}</Link></div>
}
function PostView({handle,slug,topics,starterDbEnabled=false,mediaEnabled=false}:{handle:string;slug:string;topics:Topic[];starterDbEnabled?:boolean;mediaEnabled?:boolean}){
  const r=useLoad<Post>('users/'+encodeURIComponent(handle)+'/posts/'+encodeURIComponent(slug))
  const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const router=useRouter()
  if(r.loading)return <Empty title="랭킹을 불러오는 중입니다."/>
  const p=r.value;if(!p)return <Notice>{r.error}</Notice>
  // Public list membership is available for current browse results; detailed participation may require the topic page.
  const share=async()=>{setBusy(true);try{await fork(p,router.push)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  async function select(id:string){if(!p)return;setBusy(true);try{await api('topics/'+id+'/contribution','PUT',{post_id:p.id});recordV2Analytics({event:'civic_participation'});router.push(path('topic/'+id))}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  return <><div className="crumb"><Link href={path()}>홈</Link> › 개인 랭킹</div><article className="topicheader detailbody"><div className="posttop"><Person handle={p.handle} displayName={p.display_name}/><span className="tag">개인 랭킹</span></div><h1>{p.title}</h1>{p.category_hint&&<small>{p.category_hint}</small>}{p.cover_image_id&&<MemberImage key={p.cover_image_id} id={p.cover_image_id} alt={p.title+' 대표 사진'} className="member-post-cover"/>}<p className="post-desc">{p.body}</p><p className="muted">평가 기준 · {p.criteria_text}</p>{p.entries?.map((e,i)=><div className="rankrow" key={i}><span className="rankno">{i+1}</span>{e.image_id?<MemberImage key={e.image_id} id={e.image_id} alt={e.label} className="member-post-entry-photo"/>:<span className="rankthumb">{i+1}</span>}<div><div className="rankname">{e.item_id?<Link className="textlink" href={path("item/"+e.item_id)}>{e.label}</Link>:e.label}</div><small>{e.note}</small></div></div>)}<div className="headeractions"><button disabled={busy} className="btn primary" onClick={share}>⑂ 내 순위로 다시 만들기</button><Share/></div>{notice&&<Notice>{notice} <Link className="textlink" href={path('mine')}>내 랭킹</Link></Notice>}</article>{starterDbEnabled&&<StarterOriginLink postId={p.id}/>}<FollowButton handle={p.handle}/><ReportButton kind="post" target={p.version_id}/><AuthorDeclaration post={p}/><PostCommunity version={p.version_id}/><RelatedPosts version={p.version_id} mediaEnabled={mediaEnabled}/><div className="sectionhead"><h2>연결된 주제</h2></div>{p.topic_id?<div className="panel"><Link className="textlink" href={path('topic/'+p.topic_id)}>{topics.find(x=>x.id===p.topic_id)?topicTitle(topics.find(x=>x.id===p.topic_id)!.question):'통합 주제 보기'} →</Link><div className="headeractions"><button disabled={busy} className="btn" onClick={()=>select(p.topic_id!)}>내 대표 랭킹으로 참여</button></div></div>:<Empty title="아직 연결된 주제가 없습니다" detail="평가 기준 확인 후 주제가 연결됩니다."/>}</>
}
function Profile({handle,mediaEnabled=false}:{handle:string;mediaEnabled?:boolean}){
 const r=useLoad<Post[]>('users/'+encodeURIComponent(handle)+'/posts')
 const identity=useLoad<AuthorIdentity>('me/identity')
 const name=displayAuthorName(handle,identity.value?.handle===handle?identity.value.display_name:r.value?.[0]?.display_name)
 return <><div className="topicheader"><div className="profilebanner"/><div className="profileintro"><span className="avatar">{Array.from(name)[0]?.toUpperCase()}</span><h1>{name}</h1><FollowButton handle={handle}/><div className="stats"><span><b>{r.value?.length??0}</b>개 공개 랭킹 (현재 목록)</span></div></div></div><div className="sectionhead"><h2>공개 랭킹 모음</h2></div>{r.loading?<Empty title="불러오는 중"/>:r.error?<Notice>{r.error}</Notice>:<Feed mediaEnabled={mediaEnabled} posts={r.value??[]}/>}</>
}
function AccountSignOut({cloudflareAuth}:{cloudflareAuth:boolean}){const [busy,setBusy]=useState(false),[error,setError]=useState(false);async function leave(){setBusy(true);setError(false);try{const result=await (cloudflareAuth?submitCloudflareAuth('signout'):signOutV2());if(!result.ok){setError(true);setBusy(false);return}window.location.replace('/v2')}catch{setError(true);setBusy(false)}}return <div><button type="button" className="btn" disabled={busy} onClick={leave}>{busy?'로그아웃 중…':'로그아웃'}</button>{error&&<Notice>로그아웃하지 못했습니다. 다시 시도해 주세요.</Notice>}</div>}
function Mine({cloudflareAuth}:{cloudflareAuth:boolean}){
 const identity=useLoad<AuthorIdentity>('me/identity'), r=useLoad<MyPost[]>('posts')
 return <><div className="welcome"><div><h1>내 랭킹 블로그</h1><p>초안과 공개 게시글을 관리합니다.</p></div><div className="headeractions"><Link className="btn primary" href={path('create')}>+ 작성</Link>{identity.value&&<AccountSignOut cloudflareAuth={cloudflareAuth}/>}</div></div>{identity.loading?<Empty title="불러오는 중"/>:identity.error?<Notice>{identity.error} <Link className="textlink" href="/login?next=%2Fv2%2Fmine">로그인</Link></Notice>:identity.value?<div className="panel rw-my-identity"><div className="rw-my-banner" aria-hidden="true"/><Person handle={identity.value.handle??undefined} displayName={identity.value.display_name}/>{identity.value.handle&&<Link className="textlink" href={path('profile/'+identity.value.handle)}>공개 블로그 보기 →</Link>}</div>:null}<div className="sectionhead rw-my-tabs"><h2>내 게시글</h2><Link className="btn" href={path("taste")}>나의 취향</Link><Link className="btn" href={path("saved")}>☆ 저장한 랭킹</Link></div>{r.error?<Notice>{r.error}</Notice>:<div className="panel rw-my-posts">{r.value?.length?r.value.map(p=><div key={p.id} className="draftrow"><div><h3>{p.title||'제목 없는 랭킹'}</h3><small>{stateLabel(p.lifecycle==='hidden'?'hidden':p.decision??'draft')}</small></div><Link className="btn" href={path('edit/'+p.id)}>수정</Link>{identity.value?.handle&&p.published_version_id&&<Link className="textlink" href={postPath({handle:identity.value.handle,slug:p.slug})}>보기</Link>}</div>):<Empty title="작성한 랭킹이 없습니다"/>}</div>}</>}

type EditorSnapshot={title:string;criteria:string;body:string;visibility:string;entries:Entry[];cover_image_id?:string|null;category_hint?:string}
type EditorBackup={account:string;path:string;at:number;revision:number;postId:string;requestKey:string;draft:EditorSnapshot}
const snapshotText=(v:EditorSnapshot)=>JSON.stringify(v)
function isEditorBackup(value:unknown):value is EditorBackup{
  if(!value||typeof value!=='object')return false
  const v=value as EditorBackup,d=v.draft
  return typeof v.account==='string'&&typeof v.path==='string'&&typeof v.at==='number'&&Number.isFinite(v.at)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&typeof v.postId==='string'&&typeof v.requestKey==='string'&&!!d&&typeof d.title==='string'&&d.title.length<=200&&typeof d.criteria==='string'&&d.criteria.length<=2000&&typeof d.body==='string'&&d.body.length<=12000&&['public','unlisted','private'].includes(d.visibility)&&Array.isArray(d.entries)&&d.entries.length<=30&&(d.cover_image_id==null||typeof d.cover_image_id==='string')&&(d.category_hint===undefined||typeof d.category_hint==='string'&&d.category_hint.length<=80)&&d.entries.every(e=>!!e&&typeof e.label==='string'&&e.label.length<=200&&(e.note===undefined||typeof e.note==='string')&&(e.pending_discriminator===undefined||typeof e.pending_discriminator==='string')&&(e.image_id==null||typeof e.image_id==='string'))
}
function Editor({id,topicSource,starter,linkStarter=false,mediaEnabled=false}:{id?:string;topicSource?:string;starter?:StarterEntry;linkStarter?:boolean;mediaEnabled?:boolean}){
  const router=useRouter(), identity=useLoad<AuthorIdentity>('me/identity')
  const [postId,setPostId]=useState(id??''),[revision,setRevision]=useState(0),[title,setTitle]=useState(starter?.title??''),[criteria,setCriteria]=useState(starter?.criteria??''),[body,setBody]=useState(''),[visibility,setVisibility]=useState('public'),[entries,setEntries]=useState<Entry[]>([]),[query,setQuery]=useState(''),[matches,setMatches]=useState<Item[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[hidden,setHidden]=useState(false),[loading,setLoading]=useState(!!id||!!topicSource),[prefillFailed,setPrefillFailed]=useState(false),[draftFailed,setDraftFailed]=useState(false)
  const [searchState,setSearchState]=useState<'idle'|'searching'|'empty'|'results'|'error'>('idle'),[starterSelection,setStarterSelection]=useState(''),[decision,setDecision]=useState<string|null>(null)
  const [expired,setExpired]=useState(false),[recovery,setRecovery]=useState<EditorBackup|null>(null),[recoveryReady,setRecoveryReady]=useState(false),[baseline,setBaseline]=useState(()=>snapshotText({title:starter?.title??'',criteria:starter?.criteria??'',body:'',visibility:'public',entries:[],cover_image_id:null,category_hint:starter?.category??''}))
  const [coverImage,setCoverImage]=useState<string|null>(null),[category,setCategory]=useState(starter?.category??''),[photoPending,setPhotoPending]=useState(0),[showPreview,setShowPreview]=useState(false),[expandedNote,setExpandedNote]=useState<string|null>(null)
  const [bulkQueue,setBulkQueue]=useState<(BulkPhotoTask&{row:string})[]>([]),[bulkProgress,setBulkProgress]=useState<{total:number;done:number}|null>(null),[bulkFailedRows,setBulkFailedRows]=useState<string[]>([])
  const bulkInput=useRef<HTMLInputElement>(null),listRef=useRef<HTMLDivElement>(null)
  const bulkActive=bulkQueue.length>0
  const lockedPhotos=photoPending>0||bulkActive
  const removedMedia=useRef(new Set<string>()),touchDrag=useRef<{key:string;x:number;y:number}|null>(null),[dragging,setDragging]=useState<string|null>(null)
  const leaveApproved=useRef(false),key=useRef(''),drag=useRef<number|null>(null),freshlyCreated=useRef(false),searchGeneration=useRef(0)
  const returnPath=id?path('edit/'+id):topicSource?path('create-topic/'+topicSource):starter?path('create-starter/'+starter.id.toLowerCase()):path('create')
  useEffect(()=>{if(!id)return;let live=true;api<Draft>('posts/'+id+'/draft').then(d=>{if(live){setTitle(d.title);setCriteria(d.criteria_text);setBody(d.body);setVisibility(d.requested_visibility);setEntries(d.entries);setCoverImage(d.cover_image_id??null);setCategory(d.category_hint??'');setRevision(d.revision);setHidden(d.lifecycle==='hidden');setDecision(d.latest_decision??null);setBaseline(snapshotText({title:d.title,criteria:d.criteria_text,body:d.body,visibility:d.requested_visibility,entries:d.entries,cover_image_id:d.cover_image_id??null,category_hint:d.category_hint??''}));setLoading(false)}}).catch(e=>{if(live){setNotice(message(e));setDraftFailed(true);if(e instanceof ApiError&&e.status===401)setExpired(true);setLoading(false)}});return()=>{live=false}},[id])
  useEffect(()=>{if(!topicSource)return;let live=true;api<{title:string;criteria_text:string;entries:Entry[]}>('topics/'+topicSource+'/prefill').then(d=>{if(live){setTitle(d.title);setCriteria(d.criteria_text);setEntries(d.entries);setBaseline(snapshotText({title:d.title,criteria:d.criteria_text,body:'',visibility:'public',entries:d.entries,cover_image_id:null,category_hint:''}));setLoading(false)}}).catch(e=>{if(live){setNotice(message(e));setPrefillFailed(true);setLoading(false)}});return()=>{live=false}},[topicSource])
  const draft:EditorSnapshot={title,criteria,body,visibility,entries,cover_image_id:coverImage,category_hint:category}
  const snapshot=snapshotText(draft), dirty=snapshot!==baseline
  const handle=identity.value?.recovery_key??identity.value?.handle
  const recoveryKey=handle?'rw-editor-recovery-v1:'+handle+':'+returnPath:''
  useEffect(()=>{
    setRecovery(null);setRecoveryReady(false)
    if(loading||identity.loading||!identity.value)return
    if(recoveryKey){try{
      const raw=sessionStorage.getItem(recoveryKey), saved:unknown=raw?JSON.parse(raw):null
      if(isEditorBackup(saved)&&saved.account===handle&&saved.path===returnPath&&Date.now()-saved.at<86400000&&snapshotText(saved.draft)!==baseline)setRecovery(saved)
      else if(raw)sessionStorage.removeItem(recoveryKey)
    }catch{/* A blocked browser store must not block editing. */}}
    setRecoveryReady(true)
  },[recoveryKey,loading,identity.loading,identity.value,returnPath,handle,baseline])
  const backup=useCallback(()=>{if(!recoveryKey||!handle)return false;try{sessionStorage.setItem(recoveryKey,JSON.stringify({account:handle,path:returnPath,at:Date.now(),revision,postId,requestKey:key.current,draft:JSON.parse(snapshot) as EditorSnapshot} satisfies EditorBackup));return true}catch{return false}},[recoveryKey,handle,returnPath,revision,postId,snapshot])
  function clearBackup(){if(recoveryKey){try{sessionStorage.removeItem(recoveryKey)}catch{/* optional storage */}}setRecovery(null)}
  useEffect(()=>{if(!recoveryReady||recovery)return;if(dirty)backup();else if(recoveryKey){try{sessionStorage.removeItem(recoveryKey)}catch{/* optional storage */}}},[dirty,recoveryReady,recovery,backup,recoveryKey])
  useEffect(()=>{
    if(!dirty)return
    const unload=(event:BeforeUnloadEvent)=>{backup();if(!leaveApproved.current){event.preventDefault();event.returnValue=''}}
    const click=(event:MouseEvent)=>{
      if(leaveApproved.current||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
      const anchor=(event.target as Element|null)?.closest?.('a[href]') as HTMLAnchorElement|null
      if(!anchor||anchor.target==='_blank'||anchor.hasAttribute('download'))return
      const target=new URL(anchor.href,location.href)
      if(target.origin!==location.origin||target.pathname===location.pathname&&target.search===location.search)return
      if(anchor.dataset.editorReauth==='true'){backup();leaveApproved.current=true;return}
      const saved=backup()
      if(!window.confirm(saved?'저장하지 않은 변경이 있습니다. 이 화면을 나가시겠습니까? 같은 계정의 이 탭에서 복구할 수 있습니다.':'저장하지 않은 변경이 있습니다. 이 화면을 나가면 변경을 잃을 수 있습니다. 계속하시겠습니까?')){event.preventDefault();event.stopPropagation()}else{leaveApproved.current=true;window.setTimeout(()=>{leaveApproved.current=false},1500)}
    }
    window.addEventListener('beforeunload',unload);document.addEventListener('click',click,true)
    return()=>{window.removeEventListener('beforeunload',unload);document.removeEventListener('click',click,true)}
  },[dirty,backup])
  function restoreBackup(){
    if(!recovery)return
    if(id&&recovery.revision!==revision&&!window.confirm('서버에 저장된 초안의 버전이 달라졌습니다. 복구본을 불러와 내용을 직접 비교하시겠습니까? 자동으로 저장되지는 않습니다.'))return
    const d=recovery.draft
    setTitle(d.title);setCriteria(d.criteria);setBody(d.body);setVisibility(d.visibility);setEntries(d.entries);setCoverImage(d.cover_image_id??null);setCategory(d.category_hint??'')
    if(!id&&recovery.postId){setPostId(recovery.postId);setRevision(recovery.revision)}
    if(!id&&recovery.requestKey)key.current=recovery.requestKey
    setRecovery(null);setNotice('이 탭에 보관된 작성 내용을 복구했습니다. 내용을 확인하고 저장해 주세요.')
  }
  function move(from:number,to:number){setEntries(old=>{if(to<0||to>=old.length||from===to)return old;const next=[...old];const [item]=next.splice(from,1);next.splice(to,0,item);return next})}
  function clearSearch(){searchGeneration.current++;setMatches([]);setSearchState('idle');setStarterSelection('')}
  function updateQuery(value:string){setQuery(value);clearSearch()}
  async function find(value=query.trim(),fromStarter=false){
    const term=value.trim()
    if(!term){setMatches([]);setSearchState('empty');return}
    const generation=++searchGeneration.current
    setNotice('');setMatches([]);setSearchState('searching')
    try{
      const rows=await api<Item[]>('items/suggest?q='+encodeURIComponent(term))
      if(generation!==searchGeneration.current)return
      setMatches(rows);setSearchState(rows.length?'results':'empty')
      if(fromStarter&&!rows.length)await propose(term,true)
    }catch(e){if(generation===searchGeneration.current){setSearchState('error');setNotice(message(e))}}
  }
  const alreadyAdded=(label:string)=>entries.some(x=>normalizedEntryLabel(x.label)===normalizedEntryLabel(label))
  function add(e:Entry){
    setEntries(old=>old.length>=30||old.some(x=>normalizedEntryLabel(x.label)===normalizedEntryLabel(e.label)||!!e.item_id&&x.item_id===e.item_id||!!e.proposal_id&&x.proposal_id===e.proposal_id)?old:[...old,e])
    setQuery('');clearSearch()
  }
  async function chooseStarter(label:string){
    if(busy||entries.length>=30||alreadyAdded(label))return
    setQuery(label);setStarterSelection(label);await find(label,true)
  }
  async function propose(label=query.trim(),fromStarter=false){
    if(!label.trim()||entries.length>=30)return
    if(alreadyAdded(label)){setNotice('이미 추가한 항목입니다.');return}
    add({label:label.trim(),note:'',local_id:crypto.randomUUID(),pending_discriminator:fromStarter&&starter?'starter:'+starter.id.toUpperCase():''})
  }
  async function persist(publish:boolean){
    if(busy||!!recovery||lockedPhotos)return
    if(publish&&(!title.trim()||entries.length<2)){setNotice('제목과 최소 2개 항목을 입력해 주세요.');return}
    if(entries.some(e=>!e.label.trim())){setNotice('이름이 비어 있는 항목을 입력하거나 제거해 주세요.');return}
    if(new Set(entries.map(e=>normalizedEntryLabel(e.label))).size!==entries.length){setNotice('중복 항목을 제거한 뒤 저장해 주세요.');return}
    setBusy(true);setNotice('');setExpired(false)
    try{
      let p=postId
      if(!p){if(!key.current)key.current='rank-'+crypto.randomUUID();p=await api<string>('posts','POST',{slug:key.current,...(linkStarter&&starter?{starter_id:starter.id}:{})},{'Idempotency-Key':key.current});setPostId(p);freshlyCreated.current=true}
      // The database deduplicates the same author/label/type/discriminator. No
      // request is made for transient entries before the user explicitly saves.
      const materialized:Entry[]=[]
      for(const entry of entries){
        if(entry.pending_discriminator!==undefined&&!entry.item_id&&!entry.proposal_id){
          const proposal=await api<string>('items/proposals','POST',{label:entry.label.trim(),type:'user-proposed',discriminator:entry.pending_discriminator})
          materialized.push({proposal_id:proposal,label:entry.label,note:entry.note??'',image_id:entry.image_id??null})
        }else materialized.push({item_id:entry.item_id??null,proposal_id:entry.proposal_id??null,label:entry.label,note:entry.note??'',image_id:entry.image_id??null})
      }
      setEntries(materialized)
      const savedCriteria=criteria.trim()||title.trim()
      const rev=await api<number>('posts/'+p+'/draft','PUT',{title,criteria_text:savedCriteria,body,locale:'ko-KR',visibility,entries:materialized.map(({image_id,...entry})=>mediaEnabled?{...entry,image_id}:entry),...(mediaEnabled?{cover_image_id:coverImage,category_hint:category}:{})},{'If-Match':String(revision)})
      setRevision(rev);setCriteria(savedCriteria)
      if(mediaEnabled&&removedMedia.current.size){
        const inUse=new Set([coverImage,...materialized.map(e=>e.image_id)].filter(Boolean))
        for(const mediaId of removedMedia.current){if(!inUse.has(mediaId)){try{const removed=await fetch('/api/v2/media/'+encodeURIComponent(mediaId),{method:'DELETE',credentials:'same-origin'});if(removed.ok||removed.status===404||removed.status===409)removedMedia.current.delete(mediaId)}catch{/* retry or server orphan cleanup */}}}
      }
      setBaseline(snapshotText({title,criteria:savedCriteria,body,visibility,entries:materialized,cover_image_id:coverImage,category_hint:category}));clearBackup()
      if(freshlyCreated.current){freshlyCreated.current=false;recordV2Analytics({event:'ranking_created'})}
      if(publish){const r=await api<{decision:string}>('posts/'+p+'/publish','POST',undefined,{'If-Match':String(rev)});if(r.decision!=='private')recordV2Analytics({event:'ranking_publish_requested'});setDecision(r.decision);setNotice(r.decision==='private'?'비공개 버전을 저장했습니다.':'발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.')}
      else setNotice('초안을 저장했습니다.')
      if(!id)router.replace(path('edit/'+p))
    }catch(e){if(e instanceof ApiError&&e.status===401)setExpired(true);setNotice(message(e))}finally{setBusy(false)}
  }
  async function hide(){if(!postId||!confirm('이 글을 공개 목록에서 숨기시겠습니까?'))return;setBusy(true);try{await api('posts/'+postId+'/hide','POST');setHidden(true);setNotice('게시글을 숨겼습니다.')}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  const rowKey=(e:Entry,i:number)=>e.item_id??e.proposal_id??e.local_id??'row-'+i
  function changeCover(value:string|null){if(coverImage&&coverImage!==value)removedMedia.current.add(coverImage);setCoverImage(value)}
  function changeEntryImage(index:number,value:string|null){if(value&&entries[index])setBulkFailedRows(prev=>prev.filter(k=>k!==rowKey(entries[index],index)));const old=entries[index]?.image_id;if(old&&old!==value)removedMedia.current.add(old);updateEntry(index,{image_id:value})}
  function removeEntry(index:number){if(entries[index])setBulkFailedRows(prev=>prev.filter(k=>k!==rowKey(entries[index],index)));const old=entries[index]?.image_id;if(old)removedMedia.current.add(old);setEntries(current=>current.filter((_,i)=>i!==index))}
  const photoBusy=(delta:number)=>setPhotoPending(value=>Math.max(0,value+delta))
  const photoExpired=()=>{setExpired(true);setNotice('로그인이 만료되었습니다. 작성 내용은 이 탭에 보관됩니다.')}
  function quickAdd(text:string){
    const values=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>x.slice(0,200))
    if(!values.length)return
    setEntries(prev=>{const next=[...prev],seen=new Set(prev.map(e=>normalizedEntryLabel(e.label)));for(const label of values){const norm=normalizedEntryLabel(label);if(!norm||seen.has(norm)||next.length>=30)continue;seen.add(norm);next.push({label,note:'',local_id:crypto.randomUUID(),pending_discriminator:''})}return next})
    setQuery('');clearSearch();setNotice('')
  }
  function focusRank(index:number){requestAnimationFrame(()=>listRef.current?.querySelectorAll<HTMLElement>('.re-row')[index]?.querySelector<HTMLElement>('[data-rank-title]')?.focus())}
  function appendBlank(){if(entries.length>=30||lockedPhotos)return;setEntries(old=>[...old,{label:'',note:'',local_id:crypto.randomUUID(),pending_discriminator:''}]);focusRank(entries.length)}
  function startBulk(files:File[]){if(lockedPhotos||!files.length)return
    const sorted=files.slice().sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true,sensitivity:'base'}))
    const next=entries.map(e=>({...e,...(!e.item_id&&!e.proposal_id&&!e.local_id?{local_id:crypto.randomUUID()}: {})})),jobs:(BulkPhotoTask&{row:string})[]=[]
    const slots=next.map((e,i)=>!e.image_id?i:-1).filter(i=>i>=0)
    for(const file of sorted){
      let i=slots.shift()
      if(i===undefined){if(next.length>=30)break;i=next.length;next.push({label:file.name.replace(/\.[^.]+$/,'').slice(0,200),note:'',local_id:crypto.randomUUID(),pending_discriminator:''})}
      jobs.push({row:rowKey(next[i],i),key:crypto.randomUUID(),file})
    }
    if(!jobs.length){setNotice('빈 사진 칸이 없습니다. 기존 사진은 각 항목에서 바꿀 수 있습니다.');return}
    setEntries(next);setBulkProgress({total:jobs.length,done:0});setBulkFailedRows(prev=>prev.filter(k=>!jobs.some(j=>j.row===k)));setBulkQueue(jobs)
    setNotice(jobs.length<files.length?'최대 30개 항목까지 사진을 넣었습니다. 나머지는 추가하지 않았습니다.':'')
    if(bulkInput.current)bulkInput.current.value=''
  }
  function settleBulk(key:string,success:boolean){
    setBulkQueue(q=>q[0]?.key===key?q.slice(1):q)
    if(!success&&bulkQueue[0]?.key===key){const row=bulkQueue[0].row;setBulkFailedRows(prev=>prev.includes(row)?prev:[...prev,row])}
    setBulkProgress(p=>p?{...p,done:p.done+1}:null)
  }
  function updateEntry(index:number,patch:Partial<Entry>){setEntries(prev=>prev.map((entry,i)=>i===index?{...entry,...patch}:entry))}
  const categories=['영화','드라마','예능·연예','음악','스포츠','게임','애니메이션','웹툰·만화','도서·문학','음식','외식·프랜차이즈','식품·간식','전자기기','AI·소프트웨어','자동차','교통','생활용품','패션','뷰티','주거','건강·운동','직업','교육','경제·소비','역사','과학','여행·지리','동물·자연','연애·인간관계','취미·일상·유머','기타']
  if(loading||identity.loading)return <Empty title="작성 정보를 불러오는 중"/>
  if(identity.error||!identity.value)return <Notice>{identity.error||'로그인이 필요합니다.'} <Link className="textlink" href={"/login?next="+encodeURIComponent(returnPath)}>로그인</Link></Notice>
  if(draftFailed)return <Notice>{notice} {expired?<Link className="textlink" href={'/login?next='+encodeURIComponent(returnPath)}>다시 로그인</Link>:<Link className="textlink" href={path('mine')}>내 랭킹으로 돌아가기</Link>}</Notice>
  if(prefillFailed)return <Notice>{notice} <Link className="textlink" href={path("topic/"+topicSource)}>주제로 돌아가기</Link></Notice>
  return <section className="re-editor">
    <header className="re-heading"><div><h1>나만의 랭킹 만들기</h1><p>떠오르는 항목부터 넣고, 마음대로 순서를 정하세요.</p></div><Link className="textlink" href={path('mine')}>내 랭킹으로</Link></header>
    <form onSubmit={e=>{e.preventDefault();void persist(true)}}>
      {decision&&!hidden&&<Notice><span>{decision==='pending'?'발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.':decision==='approved'?'최근 발행 검수가 승인되었습니다.':decision==='private'?'최근 발행은 비공개로 저장되었습니다.':decision==='rejected'?'최근 발행 검수가 반려되었습니다.':'최근 발행 상태: '+stateLabel(decision)}</span> <Link className="textlink" href={path('mine')}>내 랭킹에서 확인</Link></Notice>}
      {recovery&&<Notice>이 탭에서 저장하지 않은 작성 내용이 있습니다. <button type="button" className="btn" onClick={restoreBackup}>작성 내용 복구</button> <button type="button" className="btn" onClick={clearBackup}>저장된 초안으로 계속</button></Notice>}
      {topicSource&&<Notice>통합 순위를 불러왔습니다. 내 취향대로 자유롭게 순서를 바꿔 보세요.</Notice>}
      <div className="rw-editor-guide" aria-label="작성 순서"><span><b>01</b> 기본 정보</span><span><b>02</b> 순위 구성</span><span><b>03</b> 미리보기 · 발행</span></div>
      <div className="re-grid">
       <fieldset disabled={busy||hidden||!!recovery} className="re-compose">
        <div className={'re-panel re-intro '+(!mediaEnabled?'re-no-media':'')}><div className="re-intro-fields">
          <label className="field">제목<input maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="예: 인생 최고의 RPG 게임 TOP 10"/></label>
          <details className="re-details" open={!!starter||!!topicSource||undefined}><summary>분야 · 소개 · 평가 기준 (선택)</summary>{mediaEnabled&&<label className="field">분야 (선택)<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">자유 주제</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>}
          <label className="field">설명 (선택)<textarea rows={2} maxLength={12000} value={body} onChange={e=>setBody(e.target.value)} placeholder="순위에 담긴 나의 생각"/></label>
          <details className="re-criteria" open={!!starter||!!topicSource||undefined}><summary>평가 기준 {criteria?' · 입력됨':'(선택)'}</summary><label className="field">평가 기준<input maxLength={2000} value={criteria} onChange={e=>setCriteria(e.target.value)} placeholder="어떤 기준으로 평가했나요?"/></label><small>따로 입력하지 않으면 제목을 평가 기준으로 사용합니다.</small></details></details>
        </div>{mediaEnabled&&<RankingEditorImage id={coverImage} cover locked={bulkActive} label="대표 사진" onChange={changeCover} onPending={photoBusy} onExpired={photoExpired}/>}</div>
        <div className="re-panel re-ranks"><div className="re-section-title"><div><h2>내 순위</h2><small>이름과 사진을 입력하고 순서를 정하세요.</small></div><div className="re-list-tools">{entries.length<10&&<button type="button" className="re-ten-slots" disabled={lockedPhotos} onClick={()=>{const start=entries.length;setEntries(old=>[...old,...Array.from({length:Math.max(0,10-old.length)},()=>({label:'',note:'',local_id:crypto.randomUUID(),pending_discriminator:''}))]);focusRank(start)}}>10위까지 입력칸</button>}<span className="re-count">{entries.length} / 30</span></div></div>
          {mediaEnabled&&<div className="re-bulk" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();startBulk(Array.from(e.dataTransfer.files))}}}>
            <input ref={bulkInput} className="re-file-input" type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="사진 여러 장 선택" disabled={lockedPhotos} onChange={e=>startBulk(Array.from(e.target.files??[]))}/>
            <button type="button" className="btn re-bulk-button" disabled={lockedPhotos} onClick={()=>bulkInput.current?.click()}>＋ 사진 여러 장 추가</button>
            <span>파일 이름 순으로 빈 사진 칸부터 채우고, 남은 사진은 새 순위에 추가합니다.</span>
            {bulkProgress&&<div className="re-bulk-progress" role="status">{bulkActive?'사진 저장 중':'사진 처리 완료'} · {bulkProgress.done}/{bulkProgress.total}{bulkFailedRows.length>0?' · 실패 '+bulkFailedRows.length+'장 (각 항목에서 재시도)':''}<progress max={bulkProgress.total} value={bulkProgress.done}/></div>}
          </div>}
          <div className="re-quick"><input aria-label="항목 이름" maxLength={200} placeholder="항목 이름을 입력하고 Enter" value={query} onChange={e=>updateQuery(e.target.value)} onPaste={e=>{const text=e.clipboardData.getData('text');if(/\r?\n/.test(text.trim())){e.preventDefault();quickAdd(text)}}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();quickAdd(query)}}}/><button type="button" className="btn primary" disabled={!query.trim()||alreadyAdded(query)||entries.length>=30} aria-label="추가" onClick={()=>quickAdd(query)}><Plus size={18}/><span className="re-quick-label">추가</span></button><button type="button" className="btn" disabled={!query.trim()||searchState==='searching'} aria-label="기존 항목 검색" onClick={()=>void find()}><Search size={16}/><span className="re-quick-label">기존 항목 검색</span></button></div>
          <p className="re-hint">여러 항목을 줄바꿈해서 붙여 넣어도 한 번에 추가됩니다. 기존 항목과 연결하고 싶다면 검색하세요.</p>
          {query.trim()&&alreadyAdded(query)&&<p role="status" className="re-hint">이미 추가한 항목입니다.</p>}
          {searchState==='searching'&&<p role="status" className="muted">항목을 검색하는 중입니다.</p>}
          {searchState==='empty'&&<p role="status" className="muted">일치하는 등록 항목이 없습니다. 새 항목을 제안할 수 있습니다.</p>}
          {searchState==='error'&&<p role="status" className="muted">검색에 실패했습니다. 다시 검색해 주세요.</p>}
          {searchState==='results'&&<p role="status" className="muted">검색 결과에서 원하는 항목을 선택하세요.</p>}
          <div className="suggestions re-matches">{matches.map(x=><button type="button" key={x.id} disabled={entries.some(e=>e.item_id===x.id)||alreadyAdded(x.title)||entries.length>=30} onClick={()=>add({item_id:x.id,label:x.title,note:''})}>{x.title} · {x.item_type}</button>)}{starterSelection&&searchState==='results'&&<button type="button" disabled={entries.length>=30||alreadyAdded(starterSelection)} onClick={()=>void propose(starterSelection,true)}>이 콘텐츠 후보로 추가 · 식별 검수</button>}</div>
          {starter&&<details className="re-starter" open><summary>원래 콘텐츠의 후보 {starter.items.length}개</summary><div className="suggestions">{starter.items.map(item=><button type="button" key={item.label} disabled={alreadyAdded(item.label)||searchState==='searching'||entries.length>=30} onClick={()=>void chooseStarter(item.label)}>{item.label}{alreadyAdded(item.label)?' · 추가됨':''}</button>)}</div></details>}
          {!entries.length&&<div className="re-empty"><ListOrdered size={30}/><strong>첫 번째 항목을 추가해 보세요</strong><span>최소 2개 항목을 넣으면 랭킹을 발행할 수 있어요.</span></div>}
          <div className="re-list" ref={listRef}>{entries.map((entry,i)=>{const k=rowKey(entry,i);return <div key={k} data-re-row={k} className={'editorrow re-row '+(dragging===k?'re-dragging':'')} draggable={!lockedPhotos} onDragStart={e=>{drag.current=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));setDragging(k)}} onDragEnd={()=>{drag.current=null;setDragging(null)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(drag.current!==null)move(drag.current,i);drag.current=null;setDragging(null)}}>
            <button type="button" className="re-grip" disabled={lockedPhotos} aria-label={(i+1)+'위 순서 끌기'} onPointerDown={e=>{if(e.pointerType==='mouse')return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);touchDrag.current={key:k,x:e.clientX,y:e.clientY};setDragging(k)}} onPointerMove={e=>{if(!touchDrag.current)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-re-row]');const other=target?.dataset.reRow;if(other&&other!==touchDrag.current.key){const from=entries.findIndex((x,j)=>rowKey(x,j)===touchDrag.current?.key),to=entries.findIndex((x,j)=>rowKey(x,j)===other);if(from>=0&&to>=0)move(from,to)}}} onPointerUp={()=>{touchDrag.current=null;setDragging(null)}} onPointerCancel={()=>{touchDrag.current=null;setDragging(null)}}>⠿</button>
            <b className="re-rank-number">{i+1}<small>위</small></b>
            {mediaEnabled?<RankingEditorImage id={entry.image_id} label={(i+1)+'위 사진'} onChange={value=>changeEntryImage(i,value)} onPending={photoBusy} onExpired={photoExpired} locked={bulkActive} bulkTask={bulkQueue[0]?.row===k?bulkQueue[0]:undefined} onBulkSettled={settleBulk}/>:<span/>}
            <div className="re-item-main"><span className="entryname">{entry.pending_discriminator!==undefined?<input data-rank-title aria-label={(i+1)+'위 이름'} placeholder={(i+1)+'위 항목 이름'} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();if(i+1<entries.length)focusRank(i+1);else if(entry.label.trim())appendBlank()}}} maxLength={200} value={entry.label} onChange={e=>updateEntry(i,{label:e.target.value})}/>:entry.label}{entry.proposal_id&&<small> · 식별 검수 중</small>}</span><button type="button" className="re-note-toggle" onClick={()=>setExpandedNote(expandedNote===k?null:k)}>{entry.note?'설명 수정':'+ 설명'}</button>{expandedNote===k&&<textarea aria-label={(i+1)+'위 설명'} maxLength={2000} rows={2} placeholder="이 순위에 놓은 이유" value={entry.note??''} onChange={e=>updateEntry(i,{note:e.target.value})}/>}</div>
            <div className="re-row-actions"><button type="button" aria-label="위로" disabled={i===0||lockedPhotos} onClick={()=>move(i,i-1)}>↑</button><button type="button" aria-label="아래로" disabled={i===entries.length-1||lockedPhotos} onClick={()=>move(i,i+1)}>↓</button><button type="button" aria-label="삭제" disabled={lockedPhotos} onClick={()=>removeEntry(i)}>×</button></div>
          </div>})}</div>
          <button type="button" className="re-add-row" disabled={entries.length>=30||lockedPhotos} onClick={appendBlank}><Plus size={17}/> {entries.length+1}위 항목 입력</button>
        </div>
        <div className="re-publish-options"><label className="field">공개 범위<select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="public">공개 (검수 후)</option><option value="unlisted">링크 공개 (검수 후)</option><option value="private">비공개</option></select></label><p>공개 글과 직접 올린 사진은 검수 후 공개됩니다. 저장한 초안은 언제든 수정할 수 있습니다.</p></div>
       </fieldset>
       <aside className={'re-preview '+(showPreview?'re-preview-open':'')} aria-label="실시간 미리보기"><div className="re-preview-heading"><h2>미리보기</h2><span>실시간</span></div><div className="re-preview-card">{coverImage?<MemberImage key={coverImage} id={coverImage} alt="대표 사진 미리보기" className="re-preview-cover"/>:<div className="re-preview-cover re-preview-placeholder"><Hash size={45}/></div>}<div className="re-preview-copy"><small>{category||'개인 랭킹'}</small><h3>{title||'제목을 입력하세요'}</h3>{body&&<p>{body}</p>}<div className="re-preview-list">{entries.length?entries.map((e,i)=><div key={rowKey(e,i)}><b>{i+1}</b>{e.image_id&&<MemberImage key={e.image_id} id={e.image_id} alt="" className="re-preview-thumb"/>}<span>{e.label||'항목 이름'}</span></div>):<p>추가한 항목이 여기에 표시됩니다.</p>}</div></div></div></aside>
      </div>
      <div className="re-actionbar"><div className="re-save-status" role="status">{busy?'저장 중…':photoPending?'사진 저장 중…':dirty?(recoveryKey?'작성 내용 임시 보관 중 · 아직 서버 저장 전':'저장하지 않은 변경 있음'):postId?'작성 내용이 저장되어 있습니다.':'작성하면 이 탭에 임시 보관됩니다.'}</div><button type="button" className="btn re-mobile-preview" onClick={()=>{setShowPreview(v=>!v);if(!showPreview)setTimeout(()=>document.querySelector('.re-preview')?.scrollIntoView({behavior:'smooth',block:'start'}),50)}}>{showPreview?'미리보기 닫기':'미리보기'}</button><button type="button" className="btn" disabled={busy||hidden||!!recovery||lockedPhotos} onClick={()=>persist(false)}>초안 저장</button><button className="btn primary" type="submit" disabled={busy||hidden||!!recovery||lockedPhotos}>랭킹 발행하기</button></div>
      {postId&&!hidden&&<button className="textlink" type="button" disabled={busy} onClick={hide}>게시글 숨기기</button>}{hidden&&<Notice>숨김 상태입니다.</Notice>}{notice&&!(decision==='pending'&&notice==='발행 요청을 저장했습니다. 공개 검수 후 노출됩니다.')&&<Notice>{notice}{expired&&<> <Link className="textlink" data-editor-reauth="true" href={'/login?next='+encodeURIComponent(returnPath)} onClick={()=>backup()}>다시 로그인</Link>{!recoveryKey&&' (다른 화면으로 이동하기 전에 작성 내용을 복사해 두세요.)'}</>}</Notice>}
    </form>
  </section>
}
function Review(){const [imagesReviewed,setImagesReviewed]=useState(false),[loadedImages,setLoadedImages]=useState<string[]>([]);const r=useLoad<{version_id:string;title:string;handle:string}[]>('moderation/publications');const [notice,setNotice]=useState(''),[version,setVersion]=useState(''),[detail,setDetail]=useState<unknown>(null),[mode,setMode]=useState('publication'),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false);async function load(v:string,m:string){setBusy(true);setVersion(v);setMode(m);setNotice('');setImagesReviewed(false);setLoadedImages([]);try{const d=await api('moderation/'+(m==='publication'?'publications':'questions')+'/'+v);setDetail(d)}catch(e){setDetail(null);setNotice(message(e))}finally{setBusy(false)}}async function approve(yes:boolean){setBusy(true);try{await api('moderation/publications/'+version,'PUT',{approve:yes,...(imagesReviewed?{images_reviewed:true}:{})});setNotice(yes?'공개 승인했습니다. 평가 질문 검수로 이동할 수 있습니다.':'반려했습니다.');setDetail(null)}catch(e){setNotice(message(e))}finally{setBusy(false)}}async function verify(){setBusy(true);try{const t=await api<string>('moderation/questions/'+version,'PUT',{question:JSON.parse(question)});setNotice('평가 기준 확인 완료: '+t)}catch(e){setNotice(message(e))}finally{setBusy(false)}}const mediaDetail=detail as null|{cover_image_id?:string|null;entries?:Entry[]};const reviewImages=mediaDetail?[...(mediaDetail.cover_image_id?[{id:mediaDetail.cover_image_id,label:'대표 사진'}]:[]),...(mediaDetail.entries??[]).flatMap((e,i)=>e.image_id?[{id:e.image_id,label:(i+1)+'위 '+e.label}]:[])]:[];return <><div className="welcome"><h1>게시글 및 평가 기준 검수</h1></div>{r.error?<Notice>{r.error}</Notice>:<div className="panel">{r.value?.map(v=><div className="draftrow" key={v.version_id}><span>{v.title} · @{v.handle}</span><button className="btn" disabled={busy} onClick={()=>load(v.version_id,'publication')}>검수</button></div>)??null}{!r.value?.length&&<Empty title="대기 글이 없습니다"/>}</div>}<div className="panel" style={{marginTop:15}}><label className="field">발행 버전 ID<input value={version} onChange={e=>setVersion(e.target.value)}/></label><button className="btn" disabled={busy||!version} onClick={()=>load(version,'question')}>평가 기준 검수 조회</button>{detail!==null&&<><details><summary>검수 데이터 자세히 보기</summary><pre className="reviewjson">{JSON.stringify(detail,null,2)}</pre></details>{mode==='publication'?<><div className="review-image-grid">{reviewImages.map((x,i)=><div key={x.id+'-'+i}><a href={memberImageUrl(x.id)} target="_blank" rel="noreferrer" aria-label={x.label+' 원본 보기'}><MemberImage eager id={x.id} alt={x.label} onLoad={()=>setLoadedImages(old=>old.includes(x.id)?old:[...old,x.id])}/></a><small>{x.label} · 원본 보기</small></div>)}</div>{reviewImages.length>0&&<label className="field"><span><input type="checkbox" checked={imagesReviewed} disabled={reviewImages.some(x=>!loadedImages.includes(x.id))} onChange={e=>setImagesReviewed(e.target.checked)}/> 위 사진을 직접 확인했고 공개에 적합합니다.</span></label>}<div className="headeractions"><button className="btn primary" disabled={busy||reviewImages.length>0&&(!imagesReviewed||reviewImages.some(x=>!loadedImages.includes(x.id)))} onClick={()=>approve(true)}>공개 승인</button><button className="btn" disabled={busy} onClick={()=>approve(false)}>반려</button></div></>:<><label className="field">확인된 평가 질문 (JSON)<textarea rows={8} value={question} onChange={e=>setQuestion(e.target.value)}/></label><button className="btn primary" disabled={busy||!question} onClick={verify}>평가 기준 확인</button></>}</>}{notice&&<Notice>{notice}</Notice>}</div></>}
function FollowButton({handle}:{handle:string}){
  const r=useLoad<{following:boolean;self:boolean}>('follow/'+encodeURIComponent(handle))
  const [override,setOverride]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const following=override??r.value?.following??false
  if(r.value?.self)return null
  async function toggle(){setBusy(true);setNotice('');try{setOverride(await api<boolean>('follow/'+encodeURIComponent(handle),'PUT',{enabled:!following}))}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  return <div className="headeractions"><button type="button" className={'btn '+(following?'secondary':'primary')} disabled={busy||r.loading} onClick={toggle}>{following?'팔로잉':'＋ 팔로우'}</button>{notice&&<span role="status" className="muted">{notice}</span>}</div>
}
type Comment={id:string;body:string;handle?:string;display_name?:string;state?:string;created_at:string}
function PostCommunity({version}:{version:string}){
  const [refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[body,setBody]=useState('')
  const request=useRef('')
  const prefix='community/'+version+'/'
  const counts=useLoad<{likes:number;comments:number}|null>(prefix+'counts?r='+refresh)
  const mine=useLoad<{liked:boolean;saved:boolean}>(prefix+'state?r='+refresh)
  const comments=useLoad<Comment[]>(prefix+'comments?r='+refresh)
  const own=useLoad<Comment[]>(prefix+'my-comments?r='+refresh)
  async function toggle(kind:'like'|'save'){setBusy(true);setNotice('');try{await api(prefix+kind,'PUT',{enabled:!(kind==='like'?mine.value?.liked:mine.value?.saved)});setRefresh(n=>n+1)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  async function submit(e:FormEvent){e.preventDefault();if(!body.trim())return;setBusy(true);setNotice('');try{if(!request.current)request.current=crypto.randomUUID();await api(prefix+'comments','POST',{body},{'Idempotency-Key':request.current});setBody('');request.current='';setNotice('댓글을 등록했습니다. 검수 후 공개됩니다.');setRefresh(n=>n+1)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  async function remove(id:string){setBusy(true);setNotice('');try{await api('comments/'+id+'/delete','POST');setRefresh(n=>n+1)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  if(counts.loading)return <div className="panel" style={{marginTop:16}}><small>참여 정보를 불러오는 중</small></div>
  if(!counts.value)return null
  return <section className="panel" style={{marginTop:16}}><div className="headeractions" style={{marginTop:0}}><button className={'btn '+(mine.value?.liked?'secondary':'')} type="button" disabled={busy||mine.loading} aria-pressed={!!mine.value?.liked} onClick={()=>toggle('like')}>♥ 추천 {counts.value.likes}</button><button className={'btn '+(mine.value?.saved?'secondary':'')} type="button" disabled={busy||mine.loading} aria-pressed={!!mine.value?.saved} onClick={()=>toggle('save')}>{mine.value?.saved?'★ 저장됨':'☆ 저장'}</button></div><p className="muted" style={{marginTop:8}}>게시글 추천과 통합 순위 점수는 별개입니다.</p><div className="rule"/><h2>댓글 {counts.value.comments}</h2>{comments.value?.map(c=><div className="commentrow" key={c.id}><Person handle={c.handle} displayName={c.display_name}/><p>{c.body}</p><small>{new Date(c.created_at).toLocaleDateString('ko-KR')}</small><ReportButton kind="comment" target={c.id}/></div>)}{!comments.value?.length&&<p className="muted" style={{padding:'12px 0'}}>공개된 댓글이 없습니다.</p>}{own.value?.length? <div className="commentown"><h3>내 댓글</h3>{own.value.map(c=><div key={c.id} className="draftrow"><span>{c.body}<br/><small>{stateLabel(c.state??'pending')}</small></span><button className="btn" disabled={busy} onClick={()=>remove(c.id)}>삭제</button></div>)}</div>:null}<form onSubmit={submit}><label className="field">댓글 작성<textarea rows={3} value={body} maxLength={2000} onChange={e=>{setBody(e.target.value);request.current=''}} placeholder="다른 관점을 남겨보세요."/></label><button className="btn primary" disabled={busy||!body.trim()}>댓글 등록</button></form>{notice&&<Notice>{notice}</Notice>}</section>
}
function StarterComments({id}:{id:string}){
 const [refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[body,setBody]=useState('')
 const request=useRef('')
 const prefix='starter/'+encodeURIComponent(id)+'/'
 const published=useLoad<Comment[]>(prefix+'comments?r='+refresh)
 const own=useLoad<Comment[]>(prefix+'my-comments?r='+refresh)
 async function submit(e:FormEvent){
  e.preventDefault()
  if(!body.trim()||busy)return
  setBusy(true);setNotice('')
  try{
   if(!request.current)request.current=crypto.randomUUID()
   await api(prefix+'comments','POST',{body},{'Idempotency-Key':request.current})
   request.current='';setBody('');setRefresh(n=>n+1);setNotice('댓글을 등록했습니다. 검수 후 공개됩니다.')
  }catch(e){setNotice(e instanceof ApiError&&e.status===403?'댓글을 등록할 수 없습니다. 로그인 및 계정 상태를 확인해 주세요.':message(e))}
  finally{setBusy(false)}
 }
 async function remove(cid:string){
  if(busy)return
  setBusy(true);setNotice('')
  try{
   const ok=await api<boolean>('comments/'+encodeURIComponent(cid)+'/delete','POST')
   if(!ok)throw new Error('comment not deleted')
   setRefresh(n=>n+1);setNotice('댓글을 삭제했습니다.')
  }catch(e){setNotice(message(e))}
  finally{setBusy(false)}
 }
 return <section className="panel" aria-label="콘텐츠 댓글" style={{marginTop:16}}>
  <h2>댓글</h2>
  {published.loading?<p role="status">공개 댓글을 불러오는 중입니다.</p>:published.error?<Notice>{published.error}</Notice>:published.value?.length?published.value.map(c=><div className="commentrow" key={c.id}><Person handle={c.handle} displayName={c.display_name}/><p>{c.body}</p><small>{new Date(c.created_at).toLocaleDateString('ko-KR')}</small><ReportButton kind="comment" target={c.id}/></div>):<p className="muted">공개된 댓글이 없습니다.</p>}
  {published.value?.length===50&&<p className="muted">최근 공개된 댓글 50개를 표시합니다.</p>}
  {!!own.value?.length&&<div className="commentown"><h3>내 댓글</h3>{own.value.map(c=><div className="draftrow" key={c.id}><span>{c.body}<br/><small>{stateLabel(c.state??'pending')}</small></span><button type="button" className="btn" disabled={busy} onClick={()=>remove(c.id)}>삭제</button></div>)}</div>}
  {own.value?<form onSubmit={submit}>
   <label className="field">댓글 작성<textarea rows={3} maxLength={2000} value={body} disabled={busy} onChange={e=>{setBody(e.target.value);request.current=''}} placeholder="다른 관점을 남겨보세요."/></label>
   <button className="btn primary" disabled={busy||!body.trim()}>댓글 등록</button>
  </form>:own.error==='로그인이 필요합니다.'?<Link className="textlink" href={'/login?next='+encodeURIComponent(path('starter/'+id.toLowerCase()))}>로그인하고 댓글 쓰기</Link>:null}
  {notice&&<Notice>{notice}</Notice>}
 </section>
}
function CommunityFeed({mode,starterDbEnabled,mediaEnabled=false}:{mode:string;starterDbEnabled:boolean;mediaEnabled?:boolean}){
  const r=useLoad<(Post&{reason?:string})[]>('feed/'+mode)
  const title=mode==='following'?'팔로잉 피드':mode==='saved'?'저장한 랭킹':'추천 랭킹'
  return <><div className="welcome"><div><h1>{title}</h1><p>{mode==='recommended'?'팔로우와 저장·추천한 랭킹의 공통 항목을 바탕으로 구성합니다.':'내가 선택한 관심 콘텐츠를 모았습니다.'}</p></div></div>{r.loading?<Empty title="불러오는 중"/>:r.error?<Notice>{r.error} <Link className="textlink" href={'/login?next='+encodeURIComponent(path(mode))}>로그인</Link></Notice>:<>{r.value?.length?<Feed mediaEnabled={mediaEnabled} posts={r.value}/>:mode==='following'?<Empty title="팔로잉 피드가 비어 있습니다" detail="관심 있는 작성자를 팔로우하면 공개 랭킹이 이곳에 표시됩니다."/>:mode==='recommended'?<Empty title="추천할 공개 랭킹이 아직 없습니다" detail="관심 콘텐츠를 저장하고 추천하면 취향에 맞는 랭킹을 발견할 수 있습니다."/>:<Empty title="저장한 개인 랭킹이 없습니다" detail="나중에 보고 싶은 랭킹을 저장해 보세요."/>}{mode==='saved'&&starterDbEnabled&&<SavedStarterArticles/>}</>}</>
}
function Notifications(){
  type N={id:string;kind:string;actor_handle:string|null;actor_display_name?:string;post_handle:string|null;slug:string|null;created_at:string;read_at:string|null}
  const [refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const r=useLoad<N[]>('notifications?r='+refresh)
  async function read(){setBusy(true);try{await api('notifications/read','POST');setRefresh(n=>n+1)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  return <><div className="welcome"><h1>알림</h1><button className="btn" disabled={busy||!r.value?.some(n=>!n.read_at)} onClick={read}>모두 읽음</button></div>{r.error?<Notice>{r.error}</Notice>:<div className="panel">{r.value?.length?r.value.map(n=><div className="draftrow" key={n.id}><div><span className="tag">{n.read_at?'읽음':'새 알림'}</span><p>{n.actor_handle?'@'+n.actor_handle:'사용자'} 님이 {n.kind==='follow'?'회원님을 팔로우했습니다.':'랭킹에 댓글을 남겼습니다.'}</p><small>{new Date(n.created_at).toLocaleString('ko-KR')}</small></div>{n.post_handle&&n.slug?<Link className="textlink" href={postPath({handle:n.post_handle,slug:n.slug})}>게시글 →</Link>:n.actor_handle?<Link className="textlink" href={path('profile/'+n.actor_handle)}>프로필 →</Link>:null}</div>):<Empty title={r.loading?'불러오는 중':'알림이 없습니다'}/>}</div>}{notice&&<Notice>{notice}</Notice>}</>
}
function StarterTopicReview(){
 type Target={linked:string|null;candidates:{id:string;question:Q}[]}
 type Source={id:string;title:string;criteria:string;scope:string}
 const [id,setId]=useState(''),[source,setSource]=useState<Source|null>(null),[result,setResult]=useState<Target|null>(null)
 const [topic,setTopic]=useState(''),[reason,setReason]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const endpoint=(value:string)=>'moderation/starter-topics/'+encodeURIComponent(value)
 async function lookup(e:FormEvent){
  e.preventDefault()
  const code=id.trim().toUpperCase()
  if(!/^RW[0-9]{3}$/.test(code)||busy)return
  setBusy(true);setNotice('');setSource(null);setResult(null);setTopic('');setReason('')
  try{
   const [article,result]=await Promise.all([api<Source>('starter/'+code),api<Target>(endpoint(code))])
   setSource(article);setResult(result);setTopic(result.linked??'')
  }catch(e){setNotice(message(e))}finally{setBusy(false)}
 }
 async function decide(decision:'link'|'unlink'){
  const target=decision==='unlink'?result?.linked:topic
  if(!source||!target||!reason.trim()||busy)return
  setBusy(true);setNotice('')
  try{
   await api(endpoint(source.id),'PUT',{decision,topic_id:target,reason})
   const next=await api<Target>(endpoint(source.id))
   setResult(next);setTopic(next.linked??'');setReason('')
   setNotice(decision==='link'?'시민 통합 주제 연결을 승인했습니다.':'시민 통합 주제 연결을 해제했습니다.')
  }catch(e){setNotice(message(e))}finally{setBusy(false)}
 }
 const candidate=result?.candidates.find(c=>c.id===topic)
 return <section className="panel" aria-label="시민 통합 주제 연결 검수" style={{marginTop:16}}><h2>시민 통합 주제 연결 검수</h2>
  <p className="muted">평가 질문과 조건이 같은 경우에만 연결합니다. 연결은 투표나 집계에 영향을 주지 않습니다.</p>
  <form onSubmit={lookup}><label className="field">참여 글 번호<input value={id} maxLength={5} placeholder="RW009" disabled={busy} onChange={e=>setId(e.target.value)}/></label>
   <button type="submit" className="btn" disabled={busy||!/^rw[0-9]{3}$/i.test(id.trim())}>연결 후보 찾기</button>
  </form>
  {source&&result&&<div>
   <p><Link className="textlink" href={path('starter/'+source.id.toLowerCase())}>{source.title}</Link></p>
   <p>{source.criteria}</p><small>{source.scope}</small>
   {result.linked?<p>승인된 연결: <Link className="textlink" href={path('topic/'+result.linked)}>통합 주제 보기</Link></p>:result.candidates.length?<label className="field">검수할 통합 주제<select disabled={busy} value={topic} onChange={e=>setTopic(e.target.value)}><option value="">통합 주제 선택</option>{result.candidates.map(c=><option value={c.id} key={c.id}>{topicTitle(c.question)}</option>)}</select></label>:<p>이 글을 원본으로 삼아 실제 참여를 선택한 통합 주제가 없습니다.</p>}
   {candidate&&<p className="muted">비교 조건: {Object.entries(candidate.question.limits??{}).map(([k,v])=>v.kind==='value'?(new Map([['scope','범위'],['platform','플랫폼'],['market','시장'],['budget','예산'],['period','기간'],['edition','버전']]).get(k)??k)+' '+v.value:'').filter(Boolean).join(' · ')||'추가 범위 제한 없음'}</p>}
   {(result.linked||result.candidates.length>0)&&<><label className="field">연결 검수 사유<input maxLength={1000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
    {result.linked?<button type="button" className="btn" disabled={busy||!reason.trim()} onClick={()=>decide('unlink')}>연결 해제</button>:<button type="button" className="btn primary" disabled={busy||!topic||!reason.trim()} onClick={()=>decide('link')}>연결 승인</button>}</>}
  </div>}
  {notice&&<Notice>{notice}</Notice>}
 </section>
}
function CommentReview(){
  const [refresh,setRefresh]=useState(0),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const r=useLoad<(Comment&{title:string})[]>('moderation/comments?r='+refresh)
  const [reason,setReason]=useState('')
  async function review(id:string,decision:string){if(!reason.trim()){setNotice('검수 사유를 입력하세요.');return}setBusy(true);try{await api('moderation/comments/'+id,'PUT',{decision,reason});setRefresh(n=>n+1);setReason('');setNotice('검수 결과를 저장했습니다.')}catch(e){setNotice(message(e))}finally{setBusy(false)}}
  return <div className="panel"><h2>댓글 검수</h2>{r.error?<Notice>{r.error}</Notice>:<><label className="field">검수 사유<input value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>{r.value?.map(c=><div className="commentrow" key={c.id}><small>{c.title} · @{c.handle}</small><p>{c.body}</p><div className="headeractions"><button className="btn primary" disabled={busy} onClick={()=>review(c.id,'approved')}>댓글 승인</button><button className="btn" disabled={busy} onClick={()=>review(c.id,'rejected')}>댓글 반려</button></div></div>)}{!r.value?.length&&<Empty title="대기 댓글이 없습니다"/>}</>}{notice&&<Notice>{notice}</Notice>}</div>
}

function RelatedPosts({version,mediaEnabled=false}:{version:string;mediaEnabled?:boolean}){
 const r=useLoad<Post[]>('posts/'+version+'/related')
 return <><div className="sectionhead"><div><h2>함께 읽을 랭킹</h2><p>공통 항목과 의미가 비슷한 후보입니다. 같은 집계 기준이라는 뜻은 아닙니다.</p></div></div>{r.loading?<Empty title="불러오는 중"/>:r.error?<Notice>{r.error}</Notice>:<Feed mediaEnabled={mediaEnabled} posts={r.value??[]}/>}</>
}
function ItemView({id}:{id:string}){
 const r=useLoad<{id:string;title:string;item_type:string;posts:(Post&{position:number})[];topics:{id:string;question:Q;rank:number;support:number}[]}>('items/'+id)
 if(r.loading)return <Empty title="항목 정보를 불러오는 중"/>
 const d=r.value;if(!d)return <Notice>{r.error||'항목을 찾을 수 없습니다.'}</Notice>
 return <><div className="topicheader"><div className="topicbanner"><span className="tag">{d.item_type}</span></div><div className="topicheaderbody"><div className="eyebrow">RANKED ITEM</div><h1>{d.title}</h1><p className="muted">서로 다른 평가 질문에서 이 항목의 위치를 살펴보세요.</p></div></div><div className="sectionhead"><h2>통합 순위에서의 위치</h2></div><div className="panel">{d.topics.length?d.topics.map(t=><Link className="rankrow" key={t.id} href={path('topic/'+t.id)}><span className="rankno">{t.rank}</span><span className="rankthumb">▤</span><span>{topicTitle(t.question)}<br/><small>{t.support}개 랭킹에 등장</small></span><span>→</span></Link>):<Empty title="집계된 순위가 없습니다"/>}</div><div className="sectionhead"><h2>이 항목이 등장하는 랭킹</h2></div><div className="feed">{d.posts.length?d.posts.map(p=><div key={p.id}><span className="tag">{p.position}위로 선정</span><PostCard p={p}/></div>):<Empty title="공개 랭킹이 없습니다"/>}</div></>
}
function TasteView(){
 const r=useLoad<{topic_count:number;subjects:{subject:string;count:number}[];items:{id:string;title:string;appearances:number;first_places:number}[]}>('me/taste')
 const d=r.value
 return <><div className="welcome"><div><div className="eyebrow">MY TASTE</div><h1>나의 취향 기록</h1><p>내가 통합 주제에 대표 랭킹으로 참여한 공개 글을 바탕으로 정리합니다.</p></div></div>{r.loading?<Empty title="불러오는 중"/>:r.error?<Notice>{r.error}</Notice>:!d||!d.topic_count?<Empty title="아직 취향 기록이 없습니다" detail="평가 기준이 확인된 랭킹을 내 대표 랭킹으로 선택하면 표시됩니다."/>:<><div className="panel"><h2>참여한 평가 질문 {d.topic_count}개</h2>{d.subjects.map(s=><div className="draftrow" key={s.subject}><b>{s.subject}</b><span>{s.count}개 질문</span></div>)}</div><div className="sectionhead"><h2>자주 선정한 항목</h2></div><div className="panel">{d.items.map(i=><Link className="draftrow" key={i.id} href={path('item/'+i.id)}><b>{i.title}</b><small>{i.appearances}회 등장 · 1위 {i.first_places}회</small></Link>)}</div><p className="muted" style={{marginTop:12}}>나만 볼 수 있는 기록입니다. 서로 다른 평가 목적의 순위를 하나의 선호 점수로 합산하지 않습니다.</p></>}</>
}

function ReportButton({kind,target}:{kind:'post'|'comment';target:string}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[detail,setDetail]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 async function send(){if(!reason)return;setBusy(true);try{await api('reports','POST',{kind,target,reason,detail});setNotice('신고를 접수했습니다. 검수 결과에 따라 처리됩니다.');setOpen(false)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 return <div style={{marginTop:8}}><button type="button" className="textlink" onClick={()=>setOpen(x=>!x)}>{kind==='post'?'게시글 신고':'댓글 신고'}</button>{open&&<div className="commentown"><label className="field">신고 사유<select aria-label="신고 사유" value={reason} onChange={e=>setReason(e.target.value)}><option value="">선택</option><option value="spam">광고·스팸</option><option value="abuse">괴롭힘·욕설</option><option value="misleading">허위·순위 조작</option><option value="rights">권리 침해</option><option value="other">기타</option></select></label><label className="field">상세 내용 (선택)<textarea rows={2} maxLength={1000} value={detail} onChange={e=>setDetail(e.target.value)}/></label><button className="btn" type="button" disabled={busy||!reason} onClick={send}>신고 접수</button></div>}{notice&&<Notice>{notice}</Notice>}</div>
}
function ReportReview(){
 type R={id:string;kind:string;title:string;body:string|null;reason:string;detail:string;target_visible:boolean}
 const [refresh,setRefresh]=useState(0),[reason,setReason]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const r=useLoad<R[]>('moderation/reports?r='+refresh)
 async function resolve(id:string,decision:string){if(!reason.trim()){setNotice('처리 근거를 입력하세요.');return}if(decision==='hidden'&&!confirm('해당 공개 콘텐츠를 숨기시겠습니까?'))return;setBusy(true);try{await api('moderation/reports/'+id,'PUT',{decision,reason});setRefresh(n=>n+1);setNotice('처리 결과를 저장했습니다.');setReason('')}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 return <section className="panel" style={{marginTop:16}}><h2>신고 검수</h2>{r.error?<Notice>{r.error}</Notice>:<><label className="field">신고 처리 근거<input value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>{r.value?.map(x=><div className="commentrow" key={x.id}><span className="tag">{x.kind==='post'?'게시글':'댓글'} · {x.target_visible?'공개 중':'공개 중 아님'}</span><h3>{x.title}</h3>{x.body&&<p>{x.body}</p>}<p>신고 사유: {({spam:'광고·스팸',abuse:'괴롭힘·욕설',misleading:'허위·조작',rights:'권리 침해',other:'기타'} as Record<string,string>)[x.reason]}</p><p>{x.detail}</p><div className="headeractions"><button className="btn" disabled={busy} onClick={()=>resolve(x.id,'dismissed')}>기각</button><button className="btn" disabled={busy} onClick={()=>resolve(x.id,'confirmed')}>위반 확인 (숨김 없음)</button><button className="btn primary" disabled={busy||!x.target_visible} onClick={()=>resolve(x.id,'hidden')}>콘텐츠 숨김</button></div></div>)}{!r.value?.length&&<Empty title="대기 신고가 없습니다"/>}</>}{notice&&<Notice>{notice}</Notice>}</section>
}
function ProposalReviewRow({q,onDone}:{q:{id:string;label:string;item_type:string;discriminator:string;post_title:string};onDone:()=>void}){
 const [query,setQuery]=useState(q.label),[items,setItems]=useState<Item[]>([]),[chosen,setChosen]=useState<Item|null>(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 async function search(){setBusy(true);setChosen(null);setNotice('');try{setItems(await api<Item[]>('items/suggest?q='+encodeURIComponent(query.trim())))}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 async function decide(decision:'resolved'|'rejected'){
  if(!reason.trim()||(decision==='resolved'&&!chosen))return
  if(!confirm(decision==='resolved'?'동일한 항목임을 확인하셨습니까? 연결 후에는 변경할 수 없습니다.':'반려하면 해당 제안이 포함된 게시글은 공개되지 않습니다. 계속하시겠습니까?'))return
  setBusy(true);setNotice('')
  try{await api('moderation/item-proposals/'+q.id,'PUT',{decision,item_id:decision==='resolved'?chosen!.id:null,reason:reason.trim()});onDone()}catch(e){setNotice(message(e))}finally{setBusy(false)}
 }
 return <div className="commentrow"><h3>{q.label}</h3><p>{q.post_title} · {q.item_type}{q.discriminator?' · '+q.discriminator:''}</p><label className="field">기존 항목 검색<input value={query} maxLength={200} onChange={e=>{setQuery(e.target.value);setChosen(null);setItems([])}}/></label><button className="btn" disabled={busy||!query.trim()} onClick={search}>검색</button>{items.map(i=><button key={i.id} className={'btn '+(chosen?.id===i.id?'primary':'secondary')} disabled={busy} onClick={()=>setChosen(i)}>{i.title} ({i.item_type})</button>)}{chosen&&<Notice>연결 대상: {chosen.title} · {chosen.id}</Notice>}<label className="field">검수 근거<input value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label><div className="headeractions"><button className="btn primary" disabled={busy||!chosen||!reason.trim()} onClick={()=>decide('resolved')}>동일 항목으로 연결</button><button className="btn" disabled={busy||!reason.trim()} onClick={()=>decide('rejected')}>반려</button></div>{notice&&<Notice>{notice}</Notice>}</div>
}
function ProposalReview(){
 const [refresh,setRefresh]=useState(0)
 const r=useLoad<{id:string;label:string;item_type:string;discriminator:string;post_title:string}[]>('moderation/item-proposals?r='+refresh)
 return <section className="panel" style={{marginTop:16}}><h2>신규 항목 검수</h2><p className="muted">동일한 항목인지 직접 확인하여 연결합니다. 새 항목이 필요하면 기존 관리자 항목 관리에서 먼저 등록하세요. AI는 자동으로 연결하지 않습니다.</p>{r.loading?<Empty title="불러오는 중"/>:r.error?<Notice>{r.error}</Notice>:r.value?.length?r.value.map(q=><ProposalReviewRow key={q.id} q={q} onDone={()=>setRefresh(n=>n+1)}/>):<Empty title="대기 중인 항목 제안이 없습니다"/>}</section>
}

function QuestionQueue(){
 const r=useLoad<{version_id:string;title:string;has_suggestion:boolean}[]>('moderation/question-queue')
 return <section className="panel" style={{marginTop:16}}><h2>평가 질문 검수 대기</h2><p className="muted">AI 분석은 검수 참고 자료이며 자동 승인하지 않습니다. 아래 버전 ID를 기존 평가 질문 검수에 입력하세요.</p>{r.error?<Notice>{r.error}</Notice>:r.value?.map(x=><div className="draftrow" key={x.version_id}><div><h3>{x.title}</h3><small>{x.has_suggestion?'AI 분석 있음':'수동 검수 필요'}</small><p style={{overflowWrap:'anywhere'}}>{x.version_id}</p></div></div>)}{!r.error&&!r.value?.length&&<Empty title="대기 질문이 없습니다"/>}</section>
}

function AuthorDeclaration({post}:{post:Post}){
 const gate=useLoad<boolean>('declaration-available'), me=useLoad<string|null>('me/handle')
 const [subject,setSubject]=useState(''),[intent,setIntent]=useState(''),[direction,setDirection]=useState(''),[limits,setLimits]=useState<Record<string,{kind:string;value?:string}>>({}),[confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const [evidence,setEvidence]=useState<Record<string,string>>({}),[aiNote,setAiNote]=useState('')
 const keys=[['scope','대상 범위'],['platform','플랫폼'],['market','시장·지역'],['budget','예산·가격'],['period','기간'],['edition','판본·버전']]
 if(!gate.value||me.value!==post.handle||post.topic_id)return null
 async function suggest(){
  setBusy(true);setAiNote('');setNotice('')
  try{
   const d=await api<{state:string;suggestion?:{question:{subject:string;intent:string;direction:string;method:string;candidates:string;limits:Record<string,{kind:string;value?:string}>};evidence:Record<string,string>}}>('posts/'+post.version_id+'/question-suggestion')
   if(!d.suggestion){setAiNote(d.state==='pending'?'아직 분석 결과가 없습니다. 직접 입력하거나 나중에 다시 확인하세요.':'현재 분석 결과를 사용할 수 없습니다.');return}
   const q=d.suggestion.question
   if(q.method==='metric'||q.candidates==='closed'){setAiNote('AI가 객관 지표 또는 고정 후보 평가로 해석했습니다. 자동 연결 대상이 아닐 수 있으니 관리자 확인을 이용하세요.');return}
   setSubject(q.subject);setIntent(q.intent);setDirection(['higher','lower'].includes(q.direction)?q.direction:'')
   setLimits(Object.fromEntries(keys.map(([k])=>[k,q.limits[k]?.kind==='any'?{kind:'any'}:q.limits[k]?.kind==='value'?{kind:'value',value:q.limits[k].value}:{kind:''}])))
   setEvidence(d.suggestion.evidence);setConfirmed(false);setAiNote('AI 초안입니다. 원문 근거를 확인하고 잘못된 내용이나 비어 있는 조건을 직접 수정하세요.')
  }catch(e){setAiNote(message(e))}finally{setBusy(false)}
 }
 const ready=!!subject.trim()&&!!intent.trim()&&['higher','lower'].includes(direction)&&confirmed&&keys.every(([k])=>limits[k]?.kind==='any'||(limits[k]?.kind==='value'&&!!limits[k]?.value?.trim()))
 async function submit(e:FormEvent){e.preventDefault();if(!ready)return;setBusy(true);try{const cleaned=Object.fromEntries(keys.map(([k])=>[k,limits[k].kind==='any'?{kind:'any'}:{kind:'value',value:limits[k].value!.trim()}]));const id=await api<string>('posts/'+post.version_id+'/declare-question','PUT',{question:{subject,intent,direction,method:'subjective',candidates:'open',limits:cleaned}});setNotice('평가 질문을 연결했습니다. 대표 랭킹으로 참여하려면 게시글에서 직접 선택하세요.');location.assign(path('topic/'+id))}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 return <form className="panel" style={{marginTop:16}} onSubmit={submit}><h2>내 평가 질문 확인</h2><p className="muted">이 글이 자유 후보에 대한 주관적 평가인 경우에만 작성하세요. 모든 조건을 직접 확인하면 동일한 질문에 연결하거나 새 주제를 만듭니다.</p><button type="button" className="btn secondary" disabled={busy} onClick={suggest}>AI 분석 결과 불러오기</button>{aiNote&&<Notice>{aiNote}</Notice>}{Object.values(evidence).some(Boolean)&&<details style={{margin:"12px 0"}}><summary>AI가 찾은 원문 근거</summary>{Object.entries(evidence).filter(([,v])=>v).map(([k,v])=><p key={k}><small>{({subject:"비교 대상",intent:"평가 목적",direction:"순위 방향",method:"평가 방식",candidates:"후보 범위",...Object.fromEntries(keys)} as Record<string,string>)[k]??k}</small> · {v}</p>)}</details>}<label className="field">비교 대상<input maxLength={160} value={subject} onChange={e=>{setSubject(e.target.value);setConfirmed(false)}} placeholder="예: RPG 게임"/></label><label className="field">평가 목적<input maxLength={160} value={intent} onChange={e=>{setIntent(e.target.value);setConfirmed(false)}} placeholder="예: 종합 선호도"/></label><label className="field">상위 순위의 의미<select aria-label="상위 순위의 의미" value={direction} onChange={e=>{setDirection(e.target.value);setConfirmed(false)}}><option value="">선택 필요</option><option value="higher">평가값이 높을수록 상위</option><option value="lower">평가값이 낮을수록 상위</option></select></label>{keys.map(([k,label])=><div key={k}><label className="field">{label}<select aria-label={label} value={limits[k]?.kind??''} onChange={e=>{setLimits(old=>({...old,[k]:{kind:e.target.value}}));setConfirmed(false)}}><option value="">선택 필요</option><option value="any">제한 없음</option><option value="value">제한 있음</option></select></label>{limits[k]?.kind==='value'&&<label className="field">{label} 조건<input value={limits[k].value??''} maxLength={200} onChange={e=>{setLimits(old=>({...old,[k]:{kind:'value',value:e.target.value}}));setConfirmed(false)}}/></label>}</div>)}<label style={{display:'flex',alignItems:'start',gap:8,margin:'12px 0'}}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>이 조건은 현재 공개 글 전체에 적용되며, 주관적 평가이고 후보를 자유롭게 추가할 수 있음을 확인합니다.</label><button className="btn primary" disabled={!ready||busy}>평가 질문 연결</button>{notice&&<Notice>{notice}</Notice>}</form>
}
function TasteComparison(){
 const [refresh,setRefresh]=useState(0),[target,setTarget]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<{state:string;topics?:number;pairs?:number;agreement_percent?:number}|null>(null)
 const consent=useLoad<boolean>('me/taste-consent?r='+refresh)
 async function toggle(){setBusy(true);setNotice('');setResult(null);try{await api('me/taste-consent','PUT',{enabled:!consent.value});setRefresh(n=>n+1)}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 async function compare(e:FormEvent){e.preventDefault();setBusy(true);setNotice('');setResult(null);try{setResult(await api('taste-compare/'+encodeURIComponent(target.trim().replace(/^@/,''))))}catch(e){setNotice(message(e))}finally{setBusy(false)}}
 return <section className="panel" style={{marginTop:18}}><h2>취향 궁합</h2><p className="muted">두 사람 모두 동의한 경우에만, 동일한 평가 질문에서 공통으로 순위를 매긴 항목의 순서 일치율을 비교합니다. 성격이나 관계 적합성을 판단하지 않습니다.</p>{consent.error?<Notice>{consent.error}</Notice>:<div className="headeractions"><button className="btn secondary" disabled={busy||consent.loading} onClick={toggle}>{consent.value?'취향 비교 동의 철회':'취향 비교에 동의'}</button><small>{consent.value?'동의 상태':'기본 비공개'}</small></div>}{consent.value&&<form onSubmit={compare} style={{marginTop:14}}><label className="field">비교할 작성자 이름<input maxLength={31} value={target} onChange={e=>{setTarget(e.target.value);setResult(null)}} placeholder="@작성자"/></label><button className="btn primary" disabled={busy||!target.trim()}>취향 비교</button></form>}{result&&<div style={{marginTop:14}}>{result.state==='comparable'?<><h2>{result.agreement_percent}% 순서 일치</h2><p>공통 질문 {result.topics}개 · 비교 가능한 항목 쌍 {result.pairs}개</p></>:result.state==='insufficient'?<p>비교 자료가 부족합니다. 공통 질문 2개 이상에서 각각 3개 이상의 공통 항목 쌍이 필요합니다.</p>:<p>비교할 수 없습니다. 두 작성자의 동의와 공개 랭킹이 필요합니다.</p>}</div>}{notice&&<Notice>{notice}</Notice>}</section>
}

export default function Workspace({view,a,b,initialQuery="",preview=false,starterEnabled=false,starterDbEnabled=false,starterEditorEntry,starterArticle,analyticsEnabled=false,adsenseConfig,purchaseLinks=[],previewDetail,homePath="/v2",cloudflareAuth=false,mediaEnabled=false}:{cloudflareAuth?:boolean;mediaEnabled?:boolean;homePath?:string;view:string;a?:string;b?:string;initialQuery?:string;preview?:boolean;starterEnabled?:boolean;starterDbEnabled?:boolean;starterEditorEntry?:StarterEntry;starterArticle?:StarterArticle;analyticsEnabled?:boolean;adsenseConfig?:AdSensePlacementConfig;purchaseLinks?:PurchaseLink[];previewDetail?:PreviewDetailData}){
 const [query,setQuery]=useState(initialQuery),[search,setSearch]=useState(initialQuery)
 const starterRelatedIds=useStarterReferenceRelated(starterEnabled&&starterDbEnabled&&view==='starter'?a:undefined)
 const feed=useLoad<Browse>(starterEnabled&&view==='starter'&&a?'':'browse'+(search?'?q='+encodeURIComponent(search):''))
 const data=feed.value??blank
 const links=[{icon:House,label:'홈',v:'home'},{icon:Grid2X2,label:'주제 탐색',v:'discover'},{icon:Layers,label:'내 랭킹',v:'mine'},{icon:Sparkles,label:'추천',v:'recommended'},{icon:Users,label:'팔로잉',v:'following'},{icon:Bookmark,label:'저장',v:'saved'},{icon:Bell,label:'알림',v:'notifications'},{icon:ListOrdered,label:'취향 기록',v:'taste'}]
 if(starterEnabled)links.splice(2,0,{icon:ListOrdered,label:'랭킹 콘텐츠',v:'starter'})
 const authors=Array.from(data.posts.reduce((m,p)=>m.set(p.handle,(m.get(p.handle)??0)+1),new Map<string,number>())).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5)
 const router=useRouter()
 const editorView=['create','create-topic','create-starter','edit'].includes(view)
 return <div className={'rwv2 rw-view-'+view+(editorView?' rw-editor-layout':'')+(view==='starter'&&a?' rw-article-view':'')}><header className="top"><div className="topinner"><Link className="brand" href={homePath}><Image src="/rankingwiki-v2-mark.svg" alt="" width={38} height={38} priority/><span>랭킹위키</span></Link><form className="search" onSubmit={e=>{e.preventDefault();if(view==='home'||view==='discover')setSearch(query.trim());else router.push(path('discover')+'?q='+encodeURIComponent(query.trim()))}}><Search size={22}/><input aria-label="랭킹 검색" placeholder="궁금한 랭킹을 검색해 보세요 (예: 최고의 게임, 가장 맛있는 음식)" value={query} onChange={e=>setQuery(e.target.value)}/></form><Link className="btn primary" href={path('create')}><Plus size={20}/> 랭킹 만들기</Link><Link className="header-icon" aria-label="알림" href={path('notifications')}><Bell size={23}/></Link><Link className="avatar header-avatar" aria-label="내 프로필" href={path('mine')}><UserRound size={22}/></Link></div></header>{preview&&<div className="preview-notice">개발 환경 · 운영 서비스와 분리되어 있습니다.</div>}<div className="layout"><aside className="left"><nav aria-label="주 메뉴">{links.map(({icon:Icon,label,v})=><Link key={v} className={'sideitem '+(view===v?'active':'')} href={v==='home'?homePath:path(v)}><Icon size={20} strokeWidth={1.8}/>{label}</Link>)}</nav><div className="rule"/><div className="side-title">함께 만드는 순위</div><div className="sidefoot">당신의 취향도 순위가 됩니다.<br/>© RankingWiki 2026<br/><Link href="/advertising-privacy">광고 및 개인정보 안내</Link></div></aside><main aria-label="랭킹위키 본문"><Suspense fallback={null}>{starterEnabled&&view==='starter'?<><StarterCatalog id={a} initialQuery={initialQuery} fromDb={starterDbEnabled} verifiedIds={starterRelatedIds} initialArticle={starterArticle} previewDetail={previewDetail}/>{starterArticle&&purchaseLinks.length>0&&<PurchaseAffiliate links={purchaseLinks}/>} {adsenseConfig&&starterArticle&&<AdSensePlacement key={starterArticle.id} config={adsenseConfig}/>} {starterDbEnabled&&a&&<StarterComments key={a} id={a}/>}</>:view==='home'||view==='discover'?<BrowseView mediaEnabled={mediaEnabled} data={data} discover={view==='discover'} search={search} starterEnabled={starterEnabled} starterDbEnabled={starterDbEnabled} feedError={feed.error} feedLoading={feed.loading}/>:view==='topic'&&a?<TopicView mediaEnabled={mediaEnabled} id={a} topics={data.topics} starterDbEnabled={starterDbEnabled}/>:view==='post'&&a&&b?<PostView mediaEnabled={mediaEnabled} handle={a} slug={b} topics={data.topics} starterDbEnabled={starterDbEnabled}/>:view==='profile'&&a?<Profile handle={a} mediaEnabled={mediaEnabled}/>:view==='mine'?<Mine cloudflareAuth={cloudflareAuth}/>:view==='review'?<><Review/><ProposalReview/><QuestionQueue/><CommentReview/><ReportReview/>{starterDbEnabled&&<StarterTopicReview/>}</>:view==='notifications'?<Notifications/>:view==='taste'?<><TasteView/><TasteComparison/></>:view==='item'&&a?<ItemView id={a}/>:['following','saved','recommended'].includes(view)?<CommunityFeed mediaEnabled={mediaEnabled} mode={view} starterDbEnabled={starterDbEnabled}/>:<Editor id={view==='edit'?a:undefined} topicSource={view==='create-topic'?a:undefined} starter={starterEnabled&&view==='create-starter'?starterEditorEntry:undefined} linkStarter={starterDbEnabled&&view==='create-starter'} mediaEnabled={mediaEnabled}/>}{analyticsEnabled&&<V2LaunchAnalytics />}<div className="sidefoot"><Link href="/advertising-privacy">광고 및 개인정보 안내</Link></div></Suspense></main>{!editorView&&<aside className="right"><Suspense fallback={null}>{starterEnabled&&view==='starter'&&a?<StarterRelated id={a} verifiedIds={starterRelatedIds}/>:<><div className="panel"><div className="panelhead"><h3><TrendingUp size={22}/> 인기 주제</h3></div>{data.topics.slice(0,5).map((t,i)=><Link className="trendrow" key={t.id} href={path('topic/'+t.id)}><span className={'trendnum trend-'+(i+1)}>{i+1}</span><b>{topicTitle(t.question)}</b><small title="참여 랭킹 수">{t.member_count.toLocaleString('ko-KR')}개</small></Link>)}{!data.topics.length&&<small>새로운 주제를 기다리고 있습니다.</small>}</div><div className="panel"><div className="panelhead"><h3><Users size={22}/> 최근 참여 작성자</h3></div>{authors.map(([handle,count],i)=><div className="creatorrow" key={handle}><span className="trendnum">{i+1}</span><div className="creatorinfo"><Person handle={handle} displayName={data.posts.find(p=>p.handle===handle)?.display_name}/><small>최근 목록에 {count}개</small></div><Link className="btn secondary" href={path('profile/'+handle)}>보기</Link></div>)}{!authors.length&&<small>첫 번째 작성자를 기다립니다.</small>}</div><div className="invitation"><span className="eyebrow">MY RANKING</span><h3>당신의 1위는 무엇인가요?</h3><p>정답은 없어도 취향은 있습니다.</p><Link href={path('create')} className="btn primary"><Plus size={16}/> 내 랭킹 만들기</Link></div></>}</Suspense></aside>}</div><nav className="mobilebar" aria-label="모바일 메뉴">{links.filter(l=>['home','discover','mine','notifications'].includes(l.v)).map(({icon:Icon,label,v})=><Link key={v} className={view===v?'active':''} href={v==='home'?homePath:path(v)}><Icon size={20}/>{label}</Link>)}<Link href={path('create')}><Plus size={20}/> 작성</Link></nav></div>
}
