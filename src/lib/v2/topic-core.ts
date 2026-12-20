import { createHash } from 'node:crypto'

export const CONTRACT_VERSION = 'question-v1'
export type Limit = { kind: 'unknown' } | { kind: 'any' } | { kind: 'value'; value: string }
export const LIMIT_KEYS = ['scope', 'platform', 'market', 'budget', 'period', 'edition'] as const
export type LimitKey = typeof LIMIT_KEYS[number]
export type Question = {
  subject: string
  intent: string
  direction: 'higher' | 'lower' | 'unknown'
  method: 'subjective' | 'metric' | 'unknown'
  candidates: 'open' | 'closed' | 'unknown'
  closedItems?: string[]
  limits: Record<LimitKey, Limit>
  verified: boolean
}
export type Topic = { id: string; question: Question; title: string; itemIds: string[] }
export type Relation = 'accepted' | 'related' | 'hold' | 'unrelated'
export function normalized(s: string): string {
  return s.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ')
}
const cmp = (a: string,b: string) => a < b ? -1 : a > b ? 1 : 0
export function resolveItem(label: string, records: readonly { id: string; label: string; aliases: string[]; discriminator?: string }[], discriminator?: string) {
  const n = normalized(label)
  const options = [...new Set(records.filter(r => (normalized(r.label) === n || r.aliases.some(a => normalized(a) === n)) &&
    (discriminator === undefined || (r.discriminator !== undefined && normalized(r.discriminator) === normalized(discriminator)))).map(r => r.id))].sort(cmp)
  return options.length === 1 ? { state: 'resolved' as const, id: options[0] } :
    { state: options.length ? 'ambiguous' as const : 'unresolved' as const, candidates: options }
}
function limitValue(l: Limit): string | undefined {
  if (l?.kind === 'any') return 'any'
  if (l?.kind === 'value' && typeof l.value === 'string' && normalized(l.value)) return 'value:' + normalized(l.value)
  return undefined
}
function canonical(q: Question) {
  const subject = normalized(q.subject)
  const intent = normalized(q.intent)
  if (!subject || !intent || q.method !== 'subjective' || !['higher','lower'].includes(q.direction) || !['open','closed'].includes(q.candidates)) return null
  const limits = LIMIT_KEYS.map(k => limitValue(q.limits[k]))
  if (limits.some(v => v === undefined)) return null
  const items = q.candidates === 'closed' ? [...new Set(q.closedItems ?? [])].sort(cmp) : []
  if (q.candidates === 'closed' && (items.length < 2 || items.some(i => !i.trim()))) return null
  return JSON.stringify([CONTRACT_VERSION,subject,intent,q.direction,q.method,q.candidates,items,limits])
}
export function contractKey(q: Question): string | null {
  const value = canonical(q)
  return q.verified === true && value ? createHash('sha256').update(value).digest('hex') : null
}
export function compareQuestions(a: Question,b: Question): { relation: Relation; reasons: string[] } {
  if (!normalized(a.subject) || normalized(a.subject) !== normalized(b.subject)) return {relation:'unrelated',reasons:['subject'] }
  const conflicts: string[] = []
  if (normalized(a.intent) && normalized(b.intent) && normalized(a.intent) !== normalized(b.intent)) conflicts.push('intent')
  for (const k of ['direction','method','candidates'] as const) {
    if (a[k] !== 'unknown' && b[k] !== 'unknown' && a[k] !== b[k]) conflicts.push(k)
  }
  for (const k of LIMIT_KEYS) {
    const x = limitValue(a.limits[k]),y = limitValue(b.limits[k])
    if (x !== undefined && y !== undefined && x !== y) conflicts.push(k)
  }
  if (a.candidates === 'closed' && b.candidates === 'closed' && a.closedItems?.length && b.closedItems?.length &&
    JSON.stringify([...new Set(a.closedItems)].sort(cmp)) !== JSON.stringify([...new Set(b.closedItems)].sort(cmp))) conflicts.push('closedItems')
  if (conflicts.length) return {relation:'related',reasons:conflicts}
  const x = contractKey(a), y = contractKey(b)
  if (x !== null && x === y) return {relation:'accepted',reasons:['verified_contract_match']}
  return {relation:'hold',reasons:['unverified_or_incomplete_contract']}
}
function grams(value: string) {
  const s = Array.from(normalized(value).replace(/\s+/gu,''))
  return new Set(s.length < 2 ? s : s.slice(0,-1).map((c,i) => c+s[i+1]))
}
function jaccard(a:Set<string>,b:Set<string>) {
  const n = [...a].filter(x=>b.has(x)).length
  return n / (a.size+b.size-n || 1)
}
export function discoverTopics(question: Question,title: string,items: readonly string[],topics: readonly Topic[], limit=100, semanticCandidateIds: readonly string[] = []) {
  const key = contractKey(question)
  const text = grams(title+' '+question.subject+' '+question.intent)
  const itemSet = new Set(items)
  const candidates = topics.map(t=>({t,decision:compareQuestions(question,t.question),
    lexical:jaccard(text,grams(t.title+' '+t.question.subject+' '+t.question.intent)),
    overlap:jaccard(itemSet,new Set(t.itemIds))}))
  const scores = new Map<string,number>()
  for (const channel of ['lexical','overlap'] as const) {
    candidates.filter(c=>c[channel]>0).sort((a,b)=>b[channel]-a[channel]||cmp(a.t.id,b.t.id)).forEach((c,i)=>scores.set(c.t.id,(scores.get(c.t.id)??0)+1/(60+i+1)))
  }
  // Ordered, model-scoped candidate IDs supplied by the trusted search worker.
  // A retrieval hit never changes the verified-question comparison.
  const knownIds = new Set(topics.map(t => t.id))
  const semantic = [...new Set(semanticCandidateIds)].filter(id => knownIds.has(id)).slice(0,100)
  semantic.forEach((id,i) => scores.set(id,(scores.get(id)??0)+1/(60+i+1)))
  const matches = candidates.filter(c=>c.decision.relation==='accepted').sort((a,b)=>cmp(a.t.id,b.t.id))
  const related = candidates.filter(c=>c.decision.relation!=='accepted' && (c.decision.relation!=='unrelated'||scores.has(c.t.id)))
    .sort((a,b)=>(scores.get(b.t.id)??0)-(scores.get(a.t.id)??0)||cmp(a.t.id,b.t.id))
    .slice(0,Math.max(0,Math.min(100,limit))).map(c=>({id:c.t.id,relation:c.decision.relation==='unrelated'?'candidate' as const:c.decision.relation,reasons:c.decision.relation==='unrelated'?['retrieval_only']:c.decision.reasons}))
  // Multiple identical topic contracts are a data integrity error, not permission to merge.
  if (matches.length>1) return { action:'hold' as const,reason:'duplicate_contract',related }
  if (matches.length===1) return { action:'connect' as const,topicId:matches[0].t.id,related }
  if (!key) return {action:'hold' as const,reason:'unverified_or_incomplete_contract',related}
  return {action:'create' as const,contractKey:key,related}
}
