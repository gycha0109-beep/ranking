import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {combineStarterMedia,resolveStarterAsset} from '../../src/lib/v2/starter-media.mjs'

const example = Object.freeze({source:'https://example.test/source',artist:'credited photographer',license:'CC BY 4.0'})
const shared = Object.freeze({source:'https://example.test/science',artist:'credited researcher',license:'CC BY-SA 4.0'})
const registry={items:{'과학:지구':example, 지구:shared, 화성:shared}, context:{화성:example}}
test('starter media keeps exact identity and attribution, and shares only the intended fallback scope',()=>{
  assert.deepEqual(resolveStarterAsset(registry,'과학','지구'),{bucket:'items',key:'과학:지구',asset:example})
  assert.deepEqual(resolveStarterAsset(registry,'과학','화성'),{bucket:'items',key:'화성',asset:shared})
  assert.deepEqual(resolveStarterAsset(registry,'영화','화성'),{bucket:'context',key:'화성',asset:example})
  assert.equal(resolveStarterAsset(registry,'게임','화성'),undefined)
  assert.equal(resolveStarterAsset(registry,'과학','__proto__'),undefined)
})
test('objective planet pages share credited canonical media keys',()=>{
  const folder='../../src/app/v2/[[...screen]]/';
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'));
  const media=combineStarterMedia(load('starter-media'),load('starter-illustrations')), entries=load('starter-content');
  const ids=['RW493','RW494','RW496','RW497','RW502','RW503','RW504','RW508'];
  const keys=new Map()
  for(const id of ids){
    const entry=entries.find(x=>x.id===id)
    assert.equal(entry.type,'객관')
    for(const item of entry.items){
      const r=resolveStarterAsset(media,entry.category,item.label,entry.id);
      assert.ok(r?.asset?.source&&r.asset.artist&&r.asset.license&&!r.asset.previewOnly)
      const id=r.bucket+':'+r.key;
      if(keys.has(item.label))assert.equal(keys.get(item.label),id)
      keys.set(item.label,id)
    }
  }
  assert.equal(keys.size,8);
})

test('article-specific assets never leak into other topics with the same option label',()=>{
  const folder='../../src/app/v2/[[...screen]]/';
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'));
  const media=combineStarterMedia(load('starter-media'),load('starter-illustrations'));
  const check=(category,label,topicId,otherId,source)=>{
    const resolved=resolveStarterAsset(media,category,label,topicId)
    assert.equal(resolved.key,topicId+':'+label)
    assert.match(resolved.asset.src,source)
    assert.notEqual(resolveStarterAsset(media,category,label,otherId)?.asset?.src,resolved.asset.src)
    assert.notEqual(resolveStarterAsset(media,category,label)?.asset?.src,resolved.asset.src)
  }
  check('전자기기','가격','RW260','RW257',/rw-key-check-price/)
  check('전자기기','휴대성','RW260','RW257',/rw-key-check-travel/)
  check('식품·간식','녹차','RW241','RW237',/[.]webp$/)
  check('애니메이션','던전밥','RW133','RW202',/rw-v2-mitsuda-2019/)
  check('게임','Frostpunk','RW120','RW115',/rw-city-120-frostpunk/)
  check('게임','모여봐요 동물의 숲','RW115','RW120',/rw-life-115-island/)
  const fantasy=resolveStarterAsset(media,'애니메이션','마법사의 신부','RW133')
  assert.equal(fantasy.asset.illustration,true)
  assert.match(fantasy.asset.caption,/실제|아님/)
  const shared=resolveStarterAsset(media,'식품·간식','순중량','RW229')
  assert.deepEqual(resolveStarterAsset(media,'식품·간식','순중량','RW231'),shared)
})

test('photo and illustration registry shards merge without allowing duplicate keys',()=>{
  const diagram={src:'/v2-content/original.svg',illustration:true}
  const base={categories:{},items:{'RW101:항목':example},context:{}}
  const merged=combineStarterMedia(base,{'RW102:항목':diagram})
  assert.equal(resolveStarterAsset(merged,'게임','항목','RW101')?.asset,example)
  assert.equal(resolveStarterAsset(merged,'게임','항목','RW102')?.asset,diagram)
  assert.throws(()=>combineStarterMedia(base,{'RW101:항목':diagram}),/duplicate starter media key/)
})

