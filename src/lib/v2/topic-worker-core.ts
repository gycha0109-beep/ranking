/** Shared runner for the existing CLI and the optional hosted scheduler. */
import type { Contribution } from './aggregate-core'
type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>
type Calculator = (input: readonly Contribution[]) => unknown
type WorkMember = Contribution & { postId: string; selected: boolean }
type Work = { topicId: string; inputHash: string; members: WorkMember[] }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hash = /^[a-f0-9]{64}$/
const isUUID = (x:unknown): x is string => typeof x === 'string' && uuid.test(x)
const isMember = (v:unknown): v is WorkMember => {
  if (!v || typeof v !== 'object') return false
  const x = v as Record<string,unknown>
  return isUUID(x.postId) && isUUID(x.versionId) && isUUID(x.authorId) && typeof x.selected === 'boolean' &&
    Array.isArray(x.itemIds) && x.itemIds.length <= 30 && x.itemIds.every(isUUID)
}
export async function runTopicBatch(rpc:Rpc, calculate:Calculator, limit:number) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw Error('invalid batch size')
  const topics = await rpc('v2_pending_topics',{p_limit:limit})
  if (!Array.isArray(topics) || topics.length>limit || !topics.every(isUUID) || new Set(topics).size!==topics.length) throw Error('invalid topic list')
  const stats = {pending:topics.length,completed:0,stale:0,failed:0}
  for (const topic of topics) {
    try {
      const candidate = await rpc('v2_get_topic_work',{p_topic:topic})
      if (candidate===null) {stats.stale++;continue}
      if (!candidate || typeof candidate!=='object') throw Error('invalid work')
      const work=candidate as Partial<Work>
      if (work.topicId!==topic || typeof work.inputHash!=='string' || !hash.test(work.inputHash) ||
          !Array.isArray(work.members) || work.members.length>10000 || !work.members.every(isMember)) throw Error('invalid work')
      const result=calculate(work.members.filter(m=>m.selected).map(m=>({authorId:m.authorId,versionId:m.versionId,itemIds:m.itemIds})))
      const accepted=await rpc('v2_commit_topic_snapshot',{p_topic:topic,p_input_hash:work.inputHash,p_result:result})
      if (accepted===true) stats.completed++
      else if (accepted===false) stats.stale++
      else stats.failed++
    } catch {stats.failed++}
  }
  return stats
}
