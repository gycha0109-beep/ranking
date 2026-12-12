import { buildRf1BehaviorProfile, rankRf1Feed, type Rf1BehaviorEvent, type Rf1FeedCandidate, type Rf1PolicyBundle } from '../recommendation/rf1-core'
import { RF1_INITIAL_POLICY_CANDIDATE_V1 } from '../recommendation/rf1-initial-policy-calibration'

type Signal={id:string;created_at:string;items:string[]}
export type V2FeedRow={id:string;handle:string;slug:string;version_id:string;title:string;criteria_text:string;published_at:string;preview:string[];topic_id:string|null;items:string[];followed:boolean;overlap:number;likes:number;saves:number}
type Input={referenceTime:string;signals:Signal[];candidates:V2FeedRow[]}

// Home feed has no source ranking. Do not pretend legacy categories or neighborhood identity exist.
const original=RF1_INITIAL_POLICY_CANDIDATE_V1
export const V2_RF1_POLICY: Rf1PolicyBundle={
 ...original,policyBundleVersion:'v2-home-rf1-experimental-1',
 neighborhood:{...original.neighborhood,policyVersion:'v2-home-neighborhood-1',tierBase:{A:0.8,B:0.45,C:0.2,D:0},itemJaccardWeight:1,lexicalJaccardWeight:0},
 score:{...original.score,policyVersion:'v2-home-score-1',componentWeightsByMaturity:{
 EMPTY:{neighborhood:0.35,interest:0.05,freshness:0.55,popularity:0.05},
 EMERGING:{neighborhood:0.40,interest:0.20,freshness:0.35,popularity:0.05},
 ESTABLISHED:{neighborhood:0.40,interest:0.35,freshness:0.20,popularity:0.05},
 }},
 scorePolicyVersion:'v2-home-score-1',
}
export function rankV2Feed(input:Input){
 if(!Array.isArray(input.signals)||input.signals.length>200||!Array.isArray(input.candidates)||input.candidates.length>100)throw Error('invalid feed bounds')
 const union=new Set(input.signals.flatMap(s=>s.items))
 const events:Rf1BehaviorEvent[]=input.signals.map(s=>({eventId:s.id,eventType:'SAVE',occurredAt:s.created_at,magnitude:1,features:[...new Set(s.items)].map(id=>({kind:'item',id}))}))
 const profile=buildRf1BehaviorProfile(events,input.referenceTime,V2_RF1_POLICY.behavior,V2_RF1_POLICY.maturity)
 const candidates:Rf1FeedCandidate[]=input.candidates.map(p=>{
  const items=[...new Set(p.items)]
  const overlap=items.filter(i=>union.has(i)).length
  // Internal compatibility slots for diversity only; no operator taxonomy.
  return {rankingId:p.id,categoryId:p.topic_id??'unassigned',subcategoryId:p.handle,rankingType:'personal',itemIds:items,
   publishedAt:p.published_at,neighborhood:{tier:p.followed?'A':overlap?'B':'D',itemJaccard:overlap/Math.max(1,new Set([...union,...items]).size),lexicalJaccard:0},
   uniqueViewCount:0,likeCount:p.likes,bookmarkCount:p.saves,recentExposureCount:0}
 })
 const ranking=rankRf1Feed({candidates,profile,session:null,referenceTime:input.referenceTime,seed:'v2-home',policy:V2_RF1_POLICY})
 const byId=new Map(input.candidates.map(p=>[p.id,p])), counts=new Map<string,number>()
 const posts=[]
 for(const entry of ranking.candidates){
  const p=byId.get(entry.rankingId)!
  if((counts.get(p.handle)??0)>=2)continue
  counts.set(p.handle,(counts.get(p.handle)??0)+1)
  // Explicit projection: never expose private signal state or score internals.
  posts.push({id:p.id,handle:p.handle,slug:p.slug,version_id:p.version_id,title:p.title,criteria_text:p.criteria_text,published_at:p.published_at,preview:p.preview,topic_id:p.topic_id,reason:p.followed?'followed_author':p.items.some(i=>union.has(i))?'shared_items':'recent'})
  if(posts.length===24)break
 }
 return {posts,ranking,profile}
}