test('outbound official work references target exact catalog entities and safe hosts',()=>{
  const folder='../../src/app/v2/[[...screen]]/';
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'));
  const exact=new Set(load('starter-content').flatMap(entry=>entry.items.map(i=>entry.category+':'+i.label)));
  const official=new Set(['www.koreafilm.or.kr','www.koreanfilm.or.kr','www.youtube.com','www.paramount.com','www.criterion.com','sitgesfilmfestival.com','tvn.cjenm.com','www.netflix.com','webtoon.kakao.com','comic.naver.com','tetris.com','store.steampowered.com','hempuli.itch.io','thebookerprizes.com','www.20thcenturystudios.com','family.20thcenturystudios.com','www.workingtitlefilms.com','www.focusfeatures.com','www.sonypictures.com','movies.disney.com','www.oscars.org','www.legendary.com','www.aardman.com','www.laikahiddenworlds.com','www.searchlightpictures.com','www.agathachristie.com','pushkinpress.com','us.pushkinpress.com','us.macmillan.com','www.pixar.com','www.loc.gov','programs.sbs.co.kr','program.imbc.com','tv.jtbc.co.kr','world.kbs.co.kr','gamechoiceawards.com','undertale.com','www.rockstargames.com','persona.atlus.com','blog.playstation.com','www.dq11.jp','subsetgames.com','newsroom.2k.com','gdcvault.com','www.ea.com','music.apple.com','www.tving.com','www.ghibli.jp','gkids.com','haikyu.jp','www.toei-animation.com','www.yurionice.com','tmsanime.com','www.ntv.co.jp','ihq.co.kr','www.doc.govt.nz','www.enghunan.gov.cn','www.starwars.com','www.bones.co.jp','kimetsu.com','mobpsycho100.com','heroaca.com','www.pokemon.com','dora-world.com','www.startrek.com','catalog.afi.com','www.paramountpictures.com','www.stardewvalley.net','eu.finalfantasyxiv.com','blog.chaos.com','www.mediaoffice.abudhabi','www.gov-online.go.jp','bocchi.rocks','nerimakanko.jp','www.keihan.co.jp','www.sonymusic.co.jp','program.kbs.co.kr','www.nintendo.com','animalcrossing.nintendo.com','m.comic.naver.com','www.paldofood.co.kr','www.dongwonfnb.com','www.converse.com','www.goobne.co.kr','nenechicken.com','www.pelicana.co.kr','osu.ppy.sh','colorfulstage.com','www.bandainamcoent.com','www.ubisoft.com','www.penguinrandomhouse.com','www.lem.pl','www.penguin.co.uk','gongu.copyright.or.kr','library.ltikorea.or.kr','demonslayer-anime.com','en.gundam.info','frieren-anime.jp','ichigoproduction.com','kodansha.us','miabyss.com','neverland-animeusa.com','one-piece.com','patlabor.tokyo','steinsgate.jp','tezukaosamu.net','www.city.bungotakada.oita.jp','www.gamf.jp','www.hidatakayama.or.jp','www.sunrise-inc.co.jp','www.viz.com','en.dragon-ball-official.com','lineup.toei-anim.co.jp','shingeki.tv','www.kingrecords.co.jp','www.kodansha.co.jp','www.magi-usa.com','www.nact.jp','www.shogakukan.co.jp','www.crunchyroll.com','delicious-in-dungeon.com','shiningrocksoftware.com','rawfury.com','www.xseedgames.com','marvelous-usa.com','portia.pathea.net','www.team17.com','shin-ei-animation.jp','isekai-shokudo.com','www.maff.go.jp','ndlsearch.ndl.go.jp','gimmyoung.com','sevenseasentertainment.com','www.natsume-anime.jp','www.fairytail-tv.com','music.bugs.co.kr','programs.sbs.co.kr','www.melon.com','www.mafra.go.kr','www.wowtv.co.kr']);
  for (const [key,value] of Object.entries(load('starter-work-references'))) {
    assert.ok(exact.has(key),key)
    const u=new URL(value.url)
    assert.ok(value.publisher&&u.protocol==='https:'&&official.has(u.hostname)&&!u.username&&!u.password,key)
  }
})

for (const [kind,ids,total] of [
  ['planet',['RW493','RW494','RW496','RW497','RW502','RW503','RW504','RW508'],60],
  ['Great Lakes',['RW515','RW516','RW520','RW521'],20],
  ['U.S. coin',['RW462','RW463','RW467'],17],
]) test('objective '+kind+' comparisons give shared subjects criterion-specific context',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const map=new Map()
  const articles=load('starter-content')
  const details=load('starter-article-details')
  for(const id of ids){
    const article=articles.find(x=>x.id===id)
    assert.equal(article?.type,'객관')
    assert.deepEqual(Object.keys(details[id]).sort(),article.items.map(x=>x.label).sort())
    for(const item of article.items){
      const row=details[id][item.label]
      assert.ok(row.meta?.some(x=>x.trim())&&row.description?.trim(),id+':'+item.label)
      const seen=map.get(item.label)??new Set()
      assert.ok(!seen.has(row.description),id+' repeats a different comparison for '+item.label)
      seen.add(row.description)
      map.set(item.label,seen)
    }
  }
  assert.equal([...map.values()].reduce((n,x)=>n+x.size,0),total)
})

test('Nintendo release chronology and dated global hardware snapshot are distinct',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content')
  const details=load('starter-article-details')
  const release=entries.find(x=>x.id==='RW104')
  const sales=entries.find(x=>x.id==='RW110')
  assert.match(release.criteria,/최초 발매 연도/)
  assert.match(sales.criteria,/2026년 9월 30일/)
  assert.deepEqual(release.items.map(x=>x.note),['1983년','1990년','1996년','2001년','2006년','2012년','2017년','2025년'])
  assert.deepEqual(sales.items.map(x=>x.note),['157.20백만 대','101.63백만 대','61.91백만 대','49.10백만 대','32.93백만 대','26.35백만 대','21.74백만 대'])
  for(const entry of [release,sales]){
    assert.deepEqual(Object.keys(details[entry.id]),entry.items.map(x=>x.label))
    assert.equal(new Set(Object.values(details[entry.id]).map(x=>x.description)).size,entry.items.length)
  }
  assert.notEqual(details.RW104.Wii.description,details.RW110.Wii.description)
})

test('cookware picks show six credited examples and reuse the matching storage photo',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const media=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  const entry=load('starter-content').find(x=>x.id==='RW326')
  const photos=entry.items.map(i=>resolveStarterAsset(media,entry.category,i.label,entry.id)?.asset)
  assert.equal(new Set(photos.map(x=>x.src)).size,6)
  assert.ok(photos.every(x=>x.source.startsWith('https://commons.wikimedia.org/wiki/File:')&&x.artist&&x.licenseUrl&&!x.illustration&&!x.previewOnly&&x.caption))
  const same=resolveStarterAsset(media,entry.category,'밀폐 플라스틱 용기','RW329')?.asset
  assert.deepEqual(same,photos[5])
  assert.equal(resolveStarterAsset(media,entry.category,'밀폐용기','RW325')?.asset?.src,same.src)
  assert.notEqual(resolveStarterAsset(media,entry.category,'밀폐용기','RW332')?.asset?.src,same.src)
})

test('time travel film picks distinguish a film location or event from a film frame',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const media=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  const original=load('starter-details')['영화']
  const specific=load('starter-article-details').RW018
  const row=load('starter-content').find(x=>x.id==='RW018')
  for(const entry of row.items){
    const label=entry.label, found=resolveStarterAsset(media,row.category,label,row.id)
    assert.deepEqual(specific[label].meta.slice(0,3),original[label].meta)
    if(label==='프라이머'){assert.equal(found.asset.illustration,true);continue}
    assert.equal(found.key,'RW018:'+label)
    assert.ok(!found.asset.illustration&&found.asset.artist&&found.asset.license&&found.asset.licenseUrl)
    assert.match(found.asset.caption,/영화 장면 아님|촬영지 사진/)
  }
})

