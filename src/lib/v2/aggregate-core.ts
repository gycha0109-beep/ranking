import { createHash } from 'node:crypto'

export const ALGORITHM_VERSION = 'pairwise-shrinkage-v1-experimental'
export type Contribution = { authorId: string; versionId: string; itemIds: string[] }
export type RankedItem = { id:string; support:number; comparisons:number; rank:number|null; scoreExact:string|null; status:'ranked'|'insufficient'|'disconnected' }
const cmp = (a:string,b:string) => a<b?-1:a>b?1:0
type Fraction = [bigint,bigint]
const zero = BigInt(0), one = BigInt(1)
function gcd(a:bigint,b:bigint):bigint { a=a<zero?-a:a; while(b!==zero){const t=b;b=a%b;a=t} return a }
function fraction(a:bigint,b:bigint):Fraction {
  if(b<=zero) throw Error('invalid denominator')
  const g=gcd(a,b)
  return [a/g,b/g]
}
function add(a:Fraction,b:Fraction):Fraction { return fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]) }
function compare(a:Fraction,b:Fraction) { const x=a[0]*b[1]-b[0]*a[1]; return x<zero?-1:x>zero?1:0 }
export function aggregate(input:readonly Contribution[]) {
  const byAuthor=new Map<string,Contribution>()
  for(const c of input) {
    if(!c.authorId.trim()||!c.versionId.trim()||c.itemIds.length>30||c.itemIds.some(i=>!i.trim())) throw Error('invalid contribution')
    const canonical={authorId:c.authorId,versionId:c.versionId,itemIds:[...new Set(c.itemIds)]}
    const old=byAuthor.get(c.authorId)
    if(old && JSON.stringify(old)!==JSON.stringify(canonical)) throw Error('multiple selected contributions for one author')
    byAuthor.set(c.authorId,canonical)
  }
  const rows=[...byAuthor.values()].filter(c=>c.itemIds.length>=2).sort((a,b)=>cmp(a.authorId,b.authorId))
  const inputHash=createHash('sha256').update(JSON.stringify([ALGORITHM_VERSION,rows])).digest('hex')
  const support=new Map<string,number>()
  const pairs=new Map<string,{a:string;b:string;winA:number;winB:number}>()
  for(const c of rows) {
    for(const i of c.itemIds) support.set(i,(support.get(i)??0)+1)
    for(let i=0;i<c.itemIds.length;i++) for(let j=i+1;j<c.itemIds.length;j++){
      const x=c.itemIds[i],y=c.itemIds[j], [a,b]=[x,y].sort(cmp), key=JSON.stringify([a,b])
      const p=pairs.get(key)??{a,b,winA:0,winB:0}
      if(x===a)p.winA++;else p.winB++
      pairs.set(key,p)
    }
  }
  const ids=[...support.keys()].sort(cmp)
  const eligible=new Set(ids.filter(i=>support.get(i)!>=2))
  const neighbors=new Map<string,Set<string>>([...eligible].map(i=>[i,new Set<string>()]))
  const sums=new Map<string,Fraction>(ids.map(i=>[i,[zero,one]]))
  const comparisons=new Map<string,number>()
  for(const p of pairs.values()){
    const n=p.winA+p.winB
    if(n<2||!eligible.has(p.a)||!eligible.has(p.b))continue
    neighbors.get(p.a)!.add(p.b);neighbors.get(p.b)!.add(p.a)
    const margin=fraction(BigInt(p.winA-p.winB),BigInt(n+4))
    sums.set(p.a,add(sums.get(p.a)!,margin));sums.set(p.b,add(sums.get(p.b)!,[-margin[0],margin[1]]))
    comparisons.set(p.a,(comparisons.get(p.a)??0)+n);comparisons.set(p.b,(comparisons.get(p.b)??0)+n)
  }
  const components:string[][]=[]
  const visited=new Set<string>()
  for(const i of eligible){
    if(visited.has(i))continue
    const queue=[i];visited.add(i)
    for(let cursor=0;cursor<queue.length;cursor++)for(const n of neighbors.get(queue[cursor])!){
      if(!visited.has(n)){visited.add(n);queue.push(n)}
    }
    if(queue.length>=2)components.push(queue.sort(cmp))
  }
  const component=components.length===1?new Set(components[0]):new Set<string>()
  const coreAuthors=rows.filter(c=>c.itemIds.filter(i=>component.has(i)).length>=2).length
  const core=component.size>=2&&coreAuthors>=3?component:new Set<string>()
  const scores=new Map<string,Fraction>([...core].map(i=>{const [a,b]=sums.get(i)!;return [i,fraction(a,b*BigInt(core.size-1))]}))
  const ordered=[...core].sort((a,b)=>compare(scores.get(b)!,scores.get(a)!)||cmp(a,b))
  const ranked:RankedItem[]=ordered.map((id,index)=>{
    let first=index
    while(first>0&&compare(scores.get(id)!,scores.get(ordered[first-1])!)===0)first--
    const score=scores.get(id)!
    return {id,support:support.get(id)!,comparisons:comparisons.get(id)??0,rank:first+1,scoreExact:score[0]+'/'+score[1],status:'ranked'}
  })
  for(const id of ids.filter(i=>!core.has(i)))ranked.push({id,support:support.get(id)!,comparisons:comparisons.get(id)??0,rank:null,scoreExact:null,status:rows.length>=3&&components.length>1&&components.some(c=>c.includes(id))?'disconnected':'insufficient'})
  return { algorithmVersion:ALGORITHM_VERSION,inputHash,eligibleAuthorCount:rows.length,rankedAuthorCount:core.size?coreAuthors:0,state:ordered.length?'ranked' as const:components.length>1&&rows.length>=3?'disconnected' as const:'insufficient' as const,items:ranked }
}
