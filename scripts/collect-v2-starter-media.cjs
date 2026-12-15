const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(),dir=path.join(root,'public','v2-content'),json=path.join(root,'src/app/v2/[[...screen]]/starter-media.json');
fs.mkdirSync(dir,{recursive:true});
const ua={'User-Agent':'RankingWikiDev/1.0 (local editorial preview; non-bulk curated images)'};
const groups={
'영화':['Cinema','Film projector'],'드라마':['Television studio','Television set'],'예능·연예':['Television studio'],'음악':['Music','Concert'],'스포츠':['Athletics (sport)','Stadium'],'게임':['Video game console','Game controller'],'애니메이션':['Animation','Animation stand'],'웹툰·만화':['Comics','Comic book'],'도서·문학':['Book','Library'],'음식':['Korean cuisine','Bibimbap'],'외식·프랜차이즈':['Restaurant','Hamburger'],'식품·간식':['Snack','Chocolate'],'전자기기':['Laptop','Smartphone'],'AI·소프트웨어':['Computer keyboard','Computer'],'자동차':['Automobile'],'교통':['Train','Seoul Metropolitan Subway'],'생활용품':['Kitchen utensil'],'패션':['Fashion','Sneakers'],'뷰티':['Cosmetics'],'주거':['Living room','Interior design'],'건강·운동':['Physical exercise','Running'],'직업':['Office','Workshop'],'교육':['Classroom'],'경제·소비':['Shopping','Currency'],'역사':['Gyeongbokgung','Museum'],'과학':['Solar System','Earth'],'여행·지리':['Busan','Landscape'],'동물·자연':['Golden Retriever','Forest'],'연애·인간관계':['Friendship'],'취미·일상·유머':['Board game','Hobby']};
const pairs={
'목성':'Jupiter','토성':'Saturn','천왕성':'Uranus','해왕성':'Neptune','지구':'Earth','금성':'Venus','화성':'Mars','수성':'Mercury (planet)',
'돼지국밥':'Dwaeji-gukbap','순대국밥':'Sundae-guk','설렁탕':'Seolleongtang','곰탕':'Gomtang','갈비탕':'Galbitang','육개장':'Yukgaejang',
'김치전':'Kimchijeon','해물파전':'Pajeon','칼국수':'Kalguksu','수제비':'Sujebi','라면':'Ramyeon','떡볶이':'Tteokbokki','부대찌개':'Budae-jjigae',
'골든 리트리버':'Golden Retriever','래브라도 리트리버':'Labrador Retriever','비글':'Beagle','보더콜리':'Border Collie','저먼 셰퍼드':'German Shepherd','시바견':'Shiba Inu','푸들':'Poodle',
'부산':'Busan','경주':'Gyeongju','전주':'Jeonju','강릉':'Gangneung','여수':'Yeosu','대전':'Daejeon',
'패밀리 컴퓨터':'Nintendo Entertainment System','슈퍼 패미컴':'Super Nintendo Entertainment System','닌텐도 64':'Nintendo 64','게임큐브':'GameCube','Wii':'Wii','Wii U':'Wii U','Nintendo Switch':'Nintendo Switch','Nintendo Switch 2':'Nintendo Switch 2',
'공주 공산성':'Gongsanseong','불국사':'Bulguksa','석굴암':'Seokguram','경복궁':'Gyeongbokgung','종묘':'Jongmyo','수원화성':'Hwaseong Fortress',
'축구':'Association football','야구':'Baseball','농구':'Basketball','배구':'Volleyball','테니스':'Tennis','아이스하키':'Ice hockey','육상':'Track and field',
'냄비':'Cooking pot','프라이팬':'Frying pan','도마':'Cutting board','주방칼':'Kitchen knife','뒤집개':'Spatula','밀폐용기':'Food storage container',
'도쿄':'Tokyo','오사카':'Osaka','타이베이':'Taipei','방콕':'Bangkok','다낭':'Da Nang','쿠알라룸푸르':'Kuala Lumpur','싱가포르':'Singapore','하노이':'Hanoi',
'슈피리어호':'Lake Superior','휴런호':'Lake Huron','미시간호':'Lake Michigan','이리호':'Lake Erie','온타리오호':'Lake Ontario',
'고래':'Whale','늑대':'Wolf','북극곰':'Polar bear','코끼리':'Elephant','펭귄':'Penguin','수달':'Otter','기린':'Giraffe','치타':'Cheetah',
'해운대':'Haeundae Beach','광안리':'Gwangalli Beach','태종대':'Taejongdae','감천문화마을':'Gamcheon Culture Village','자갈치시장':'Jagalchi Market',
'함덕해수욕장':'Hamdeok Beach','성산일출봉':'Seongsan Ilchulbong','섭지코지':'Seopjikoji','한라산':'Hallasan'};
const contextual={'기생충':['Bong Joon-ho','감독 봉준호 사진'],'극한직업':['Ryu Seung-ryong','주연 류승룡 사진'],'괴물':['Song Kang-ho','주연 송강호 사진'],'암살':['Jun Ji-hyun','주연 전지현 사진'],'택시운전사':['Yoo Hae-jin','출연 유해진 사진'],'명량':['Yi Sun-sin','이순신 관련 자료 이미지']};
const clean=s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
async function req(url){const r=await fetch(url,{headers:ua,signal:AbortSignal.timeout(16000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
async function api(host,params){return (await req('https://'+host+'/w/api.php?'+new URLSearchParams({action:'query',format:'json',...params}))).json()}
async function main(){const titles=[...new Set([...Object.values(groups).flat(),...Object.values(pairs),...Object.values(contextual).map(x=>x[0])])];const files={};for(let i=0;i<titles.length;i+=35){const j=await api('en.wikipedia.org',{prop:'pageimages',piprop:'name',redirects:'1',titles:titles.slice(i,i+35).join('|')});const pages=Object.values(j.query?.pages??{});for(const t of titles.slice(i,i+35)){const n=j.query?.normalized?.find(x=>x.from===t)?.to??t;const target=j.query?.redirects?.find(x=>x.from===n)?.to??n;const p=pages.find(x=>x.title===target);if(p?.pageimage)files[t]=p.pageimage}}
const unique=[...new Set(Object.values(files))];const meta={};for(let i=0;i<unique.length;i+=20){const j=await api('commons.wikimedia.org',{prop:'imageinfo',iiprop:'url|extmetadata|mime',iiurlwidth:'640',titles:unique.slice(i,i+20).map(x=>'File:'+x).join('|')});for(const p of Object.values(j.query?.pages??{})){const a=p.imageinfo?.[0],m=a?.extmetadata??{};const license=clean(m.LicenseShortName?.value),artist=clean(m.Artist?.value),licenseUrl=m.LicenseUrl?.value??'';if(!a||!a.thumburl||!artist||!(/^(CC BY(?:-SA)? [234]\.\d|CC0|Public domain)$/i.test(license))||m.Restrictions?.value||m.NonFree?.value==='true')continue;meta[p.title.slice(5)]={url:a.thumburl,source:a.descriptionurl,license,licenseUrl,artist}}}
const out={categories:{},items:{},context:{}};const stored={};async function get(t){const f=files[t],m=meta[f];if(!m)return null;if(stored[f])return stored[f];const name=require('node:crypto').createHash('sha256').update(f).digest('hex').slice(0,16)+'.webp';const dest=path.join(dir,name);try{if(!fs.existsSync(dest)){const b=Buffer.from(await (await req(m.url)).arrayBuffer());await require('sharp')(b,{limitInputPixels:30000000}).resize({width:640,withoutEnlargement:true}).webp({quality:82}).toFile(dest)}const {url,...credit}=m;return stored[f]={src:'/v2-content/'+name,...credit}}catch(e){console.log('skip',t,e.message);return null}}
for(const [k,v] of Object.entries(groups)){for(const t of v){const a=await get(t);if(a){out.categories[k]={...a,caption:t+' · 분야 참고 이미지'};break}}}
for(const [k,t] of Object.entries(pairs)){const a=await get(t);if(a)out.items[k]={...a,caption:k}}
for(const [k,[t,caption]] of Object.entries(contextual)){const a=await get(t);if(a)out.context[k]={...a,caption}}
const current=JSON.parse(fs.readFileSync(json,'utf8'));
const illustrations=JSON.parse(fs.readFileSync(path.join(path.dirname(json),'starter-illustrations.json'),'utf8'));
for (const key of Object.keys(illustrations)) delete out.items[key];
for (const bucket of ['categories','items','context']) current[bucket]={...out[bucket],...current[bucket]};
fs.writeFileSync(json,JSON.stringify(current,null,2)+'\n');console.log('MEDIA',JSON.stringify({categories:Object.keys(out.categories).length,items:Object.keys(out.items).length,context:Object.keys(out.context).length,files:Object.keys(stored).length}));}
main().catch(e=>{console.error(e);process.exitCode=1});