test('citizen ranking descriptions are specific without changing editorial counterparts',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content')
  const shared=load('starter-details')
  const details=load('starter-article-details')
  for(const [citizen,editor] of [['RW004','RW001'],['RW108','RW103']]){
    const c=entries.find(e=>e.id===citizen),e=entries.find(e=>e.id===editor)
    assert.equal(c.type,'참여')
    assert.equal(e.type,'편집')
    if(editor==='RW001')assert.equal(details[editor],undefined)
    else if(details[editor]) {
      assert.deepEqual(Object.keys(details[editor]),e.items.map(x=>x.label))
      for(const x of e.items)assert.deepEqual(details[editor][x.label].meta,shared[e.category][x.label].meta)
    }
    assert.deepEqual(Object.keys(details[citizen]),c.items.map(x=>x.label))
    for(const x of c.items){
      const original=shared[c.category][x.label], row=details[citizen][x.label]
      assert.deepEqual(row.meta.slice(0,-1),original.meta)
      assert.notEqual(row.description,original.description)
      assert.equal(x.note,'')
    }
  }
})

test('average and maximum lake depth distinguish metrics and keep the documented order',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content')
  const details=load('starter-article-details')
  for(const [id,expected] of [['RW498',['147 m','86 m','85 m','59 m','19 m']],['RW501',['406 m','282 m','244 m','229 m','64 m']]]){
    const row=rows.find(e=>e.id===id)
    assert.deepEqual(row.items.map(x=>x.note),expected)
    assert.deepEqual(Object.keys(details[id]),row.items.map(x=>x.label))
    for(const x of row.items)assert.notEqual(details.RW498[x.label].description,details.RW501[x.label].description)
  }
})

for(const [a,b,n] of [['RW128','RW130',5],['RW029','RW030',4]])test('same work addresses distinct citizen prompts '+a+'/'+b,()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content')
  const details=load('starter-article-details')
  const shared=load('starter-details')
  for(const id of [a,b]){
    const e=entries.find(x=>x.id===id)
    assert.equal(e.type,'참여')
    assert.deepEqual(Object.keys(details[id]),e.items.map(i=>i.label))
    for(const i of e.items){
      assert.equal(i.note,'')
      assert.deepEqual(details[id][i.label].meta.slice(0,-1),shared[e.category][i.label].meta)
    }
  }
  const overlap=Object.keys(details[a]).filter(label=>details[b][label])
  assert.equal(overlap.length,n)
  for(const label of overlap)assert.notEqual(details[a][label].description,details[b][label].description)
})

test('sport viewing suggestions distinguish stadium preference and editorial rules guide',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const articles=load('starter-content'), details=load('starter-article-details')
  const a=articles.find(x=>x.id==='RW087'),b=articles.find(x=>x.id==='RW095')
  assert.equal(a.type,'참여')
  assert.equal(b.type,'편집')
  for(const e of [a,b])assert.deepEqual(Object.keys(details[e.id]),e.items.map(i=>i.label))
  for(const i of b.items.filter(x=>details.RW087[x.label]))assert.notEqual(details.RW087[i.label].description,details.RW095[i.label].description)
})

test('meal pace and restaurant or cafe seating descriptions follow the exact prompt',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content'),details=load('starter-article-details')
  for(const id of ['RW207','RW217','RW218','RW224']){
    const row=entries.find(x=>x.id===id)
    assert.deepEqual(Object.keys(details[id]),row.items.map(i=>i.label))
    assert.equal(row.type,id==='RW218'?'편집':'참여')
    assert.equal(new Set(Object.values(details[id]).map(x=>x.description)).size,row.items.length)
  }
  for(const [a,b,same] of [['RW207','RW218',['김밥','햄버거','덮밥']],['RW217','RW224',['창가','바 좌석','소파']]])
    for(const label of same)assert.notEqual(details[a][label].description,details[b][label].description)
})

test('exterior paint references are eight credited car photos, not interior swatches',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content'),details=load('starter-article-details'),assets=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  const exterior=entries.find(e=>e.id==='RW302'), interior=entries.find(e=>e.id==='RW306')
  assert.equal(exterior.type,'참여')
  assert.equal(interior.type,'참여')
  assert.equal(exterior.items.length,8)
  for(const e of [exterior,interior])assert.deepEqual(Object.keys(details[e.id]),e.items.map(i=>i.label))
  for(const i of exterior.items){
    const photo=resolveStarterAsset(assets,exterior.category,i.label,exterior.id)
    assert.equal(photo.key,'RW302:'+i.label)
    assert.ok(photo.asset.source&&photo.asset.artist&&photo.asset.licenseUrl&&!photo.asset.illustration)
    if(details.RW306[i.label])assert.notEqual(details.RW302[i.label].description,details.RW306[i.label].description)
  }
})

test('cabin paint shows the exact qualified example or retains an honest illustration',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content'), assets=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  const topic=entries.find(x=>x.id==='RW306')
  assert.equal(topic.type,'참여')
  assert.equal(topic.items.length,7)
  for(const i of topic.items){
    const hit=resolveStarterAsset(assets,topic.category,i.label,topic.id)
    assert.equal(hit.key,'RW306:'+i.label)
    assert.ok(hit.asset.caption)
    if(hit.asset.illustration)assert.ok(!hit.asset.source&&!hit.asset.license)
    else assert.ok(hit.asset.source&&hit.asset.artist&&hit.asset.licenseUrl&&!hit.asset.previewOnly)
  }
  const photos=topic.items.map(i=>resolveStarterAsset(assets,topic.category,i.label,topic.id).asset).filter(x=>!x.illustration)
  assert.ok(photos.length>=5&&photos.length<=7)
})

test('webtoon re-reading, endings and growth pitches differ for the same works',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content'), details=load('starter-article-details'), shared=load('starter-details')['웹툰·만화']
  for(const [id,type] of [['RW147','참여'],['RW149','참여'],['RW156','편집']]){
    const row=entries.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(details[id]),row.items.map(x=>x.label))
    for(const x of row.items){
      const local=details[id][x.label]
      assert.notEqual(local.description,shared[x.label].description)
      assert.deepEqual(local.meta.slice(0,-1),shared[x.label].meta)
      if(type==='참여')assert.equal(x.note,'')
    }
  }
  assert.equal(new Set(['RW147','RW149','RW156'].map(id=>details[id]['유미의 세포들'].description)).size,3)
})

