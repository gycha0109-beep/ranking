'use client'
import Link from '@/components/RankingLink'
import {ArrowUpRight} from 'lucide-react'
import type {StarterEntry} from './StarterContent'
import type {StarterAsset} from './StarterVisualBase'
type CardEntry=Pick<StarterEntry,'id'|'type'|'category'|'title'|'body'|'items'> & {option_count?:number;cover?:StarterAsset|null}
const label=(t:string)=>t==='참여'?'시민 참여 주제':t==='객관'?'객관 데이터':'편집 추천'
const href=(x:Pick<StarterEntry,'id'>)=>'/v2/starter/'+x.id.toLowerCase()
function Badge({entry:x}:{entry:Pick<StarterEntry,'type'>}){return <span className={'rw-kind '+(x.type==='참여'?'community':x.type==='객관'?'data':'editorial')}>{label(x.type)}</span>}
export function StarterCard({entry:x,visual}:{entry:CardEntry;visual:React.ReactNode}){
 return <Link className="rw-discovery-card" href={href(x)}><div className="rw-discovery-image">{visual}<div className="rw-card-badge"><Badge entry={x}/></div><span className="rw-card-category">{x.category}</span></div><div className="rw-discovery-body"><h3>{x.title}</h3><p>{x.body}</p><div className="rw-card-preview">{x.items.slice(0,3).map((i,n)=><div key={i.label}><b>{x.type==='참여'?'·':x.type==='객관'?x.items.findIndex(v=>v.note===i.note)+1:n+1}</b><span>{i.label}</span></div>)}</div><footer><span>{x.option_count??x.items.length}개 항목</span><b>{x.type==='참여'?'참여하기':'랭킹 보기'} <ArrowUpRight size={13}/></b></footer></div></Link>
}
