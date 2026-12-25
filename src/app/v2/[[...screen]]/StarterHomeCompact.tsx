'use client'
import Link from '@/components/RankingLink'
import {StarterCard} from './StarterCard'
import {StarterVisualBase,type StarterAsset} from './StarterVisualBase'
import home from './starter-home-compact.json'
export function StarterHome(){
 const picks=home.cards
 return <section className="rw-home-content"><div className="sectionhead"><h2>랭킹위키 콘텐츠</h2><Link className="textlink" href="/v2/starter">전체 {home.total}개 보기 →</Link></div><div className="rw-discovery-grid">{picks.map(({entry,label,asset,context})=><StarterCard key={entry.id} entry={entry} visual={<StarterVisualBase category={entry.category} label={label??undefined} cover={!label} candidate={asset as StarterAsset|null} context={context}/>}/>)}</div></section>
}