test('laundry photos cover exact objects and keep unattributed mesh bag illustrations',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const entries=load('starter-content'), details=load('starter-article-details'), assets=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  for(const id of ['RW325','RW333']){
    const row=entries.find(e=>e.id===id)
    assert.equal(row.type,id==='RW325'?'참여':'편집')
    assert.deepEqual(Object.keys(details[id]),row.items.map(i=>i.label))
    for(const i of row.items){
      const photo=resolveStarterAsset(assets,row.category,i.label,id)
      assert.equal(photo.key,id+':'+i.label)
      if(i.label==='세탁망')assert.equal(photo.asset.illustration,true)
      else assert.ok(photo.asset.source&&photo.asset.licenseUrl&&!photo.asset.illustration)
    }
  }
  for(const label of ['건조대','빨래바구니']){
    assert.equal(assets.items['RW325:'+label].src,assets.items['RW333:'+label].src)
    assert.notEqual(details.RW325[label].description,details.RW333[label].description)
  }
})

test('historical examples answer the walk, architecture and source reading questions separately',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const articles=load('starter-content'), details=load('starter-article-details')
  for(const [id,type] of [['RW477','참여'],['RW485','편집'],['RW487','편집'],['RW491','참여']]){
    const actual=articles.find(x=>x.id===id)
    assert.equal(actual.type,type)
    assert.deepEqual(Object.keys(details[id]),actual.items.map(i=>i.label))
    assert.ok(actual.sources.length>=4&&actual.sources.every(s=>new URL(s).protocol==='https:'))
  }
  for(const label of ['궁궐','사찰','성곽'])assert.notEqual(details.RW477[label].description,details.RW485[label].description)
  for(const label of ['일기','편지','지도'])assert.notEqual(details.RW487[label].description,details.RW491[label].description)
})

test('cosmetic package reading and repurchase choices use different prompts',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'), detail=load('starter-article-details')
  for(const [id,type] of [['RW367','편집'],['RW377','참여'],['RW531','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    if(id!=='RW531')assert.ok(row.sources.some(v=>new URL(v).hostname==='www.mfds.go.kr'))
  }
  assert.equal(new Set(['RW367','RW377','RW531'].map(id=>detail[id].가격.description)).size,3)
  for(const label of ['가격','전성분','사용 방법','사용기한'])assert.notEqual(detail.RW367[label].description,detail.RW377[label].description)
})

test('home and hobby citizen prompts keep topic-specific context without rank numbers',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'), detail=load('starter-article-details')
  for(const id of ['RW388','RW401','RW577','RW584']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.ok(row.items.every(x=>!x.note))
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const [a,b] of [['RW388','RW401'],['RW577','RW584']])for(const label of Object.keys(detail[a]).filter(k=>detail[b][k]))assert.notEqual(detail[a][label].description,detail[b][label].description)
})

test('mystery films use different angles for personal recommendation and clue reading',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'), detail=load('starter-article-details')
  for(const [id,type] of [['RW002','참여'],['RW003','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.equal(row.sources.length,3)
  }
  for(const label of ['메멘토','프레스티지']){
    assert.notEqual(detail.RW002[label].description,detail.RW003[label].description)
    assert.deepEqual(detail.RW002[label].meta,detail.RW003[label].meta)
  }
})

test('cosmetics display real labels without treating one package as a universal rule',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const assets=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  for(const [a,b,label] of [['RW367','RW377','전성분'],['RW367','RW377','사용기한'],['RW370','RW377','용기']]){
    const aLabel=label==='용기'?'펌프':label
    const x=assets.items[a+':'+aLabel],y=assets.items[b+':'+label]
    assert.equal(x.src,y.src)
    assert.ok(x.source&&x.artist&&x.licenseUrl)
    if(label==='사용기한')assert.match(x.caption,/공통으로 적용되지 않음/)
  }
  assert.ok(assets.items['RW370:단지형'].caption.includes('제품 성능의 예시는 아님'))
})

test('device fit remains an editorial guide and two component photos are scoped to it',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const media=combineStarterMedia(load('starter-media'),load('starter-illustrations'))
  for(const [id,type] of [['RW249','편집'],['RW250','편집'],['RW266','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const label of ['메모리','무게 및 배터리']){
    const pet=resolveStarterAsset(media,'전자기기',label,'RW250')
    assert.equal(pet.key,'RW250:'+label)
    assert.ok(pet.asset.artist&&pet.asset.licenseUrl)
    assert.notEqual(resolveStarterAsset(media,'전자기기',label,'RW266')?.asset?.src,pet.asset.src)
  }
  assert.match(media.items['RW250:무게 및 배터리'].caption,/사용 시간이나 기기 무게를 뜻하지 않음/)
})
test('drama openings, investigation and legal story recommendations deliberately differ',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW025','참여'],['RW027','편집'],['RW034','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.ok(row.sources.length>=5)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const label of ['비밀의 숲','시그널'])assert.equal(new Set(['RW025','RW027','RW034'].map(id=>detail[id][label].description)).size,3)
})

test('four distinct citizen questions and the drama guides preserve the intended types',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW026','편집'],['RW028','참여'],['RW031','편집'],['RW439','참여'],['RW454','참여'],['RW560','참여'],['RW570','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const [a,b] of [['RW026','RW028'],['RW028','RW031'],['RW439','RW454'],['RW560','RW570']])
    for(const label of Object.keys(detail[a]).filter(k=>detail[b][k]))assert.notEqual(detail[a][label].description,detail[b][label].description)
})

test('desk lighting and workspace preserve the editorial order and scoped photograph',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const id of ['RW331','RW392']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.some(url=>url.startsWith('https://www.osha.gov/')))
  }
  for(const field of ['src','source','license','licenseUrl','artist'])assert.equal(media['RW331:스탠드'][field],media['RW325:스탠드 조명'][field])
  assert.equal(load('starter-illustrations')['RW331:스탠드'],undefined)
})

