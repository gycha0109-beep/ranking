import { aggregate } from './aggregate-core'
import { compareQuestions, contractKey, type Question } from './topic-core'

export type Publication = {
  postId: string
  versionId: string
  authorId: string
  title: string
  question: Question
  // Server-projected, current, approved, public, non-suspended, permitted item IDs only.
  eligible: boolean
  selected: boolean
  itemIds: string[]
}
type KnownTopic = { id:string; question:Question; title:string }
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0
// Pure whole-input reference projection. Persistence, eligibility read, CAS and permissions
// must be supplied by the worker; do not invoke with client-controlled verified/eligible flags.
export function projectTopics(publications:readonly Publication[], known:readonly KnownTopic[] = []) {
  const topics=new Map<string,KnownTopic>()
  const seenIds=new Set<string>()
  for(const t of known){
    const key=contractKey(t.question)
    if(!key||topics.has(key)||seenIds.has(t.id))throw Error('invalid known topics')
    topics.set(key,t);seenIds.add(t.id)
  }
  const current=publications.filter(p=>p.eligible).sort((a,b)=>cmp(a.postId,b.postId))
  const seenPosts=new Set<string>(),seenVersions=new Set<string>()
  const accepted=new Map<string,Publication[]>()
  const held:string[]=[]
  for(const p of current){
    if(seenPosts.has(p.postId)||seenVersions.has(p.versionId))throw Error('duplicate current publication')
    seenPosts.add(p.postId);seenVersions.add(p.versionId)
    const key=contractKey(p.question)
    if(!key){held.push(p.postId);continue}
    if(!topics.has(key)){
      const id='topic-'+key
      if(seenIds.has(id))throw Error('topic id conflict')
      topics.set(key,{id,question:p.question,title:p.question.subject+' · '+p.question.intent});seenIds.add(id)
    }
    const list=accepted.get(key)??[]
    list.push(p);accepted.set(key,list)
  }
  const topicEntries=[...topics.entries()].sort((a,b)=>cmp(a[1].id,b[1].id))
  return {heldPostIds:held,topics:topicEntries.map(([key,t])=>{
    const members=accepted.get(key)??[]
    const authors=new Map<string,Publication[]>()
    for(const p of members.filter(p=>p.selected)){
      const rows=authors.get(p.authorId)??[]
      rows.push(p);authors.set(p.authorId,rows)
    }
    // Conflicting selected posts for one author are not averaged or silently preferred.
    const conflictAuthorIds=[...authors].filter(([,rows])=>rows.length!==1).map(([id])=>id).sort(cmp)
    const selected=[...authors.values()].filter(rows=>rows.length===1).map(rows=>rows[0])
    const snapshot=aggregate(selected.map(p=>({authorId:p.authorId,versionId:p.versionId,itemIds:p.itemIds})))
    const relatedTopicIds=members.length===0?[]:topicEntries.filter(([k,other])=>k!==key&&(accepted.get(k)?.length??0)>0&&compareQuestions(t.question,other.question).relation==='related').map(([,other])=>other.id)
    return {id:t.id,title:t.title,question:t.question,contractKey:key,
      state:members.length===0?'archived' as const:snapshot.state==='ranked'?'live' as const:'provisional' as const,
      memberPostIds:members.map(p=>p.postId),contributingPostIds:selected.map(p=>p.postId).sort(cmp),
      conflictAuthorIds,relatedTopicIds,snapshot}
  })}
}
