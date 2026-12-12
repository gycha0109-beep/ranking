import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
const directory=mkdtempSync(join(tmpdir(),'rw-v2-core-'))
let aggregate, contractKey, compareQuestions, discoverTopics, resolveItem, projectTopics
try {
  for (const name of ['aggregate-core','topic-core','topic-projection']) {
    const file=new URL('../../src/lib/v2/'+name+'.ts',import.meta.url)
    const output=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
      .replace(/from '([.][/]aggregate-core|[.][/]topic-core)'/g,"from '$1.mjs'")
    writeFileSync(join(directory,name+'.mjs'),output)
  }
  ;({aggregate}=await import(pathToFileURL(join(directory,'aggregate-core.mjs')).href))
  ;({contractKey,compareQuestions,discoverTopics,resolveItem}=await import(pathToFileURL(join(directory,'topic-core.mjs')).href))
  ;({projectTopics}=await import(pathToFileURL(join(directory,'topic-projection.mjs')).href))
} finally { rmSync(directory,{recursive:true,force:true}) }
const any={kind:'any'}
const base={subject:'RPG 게임',intent:'종합 선호',direction:'higher',method:'subjective',candidates:'open',limits:{scope:any,platform:any,market:any,budget:any,period:any,edition:any},verified:true}
const topic={id:'rpg',title:'역대 좋아하는 RPG',question:base,itemIds:['x','y']}
const variant=(k,v)=>({...base,limits:{...base.limits,[k]:v}})
const rows=(...lists)=>lists.map((itemIds,i)=>({authorId:'author-'+i,versionId:'version-'+i,itemIds}))
test('normalized verified exact contract connects',()=>{
  const q={...base,subject:'ＲＰＧ  게임'}
  assert.equal(contractKey(q),contractKey(base))
  assert.equal(discoverTopics(q,'내 인생 최고의 RPG',['z'],[topic]).action,'connect')
})
test('all important constraints differ => related',()=>{
  for(const k of Object.keys(base.limits)){
    const q=variant(k,{kind:'value',value:'different'})
    assert.equal(compareQuestions(q,base).relation,'related')
    assert.equal(discoverTopics(q,'역대 최고의 RPG',['x','y'],[topic]).action,'create')
  }
})
test('unknown cannot imply unrestricted',()=>{
  const q=variant('period',{kind:'unknown'})
  assert.equal(contractKey(q),null)
  assert.equal(compareQuestions(q,base).relation,'hold')
  assert.equal(discoverTopics(q,'RPG',['x','y'],[topic]).action,'hold')
})
test('unverified AI or user text cannot authorize aggregation',()=>{
  assert.equal(contractKey({...base,verified:false}),null)
  assert.equal(compareQuestions({...base,verified:false},base).relation,'hold')
})
test('different intent and metric cannot aggregate',()=>{
  assert.equal(compareQuestions({...base,intent:'난이도'},base).relation,'related')
  assert.equal(compareQuestions({...base,method:'metric'},base).relation,'related')
  assert.equal(contractKey({...base,method:'metric'}),null)
})
test('closed candidates must match regardless of order',()=>{
  const a={...base,candidates:'closed',closedItems:['y','x']}
  assert.equal(contractKey(a),contractKey({...a,closedItems:['x','y']}))
  assert.equal(compareQuestions(a,{...a,closedItems:['x','z']}).relation,'related')
  assert.equal(contractKey({...a,closedItems:['x']}),null)
})
test('topic creation, duplicate contracts, no transitive merge',()=>{
  assert.equal(discoverTopics(base,'RPG',[],[]).action,'create')
  assert.equal(discoverTopics(base,'RPG',[],[topic,{...topic,id:'dup'}]).action,'hold')
  assert.equal(discoverTopics({...base,intent:'스토리'},'RPG',['x','y'],[topic]).action,'create')
  assert.equal(discoverTopics({...base,subject:'액션 게임'},'RPG',['x','y'],[topic]).action,'create')
})
test('item aliases and ambiguous names',()=>{
  const items=[{id:'old',label:'Final Fantasy VII',aliases:['파판7'],discriminator:'1997'},{id:'new',label:'Final Fantasy VII Remake',aliases:['파판7'],discriminator:'2020'}]
  assert.equal(resolveItem('파판7',items).state,'ambiguous')
  assert.deepEqual(resolveItem('파판7',items,'2020'),{state:'resolved',id:'new'})
  assert.equal(resolveItem('파판8',items).state,'unresolved')
})
test('pairwise rank example and exact repeatable result',()=>{
  const input=rows(['x','y','z'],['y','x','z'],['x','y','z'])
  const out=aggregate(input)
  assert.deepEqual(out.items.map(i=>[i.id,i.rank]),[['x',1],['y',2],['z',3]])
  assert.deepEqual(aggregate([...input].reverse()),out)
  assert.deepEqual(aggregate([...input,input[0]]),out)
})
test('missing item is not a loss; insufficient support unranked',()=>{
  const out=aggregate(rows(['x','y','z'],['y','x'],['x','y'],['w','v']))
  assert.deepEqual(out.items.filter(i=>i.rank!==null).map(i=>i.id),['x','y'])
  assert.equal(out.items.find(i=>i.id==='w').rank,null)
  assert.equal(out.items.find(i=>i.id==='z').rank,null)
})
test('duplicate author conflicts, canonical duplicates collapse',()=>{
  const input=rows(['x','y'],['x','y'],['x','y'])
  assert.throws(()=>aggregate([...input,{...input[0],versionId:'other',itemIds:['y','x']}]))
  assert.deepEqual(aggregate(input),aggregate([{...input[0],itemIds:['x','x','y']},...input.slice(1)]))
})
test('disconnected graphs no global rank',()=>{
  const out=aggregate(rows(['x','y'],['y','x'],['p','q'],['p','q']))
  assert.equal(out.state,'disconnected')
  assert.ok(out.items.every(i=>i.rank===null))
})
test('ties and minimum participants',()=>{
  assert.equal(aggregate(rows(['x','y'],['y','x'])).state,'insufficient')
  const out=aggregate(rows(['x','y'],['y','x'],['x','y'],['y','x']))
  assert.deepEqual(out.items.map(i=>i.rank),[1,1])
  assert.deepEqual(out.items.map(i=>i.scoreExact),['0/1','0/1'])
})
test('cycles are honest ties',()=>{
  const out=aggregate(rows(['x','y','z'],['y','z','x'],['z','x','y']))
  assert.deepEqual(out.items.map(i=>i.rank),[1,1,1])
})