test('variety notes distinguish revisiting, eating, and observing without changing the article types',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW043','참여'],['RW045','편집'],['RW082','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=4)
  }
  for(const [a,b] of [['RW043','RW045'],['RW045','RW082']])
    for(const label of Object.keys(detail[a]).filter(k=>detail[b][k]))assert.notEqual(detail[a][label].description,detail[b][label].description)
})

test('anime worlds and first watches use distinct rationales and ranking modes',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW127','참여'],['RW133','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=row.items.length)
  }
  for(const label of ['장송의 프리렌','강철의 연금술사 BROTHERHOOD'])assert.notEqual(detail.RW127[label].description,detail.RW133[label].description)
})

test('commute listening and crowd singing are distinct, unranked music discussions',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW062','RW069']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=row.items.length)
  }
  for(const label of ['윤하 - 사건의 지평선','DAY6 - 한 페이지가 될 수 있게'])assert.notEqual(detail.RW062[label].description,detail.RW069[label].description)
})

test('classics use a different close reading for each editorial question',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW164','RW165','RW172','RW176','RW178']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=4)
  }
  for(const [label,ids] of [['어린 왕자',['RW165','RW172','RW176','RW178']],['동물농장',['RW164','RW165','RW176']]])
    assert.equal(new Set(ids.map(id=>detail[id][label].description)).size,ids.length)
})

test('fabric care and denim fit preserve article types and photo scope',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'), media=load('starter-media').items
  for(const [id,type] of [['RW349','참여'],['RW354','편집'],['RW360','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length)
  }
  for(const [key,artist] of [['RW354:울','Elkagye'],['RW349:세탁 편의','Mk2010']]){
    assert.equal(media[key].artist,artist)
    assert.ok(media[key].caption.includes('한 벌'))
    assert.equal(load('starter-illustrations')[key],undefined)
  }
})

test('official swimming, sprint and triathlon contexts retain baseline distances and rounding',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const get=id=>rows.find(x=>x.id===id)
  for(const id of ['RW091','RW092','RW097','RW101']){
    const row=get(id)
    assert.equal(row.type,'객관')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=2)
  }
  const seconds=[9.58,19.19,43.03]
  assert.deepEqual(get('RW091').items.map(i=>i.note),[100,200,400].map((m,i)=>(m*3.6/seconds[i]).toFixed(2)+' km/h'))
  assert.deepEqual(get('RW092').items.map(i=>i.note),['2009년','2009년','2016년'])
  assert.deepEqual(get('RW097').items.map(i=>i.note),[1500,800,400,200,100,50].map(m=>m+' m'))
  assert.deepEqual(get('RW101').items.map(i=>i.note),[(1.5+40+10)+' km',(.75+20+5)+' km'])
})

test('packaging articles compare consistent units and keep example photo credits tied to the drink containers',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'), media=load('starter-media').items
  for(const id of ['RW229','RW231','RW267']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length)
  }
  assert.notEqual(detail.RW229['순중량'].description,detail.RW231['순중량'].description)
  for(const label of Object.keys(detail.RW267)){
    const key='RW267:'+label
    assert.ok(media[key].src.startsWith('/v2-content/rw-beverage-'))
    assert.ok(media[key].artist&&media[key].source&&media[key].licenseUrl)
    assert.equal(load('starter-illustrations')[key],undefined)
  }
})

test('room layout and bedside light use distinct explained photo angles without changing editorial order',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const id of ['RW389','RW394']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  const ks=['RW389:침대 위치','RW394:침대 옆 조명','RW394:독서등']
  assert.equal(new Set(ks.map(k=>media[k].src)).size,3)
  assert.equal(media[ks[0]].source,media[ks[1]].source)
  assert.notEqual(media[ks[1]].source,media[ks[2]].source)
  for(const k of ks)assert.equal(load('starter-illustrations')[k],undefined)
})

test('cabin design and storage photos distinguish seating, controls and real compartments',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const [id,type] of [['RW294','참여'],['RW303','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW294['센터 콘솔'].description,detail.RW303['센터 콘솔'].description)
  for(const label of ['컵홀더','트렁크','글러브박스']){
    const key='RW303:'+label
    assert.ok(media[key].src.startsWith('/v2-content/rw-car-storage-')&&media[key].artist&&media[key].licenseUrl)
    assert.equal(load('starter-illustrations')[key],undefined)
  }
})

test('self-study, class activities and explanations retain three distinct citizen discussion intents',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW446','RW450','RW456']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.equal(new Set(['RW446','RW450','RW456'].map(id=>detail[id]['퀴즈'].description)).size,3)
  assert.match(rows.find(x=>x.id==='RW450').title,/수업 시간이 가장 빨리/)
})

test('food selection and final delivery cost avoid creating any ranking of listings or prices',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW205','참여'],['RW209','편집'],['RW211','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW205['가격'].description,detail.RW209['최종 결제액'].description)
})

test('reader, camera and display guides compare different uses of the same mobile hardware',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW255','RW263','RW265']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=2)
  }
  assert.equal(new Set(['RW255','RW263','RW265'].map(id=>detail[id]['스마트폰'].description)).size,3)
})

test('noodles, pizza sides and buffets explain different reasons to choose the same dish',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW215','편집'],['RW219','참여'],['RW222','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.equal(new Set(['RW215','RW219','RW222'].map(id=>detail[id]['파스타'].description)).size,3)
})

test('travel packing and lip finishes describe distinct uses without implying product efficacy',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const [id,type] of [['RW368','편집'],['RW369','참여'],['RW378','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  const ks=['RW368:립밤','RW369:립밤','RW378:립밤']
  assert.equal(new Set(ks.map(k=>media[k].src)).size,1)
  assert.equal(new Set(ks.map(k=>media[k].caption)).size,3)
  for(const k of [...ks,'RW378:립스틱','RW378:립글로스'])assert.ok(media[k].artist&&media[k].licenseUrl)
})

test('game stories, replay memories, co-op and farm life keep distinct editorial intent',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW103','편집'],['RW105','참여'],['RW106','편집'],['RW115','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=row.items.length)
  }
  for(const [a,b,k] of [['RW103','RW105','위쳐 3: 와일드 헌트'],['RW105','RW106','포탈 2'],['RW106','RW115','스타듀 밸리']])assert.notEqual(detail[a][k].description,detail[b][k].description)
})

