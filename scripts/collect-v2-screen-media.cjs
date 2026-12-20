const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
const root=process.cwd(),base='src/app/v2/[[...screen]]/',local='.rw-local-poster-preview';
const rows=require('./v2-screen-catalog.json'),catalog=require('../'+base+'starter-content.json');
const df=base+'starter-details.json',pf=base+'starter-poster-preview.json',details=JSON.parse(fs.readFileSync(df,'utf8')),posters=JSON.parse(fs.readFileSync(pf,'utf8'));
fs.mkdirSync(local,{recursive:true});
const save=()=>{fs.writeFileSync(df,JSON.stringify(details,null,2));fs.writeFileSync(pf,JSON.stringify(posters,null,2))};
for(const [cat,label,title,year,genre,who,description] of rows){(details[cat]??={})[label]={meta:[String(year),genre,cat==='영화'?'감독 '+who:who],description}}
details['영화']['리틀 포레스트(한국판)']=details['영화']['리틀 포레스트'];
save();
const ua={'User-Agent':'RankingWikiDev/1.0 (local design preview)'};
const get=async(url)=>{const r=await fetch(url,{headers:ua,signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);return r};
const norm=s=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'');
const aliases={'Misaeng':['Misaeng: Incomplete Life','Incomplete Life'],'Age of Youth':['Hello, My Twenties!','Age of Youth'],'Dae Jang Geum':['Jewel in the Palace'],'School 2013':['School 2013'],'My Mister':['My Ahjussi'],'The Red Sleeve':['The Red Sleeve Cuff'],'Search: WWW':['Search WWW'],'Life on Mars':['Life on Mars'],'Start-Up':['Start Up'],'Be Melodramatic':['Melo Is My Nature'],'Answer Me 1988':['Reply 1988'],'Dream High':['Dream High'],'Pasta':['Pasta'],'Let\'s Eat 3':['Let\'s Eat 3'],'Let\'s Eat 2':['Let\'s Eat 2']};
async function one(row){const [cat,label,title,year]=row;const key=cat+':'+label;if(posters[key]&&fs.existsSync(path.join(local,posters[key].src.split('/').pop()+'.webp')))return 'cached';let image,source,artist;
 if(cat==='드라마'){
 const query=title==='Answer Me 1988'?'Reply 1988':title;
 const data=await(await get('https://api.tvmaze.com/search/shows?q='+encodeURIComponent(query))).json();
 const names=[title,...(aliases[title]??[])].map(norm);
 const result=data.map(v=>v.show).find(v=>v.premiered?.slice(0,4)===String(year)&&(v.language==='Korean'||v.network?.country?.code==='KR')&&names.includes(norm(v.name))&&v.image?.original);
 if(!result)throw Error('no exact match');
 image=result.image.original;source=result.url.replace(/^http:/,'https:');artist='TVmaze · 방송사/제작사';
 const n=result.network?.name??result.webChannel?.name;
 if(n&&!details[cat][label].meta.includes(n))details[cat][label].meta.push(n);
 }else{
 const url='https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(title.replaceAll(' ','_'));
 const data=await(await get(url)).json();
 if(data.type!=='standard'||!data.thumbnail?.source||!new RegExp('\\b'+year+'\\b').test(data.description??'')||!/film|movie|animated/i.test(data.description??''))throw Error('film identity not matched');
 const expected=norm(title.replace(/\s*\([^)]*\)\s*$/,''));
 const actual=norm((data.title??'').replace(/\s*\([^)]*\)\s*$/,''));
 if(expected!==actual)throw Error('title mismatch '+data.title);
 image=data.thumbnail.source;source=data.content_urls?.desktop?.page??'https://en.wikipedia.org/wiki/'+encodeURIComponent(title.replaceAll(' ','_'));artist='Wikipedia 작품 정보 · 영화 제작/배급사';
 }
 const u=new URL(image);if(!['upload.wikimedia.org','static.tvmaze.com'].includes(u.hostname))throw Error('unexpected image host');
 const bytes=Buffer.from(await(await get(image)).arrayBuffer());const meta=await sharp(bytes,{limitInputPixels:40000000}).metadata();
 if(!meta.width||!meta.height||meta.height/meta.width<1.16)throw Error('not portrait');
 const id=crypto.createHash('sha256').update(key).digest('hex').slice(0,16);
 await sharp(bytes,{limitInputPixels:40000000}).resize({width:480,withoutEnlargement:true}).webp({quality:84}).toFile(path.join(local,id+'.webp'));
 posters[key]={src:'/api/v2-poster-preview/'+id,source,artist,license:'로컬 디자인 확인용 · 공개 이용권 미확정',licenseUrl:'',caption:label+' 작품 포스터',previewOnly:true};return 'ok';
}
(async()=>{const start=Number(process.argv[2]||0),count=Number(process.argv[3]||20);const batch=rows.slice(start,start+count);for(let i=0;i<batch.length;i+=4){const result=await Promise.all(batch.slice(i,i+4).map(async r=>{try{return [r[1],await one(r)]}catch(e){return [r[1],'skip '+e.message]}}));if(posters['영화:리틀 포레스트'])posters['영화:리틀 포레스트(한국판)']=posters['영화:리틀 포레스트'];save();console.log(JSON.stringify(result));}console.log('POSTER_TOTAL',Object.keys(posters).length,'DETAIL_TOTAL',Object.values(details).reduce((n,d)=>n+Object.keys(d).length,0),'ROWS',rows.length)})().catch(e=>{console.error(e);process.exitCode=1});