test('unrelated third author does not meet the core participation threshold',()=>{
  const out=aggregate(rows(['x','y'],['x','y'],['p','q']))
  assert.equal(out.state,'insufficient')
  assert.equal(out.rankedAuthorCount,0)
})
test('retrieval alone does not approve semantic relationships',()=>{
  const result=discoverTopics({...base,subject:'Other subject'},topic.title,['x','y'],[topic])
  assert.equal(result.action,'create')
  assert.equal(result.related[0].relation,'candidate')
})

const publication=(id,question,itemIds,opts={})=>({postId:id,versionId:id+'-v1',authorId:id,title:id,question,itemIds,eligible:true,selected:true,...opts})
test('whole publication loop: new topic, separate intent, activation, withdrawal and stable topic',()=>{
  const a=publication('a',base,['x','y','z'])
  const b=publication('b',base,['y','x','z'])
  const c=publication('c',{...base,intent:'스토리'},['z','y','x'])
  const d=publication('d',base,['x','y','z'])
  const initial=projectTopics([a])
  const key=initial.topics[0].id
  assert.equal(initial.topics[0].state,'provisional')
  const result=projectTopics([a,b,c,d],initial.topics)
  const main=result.topics.find(t=>t.id===key)
  assert.equal(main.state,'live')
  assert.deepEqual(main.memberPostIds,['a','b','d'])
  assert.equal(main.relatedTopicIds.length,1)
  assert.deepEqual(main.snapshot.items.map(i=>[i.id,i.rank]),[['x',1],['y',2],['z',3]])
  const withdrawn=projectTopics([a,b,c,{...d,eligible:false}],result.topics)
  assert.equal(withdrawn.topics.find(t=>t.id===key).state,'provisional')
  assert.ok(withdrawn.topics.find(t=>t.id===key).snapshot.items.every(i=>i.rank===null))
  assert.equal(projectTopics([a,b,c,d].reverse(),initial.topics).topics.find(t=>t.id===key).snapshot.inputHash,main.snapshot.inputHash)
})
test('explicit selection and ambiguous publication protect aggregate',()=>{
  const a=publication('a',base,['x','y'])
  const b=publication('b',base,['x','y'])
  const c=publication('c',base,['x','y'])
  const duplicate=publication('d',base,['y','x'],{authorId:'a'})
  const unsure=publication('e',variant('period',{kind:'unknown'}),['x','y'])
  const result=projectTopics([a,b,c,duplicate,unsure])
  assert.deepEqual(result.heldPostIds,['e'])
  assert.deepEqual(result.topics[0].conflictAuthorIds,['a'])
  assert.deepEqual(result.topics[0].contributingPostIds,['b','c'])
  assert.equal(result.topics[0].state,'provisional')
  assert.equal(projectTopics([a,b,c,{...duplicate,selected:false}]).topics[0].state,'live')
  assert.throws(()=>projectTopics([a,{...a,versionId:'duplicate'}]))
})
test('empty old topic is archived and has no public relations or rank',()=>{
  const a=publication('a',base,['x','y'])
  const old=projectTopics([a]).topics
  const result=projectTopics([],old).topics[0]
  assert.equal(result.id,old[0].id)
  assert.equal(result.state,'archived')
  assert.deepEqual(result.memberPostIds,[])
  assert.deepEqual(result.relatedTopicIds,[])
  assert.deepEqual(result.snapshot.items,[])
})
test('vector candidates affect discovery only, never aggregate approval',()=>{
  const q={...base,subject:'role-playing titles',verified:false}
  const result=discoverTopics(q,'unrelated wording',[],[topic],100,['unknown','rpg','rpg'])
  assert.equal(result.action,'hold')
  assert.deepEqual(result.related.map(x=>[x.id,x.relation]),[['rpg','candidate']])
  const conflict={...base,intent:'난이도'}
  const separate=discoverTopics(conflict,topic.title,['x','y'],[topic],100,['rpg'])
  assert.equal(separate.action,'create')
  assert.equal(separate.related[0].relation,'related')
})