test('an article-specific description retains default editorial metadata when it exists',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),details=load('starter-article-details'),shared=load('starter-details')
  for(const row of rows) for(const [label,detail] of Object.entries(details[row.id]??{})){
    const baseline=shared[row.category]?.[label]?.meta??[]
    if(baseline.length)assert.ok(detail.meta.length,row.id+':'+label+' drops the common metadata')
  }
})

test('comics discuss reading on, revisiting a webtoon, and collecting books as separate questions',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW148','RW150','RW154']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const [a,b,k] of [['RW148','RW154','개그'],['RW150','RW154','스포츠'],['RW150','RW154','SF']])assert.notEqual(detail[a][k].description,detail[b][k].description)
})

test('monthly expense tracking, discretionary regret and fixed constraints do not share the same question',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW457','편집'],['RW461','참여'],['RW471','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.equal(new Set(['RW457','RW461','RW471'].map(id=>detail[id]['통신비'].description)).size,3)
})

test('home essentials and meals reuse correctly labelled photographs without affecting rain suggestions',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const id of ['RW328','RW330','RW338']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW328['전자레인지'].description,detail.RW330['전자레인지'].description)
  assert.equal(media['RW328:전자레인지'].src,media['RW330:전자레인지'].src)
  for(const k of ['RW330:전기밥솥','RW338:우산','RW338:건조대'])assert.ok(media[k].artist&&media[k].licenseUrl)
})

test('travel contrasts baggage cost and check-in logistics without claiming a universal allowance',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW309','편집'],['RW310','참여'],['RW318','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW309['수하물 규정'].description,detail.RW318['수하물 규정'].description)
  assert.match(detail.RW318['탑승 수속 시간'].description,/해당 항공편/)
})

test('a solo afternoon, a travel photo, and a local day stay separate citizen travel questions',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW518','RW523','RW527']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW518['동네 산책'].description,detail.RW527['동네 산책'].description)
  assert.notEqual(detail.RW518['지역 음식'].description,detail.RW523['지역 음식'].description)
})

test('rainy meal, dip and one-item snack choices keep their different taste criteria',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW182','RW184','RW197']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const [a,b,k] of [['RW182','RW197','떡볶이'],['RW184','RW197','순대'],['RW184','RW197','어묵']])assert.notEqual(detail[a][k].description,detail[b][k].description)
})

test('distinct rice and noodle guides retain editorial and citizen choices',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW183','편집'],['RW186','편집'],['RW187','참여'],['RW191','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length)
  }
  assert.notEqual(detail.RW183['비빔밥'].description,detail.RW191['비빔밥'].description)
  assert.notEqual(detail.RW186['물냉면'].description,detail.RW187['물냉면'].description)
})

test('room decor and seasonal bedding are distinct, and bed setup illustration makes no size claim',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details'),media=load('starter-media').items
  for(const [id,type] of [['RW390','참여'],['RW396','편집'],['RW402','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW390['침구'].description,detail.RW396['침구'].description)
  assert.match(media['RW402:침대 크기'].caption,/실제 규격을 보여주는 사진은 아님/)
  for(const k of ['RW390:커튼','RW390:쿠션','RW396:창문 주변','RW402:침대 크기'])assert.ok(media[k].artist&&media[k].licenseUrl)
})

test('phone, earbud and keyboard choices stay unranked and reflect different settings',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW252','RW257','RW260']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW252['통화 품질'].description,detail.RW257['통화 품질'].description)
  assert.notEqual(detail.RW257['휴대성'].description,detail.RW260['휴대성'].description)
})

test('film guides keep Academy ceremony years separate from editorial film recommendations',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW007','객관'],['RW008','편집'],['RW015','편집'],['RW021','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=row.items.length)
  }
  assert.equal(detail.RW001,undefined)
  const row=rows.find(x=>x.id==='RW007')
  assert.deepEqual(row.items.map(x=>x.note.match(/20\d{2}/)?.[0]),['2020','2021','2022','2023','2024','2025'])
  assert.match(detail.RW007['기생충'].description,/시상식/)
})

test('stew, tofu cooking, and habitual side dishes have distinct choices and keep source metadata',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW185','참여'],['RW193','편집'],['RW201','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length)
  }
  assert.notEqual(detail.RW185['순두부찌개'].description,detail.RW193['순두부찌개'].description)
  assert.notEqual(detail.RW193['두부조림'].description,detail.RW201['두부조림'].description)
})

test('variety distinguishes remaking a special, watching with friends and participating for a month',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const id of ['RW049','RW057','RW083']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.notEqual(detail.RW049['직업 체험'].description,detail.RW083['직업 체험'].description)
  assert.notEqual(detail.RW057['추리'].description,detail.RW083['추리'].description)
})

test('sports, childhood rereads and adventure entry points stay distinct',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW155','편집'],['RW160','참여'],['RW225','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    assert.ok(row.sources.length>=row.items.length)
  }
  assert.notEqual(detail.RW155['슬램덩크'].description,detail.RW160['슬램덩크'].description)
  for(const k of ['드래곤볼','원피스'])assert.notEqual(detail.RW160[k].description,detail.RW225[k].description)
})

test('portable, gift and movie snack notes use the intended situations',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW236','편집'],['RW239','편집'],['RW243','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.match(detail.RW236['크래커'].description,/가볍고.*부스러기/)
  assert.match(detail.RW239['양갱 세트'].description,/포장/)
  assert.match(detail.RW243['팝콘'].description,/어두운 화면/)
})

test('egg, breakfast and potato notes use the intended situations',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW189','편집'],['RW192','참여'],['RW200','편집']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.match(detail.RW189['계란찜'].description,/육수/)
  assert.match(detail.RW192['국밥'].description,/국물/)
  assert.match(detail.RW200['감자전'].description,/쫀득한.*바삭한/)
})

test('only relevant takeout and burger photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW205','RW206','RW211']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW205:맛','RW205:포장 상태','RW206:번','RW206:치즈']){
    assert.match(items[k].src,/^\/v2-content\/rw-takeout-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW205:가격','RW206:식감','RW211:직원 추천 메뉴'])assert.ok(illus[k]?.illustration,k)
})

test('cafe desserts, functional bread picks, and nostalgic breads stay distinct',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details')
  for(const [id,type] of [['RW216','참여'],['RW220','편집'],['RW268','참여']]){
    const r=rows.find(x=>x.id===id)
    assert.equal(r.type,type)
    assert.deepEqual(Object.keys(d[id]),r.items.map(i=>i.label))
    assert.ok(r.sources.length>=3)
  }
  assert.notEqual(d.RW216['크루아상'].description,d.RW220['크루아상'].description)
  assert.notEqual(d.RW220['단팥빵'].description,d.RW268['단팥빵'].description)
})

test('only relevant train and transfer photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW312','RW320','RW323']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW312:창가','RW320:승강장 도착','RW320:창밖 풍경','RW323:명확한 안내','RW323:에스컬레이터']){
    assert.match(items[k].src,/^\/v2-content\/rw-train-day-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW312:역방향 좌석','RW320:목적지 도착','RW323:엘리베이터'])assert.ok(illus[k]?.illustration,k)
})

test('first car, automotive styling, and comfort notes use the intended situations',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  for(const [id,type] of [['RW289','참여'],['RW290','참여'],['RW297','참여']]){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,type)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  assert.match(detail.RW289['주차 편의성'].description,/문을 열고/)
  assert.match(detail.RW290['헤드램프'].description,/켜지는 빛/)
  assert.match(detail.RW297['후방 카메라'].description,/화면만 보고/)
})

test('only relevant commute and public transit photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW308','RW315','RW324']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,id==='RW324'?'편집':'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW308:악천후','RW315:실시간 도착 정보','RW315:접근성']){
    assert.match(items[k].src,/^\/v2-content\/rw-commute-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW308:예상 못한 지연','RW315:안내 방송','RW324:오프라인 자료'])assert.ok(illus[k]?.illustration,k)
})

test('only relevant botanical observations and repeat photography photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW529','RW538','RW547']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW538:꽃·열매 여부','RW547:관찰 시점','RW547:식생 변화']){
    assert.match(items[k].src,/^\/v2-content\/rw-observe-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['여행·지리:느낀 점','동물·자연:식물 이름','동물·자연:동일 구도'])assert.ok(illus[k]?.illustration,k)
})

test('Korea rail, Jeju scenery, and Busan local notes keep verified travel distinctions',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details')
  for(const [id,type] of [['RW513','참여'],['RW517','편집'],['RW525','편집']]){
    const r=rows.find(x=>x.id===id)
    assert.equal(r.type,type)
    assert.deepEqual(Object.keys(d[id]),r.items.map(i=>i.label))
    assert.ok(r.sources.length>=1)
  }
  assert.match(d.RW513['경주'].description,/경주역.*바로 옆이 아닙니다/)
  assert.match(d.RW517['한라산'].description,/통제·예약 안내/)
  assert.match(d.RW525['감천문화마을'].description,/실제 주거지/)
})

test('only relevant household cleaning and storage photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW332','RW337','RW342']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,id==='RW332'?'참여':'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW332:빗자루','RW337:펜꽂이','RW342:비누받침']){
    assert.match(items[k].src,/^\/v2-content\/rw-house-tools-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW332:스퀴지','RW337:파일 박스','RW342:수납 바구니'])assert.ok(illus[k]?.illustration,k)
})

test('only relevant small space storage and hydration photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW327','RW334','RW340']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,id==='RW334'?'참여':'편집')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW327:재질','RW334:접이식 테이블','RW334:쌓는 수납함','RW340:빨대형 병']){
    assert.match(items[k].src,/^\/v2-content\/rw-store-bottle-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW327:가격','RW334:압축팩','RW340:대용량 물병'])assert.ok(illus[k]?.illustration,k)
})

test('effective item descriptions are distinct across published starter article contexts',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const read=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=read('starter-content'),d=read('starter-article-details'),shared=read('starter-details');
  const added=new Map();
  for(const {id,category,items} of rows)for(const {label} of items){
    const desc=(d[id]?.[label]??shared[category]?.[label])?.description?.trim();
    assert.ok(desc,id+':'+label);
    assert.ok(!added.has(desc),id+':'+label+' reused '+added.get(desc));
    added.set(desc,id+':'+label);
  }
  assert.equal(added.size,3704);
  assert.match(d.RW241['녹차'].description,/우린 녹차/);
  assert.match(d.RW175['기차'].description,/같은 칸.*다음 역/);
  assert.match(d.RW532['나무'].description,/나무 가구에서 나는 은은한 향/);
})

test('only relevant outerwear and winter hat photos override illustrations and include usable credits',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),detail=load('starter-article-details')
  const items=load('starter-media').items,illus=load('starter-illustrations');
  for(const id of ['RW355','RW359','RW366']){
    const row=rows.find(x=>x.id===id)
    assert.equal(row.type,id==='RW359'?'편집':'참여')
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
  }
  for(const k of ['RW355:데님 재킷','RW359:울 코트','RW366:비니']){
    assert.match(items[k].src,/^\/v2-content\/rw-layered-/);
    assert.match(items[k].source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(items[k].licenseUrl,/creativecommons\.org/);
    assert.ok(items[k].artist);
    assert.equal(illus[k],undefined);
  }
  for(const k of ['RW355:후드 집업','RW359:플리스','RW366:귀마개'])assert.ok(illus[k]?.illustration,k)
})

test('horror, mystery and food manga notes distinguish each reading intent and link to original works',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details')
  for(const id of ['RW152','RW159','RW161']){
    const r=rows.find(x=>x.id===id)
    assert.equal(r.type,'편집')
    assert.deepEqual(Object.keys(d[id]),r.items.map(i=>i.label))
    assert.ok(r.sources.length>=5)
  }
  assert.match(d.RW152['타인은 지옥이다'].description,/고시원/)
  assert.match(d.RW159['몬스터'].description,/텐마/)
  assert.match(d.RW161['심야식당'].description,/손님이 부탁한 음식/)
})

test('Booker awards preserve exact years and the 2019 tie, separate from editorial story picks',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details')
  for(const [id,type] of [['RW168','객관'],['RW173','객관'],['RW174','편집']]){
    const r=rows.find(x=>x.id===id)
    assert.equal(r.type,type)
    assert.deepEqual(Object.keys(d[id]),r.items.map(i=>i.label))
    assert.ok(r.sources.length>=5)
  }
  assert.deepEqual(rows.find(x=>x.id==='RW168').items.map(i=>i.note),['2020년','2021년','2022년','2023년','2024년'])
  assert.deepEqual(rows.find(x=>x.id==='RW173').items.map(i=>i.note),['2015년','2016년','2017년','2018년','2019년','2019년'])
})

test('cafe and toast guides retain exact menu order and credit toast rather than a bagel',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details'),m=load('starter-media')
  for(const id of ['RW212','RW214','RW244']){
    const r=rows.find(x=>x.id===id)
    assert.equal(r.type,'편집')
    assert.deepEqual(Object.keys(d[id]),r.items.map(i=>i.label))
  }
  assert.match(d.RW212['카푸치노'].description,/거품/)
  assert.match(d.RW214['파니니'].description,/눌러/)
  assert.match(d.RW244['버터'].description,/스며/)
  const image=m.items['RW244:크림치즈']
  assert.equal(image.src,'/v2-content/rw-cafe-cream-cheese-toast.webp')
  assert.equal(image.artist,'Zepplin jasian')
  assert.match(image.caption,/블루베리잼/)
  assert.equal(image.licenseUrl,'https://creativecommons.org/publicdomain/zero/1.0/')
})

test('soup and dumpling product notes remain in original order and distinguish tableside cooking',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'),d=load('starter-article-details')
  for(const id of ['RW181','RW195','RW223']){
    const a=rows.find(x=>x.id===id)
    assert.deepEqual(Object.keys(d[id]),a.items.map(x=>x.label))
  }
  assert.match(d.RW181['돼지국밥'].description,/말 수/)
  assert.match(d.RW195['샤오롱바오'].description,/숟가락/)
  assert.match(d.RW223['샤브샤브'].description,/테이블에서 재료를 익혀/)
  assert.ok(rows.find(x=>x.id==='RW195').sources.includes('https://dtf.com/en-us/menu/kurobuta-pork-xiao-long-bao'))
})

test('snack textures use exact examples and uncooked pizza remains scoped to freezer storage',()=>{
  const folder='../../src/app/v2/[[...screen]]/'
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'))
  const rows=load('starter-content'), d=load('starter-article-details'), m=load('starter-media').items
  for(const id of ['RW245','RW246']){
    const a=rows.find(x=>x.id===id)
    assert.equal(a.type,'참여')
    assert.deepEqual(Object.keys(d[id]),a.items.map(i=>i.label))
  }
  const pairs=[['바삭함','RW243:감자칩'],['쫀득함','RW243:젤리'],['부드러움','RW268:카스텔라'],['입에서 녹음','RW235:밀크 초콜릿']]
  for(const [texture,k] of pairs){
    assert.equal(m['RW245:'+texture].source,m[k].source)
    assert.equal(m['RW245:'+texture].artist,m[k].artist)
    assert.equal(m['RW245:'+texture].licenseUrl,m[k].licenseUrl)
  }
  assert.match(d.RW246['피자'].description,/서랍 폭/)
  assert.match(m['RW246:피자'].caption,/가열 전/)
  assert.equal(m['RW246:피자'].artist,'Amin')
  assert.match(m['RW246:피자'].src,/rw-frozen-pizza/)
})

test('holiday, jeon and snack notes retain editorial scope and exact visual distinctions',()=>{
  const load=n=>JSON.parse(readFileSync(new URL('../../src/app/v2/[[...screen]]/'+n+'.json',import.meta.url),'utf8'))
  const content=load('starter-content'), detail=load('starter-article-details')
  for(const id of ['RW190','RW196','RW230','RW232']){
    const row=content.find(r=>r.id===id)
    assert.deepEqual(Object.keys(detail[id]),row.items.map(i=>i.label))
    for(const v of Object.values(detail[id])) assert.ok(v.meta.every(x=>typeof x==='string'))
    assert.ok(row.sources.some(x=>x.startsWith('https://english.visitkorea.or.kr/')),id)
  }
  const illustrations=load('starter-illustrations')
  for(const key of ['RW232:컵떡볶이','RW232:피카츄 돈가스','RW230:컵라면+삼각김밥','RW230:김밥+어묵']) assert.ok(illustrations[key]?.illustration,key)
  assert.match(detail.RW190['송편'].description,/추석/)
  assert.match(detail.RW190['떡국'].description,/설날/)
  assert.match(detail.RW232['컵떡볶이'].description,/작은 컵/)
})

test('grounded texture examples preserve unsourced comparisons and shared diagrams',()=>{
  const load=n=>JSON.parse(readFileSync(new URL('../../src/app/v2/[[...screen]]/'+n+'.json',import.meta.url),'utf8'))
  const photos=load('starter-media').items,drawings=load('starter-illustrations')
  for(const key of ['RW206:패티','RW245:단단함','RW245:겹겹이 부서짐']){
    const example=photos[key]
    assert.ok(example?.src.startsWith('/v2-content/rw-texture-'))
    assert.match(example.source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
    assert.match(example.licenseUrl,/^https:\/\/creativecommons\.org\//)
    assert.ok(example.artist && example.caption.includes('실제 예시'))
  }
  assert.match(photos['RW245:단단함'].caption,/단단하게 구운/)
  assert.match(photos['RW245:겹겹이 부서짐'].caption,/팔미에/)
  assert.equal(drawings['RW206:패티'],undefined)
  for(const key of ['RW206:소스','RW206:가격','식품·간식:단단함','식품·간식:겹겹이 부서짐'])
    assert.ok(drawings[key]?.illustration,key)
})
