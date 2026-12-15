'use client'
import Image from 'next/image'
import {useState} from 'react'
import { Film, Tv, Music2, Trophy, Gamepad2, BookOpen, Utensils, Coffee, Cookie, Smartphone, Cpu, Car, TrainFront, House, Shirt, Sparkles, Dumbbell, BriefcaseBusiness, GraduationCap, Wallet, Landmark, Atom, Map, PawPrint, Heart, Palette, Clapperboard, PanelsTopLeft, type LucideIcon } from 'lucide-react'
import photos from './starter-media.json'
import illustrations from './starter-illustrations.json'
import {combineStarterMedia,resolveStarterAsset} from '@/lib/v2/starter-media.mjs'
import previewPosters from './starter-poster-preview.json'

export type StarterAsset={src:string;source:string;license:string;licenseUrl:string;artist:string;caption:string;previewOnly?:boolean;illustration?:boolean;presentation?:"contain"|null}
type Asset=StarterAsset
const posters=previewPosters as Record<string,Asset>
const registry=combineStarterMedia(photos,illustrations) as {categories:Record<string,Asset>;items:Record<string,Asset>;context:Record<string,Asset>}
const themes:Record<string,[LucideIcon,string,string,string]> = {
 '영화':[Film,'#162f39','#b47847','#f4c98a'],'드라마':[Tv,'#40384d','#8c657f','#f5c7a4'],'예능·연예':[Clapperboard,'#643b2a','#be774b','#ffe0a0'],'음악':[Music2,'#202940','#805e88','#eec9c5'],'스포츠':[Trophy,'#244840','#578364','#d4ed9a'],'게임':[Gamepad2,'#27304f','#686da3','#b7d7ff'],'애니메이션':[Sparkles,'#69496c','#d79d8e','#ffe6bc'],'웹툰·만화':[PanelsTopLeft,'#34405d','#8d7eaa','#f8e1ba'],'도서·문학':[BookOpen,'#433a2a','#a18453','#f3e2be'],'음식':[Utensils,'#713b27','#cd8055','#ffe6af'],'외식·프랜차이즈':[Coffee,'#70402d','#b87557','#f9d5a2'],'식품·간식':[Cookie,'#824b40','#d5916b','#ffe8a8'],'전자기기':[Smartphone,'#293d4b','#5f8098','#c8e7ef'],'AI·소프트웨어':[Cpu,'#273957','#566d99','#cfddff'],'자동차':[Car,'#323b41','#667985','#e7bb88'],'교통':[TrainFront,'#274857','#5a8b98','#d6e8dc'],'생활용품':[House,'#595243','#afa27d','#fff1cc'],'패션':[Shirt,'#4b4250','#aa8090','#f3d1bc'],'뷰티':[Sparkles,'#77515a','#c68c98','#fff0d7'],'주거':[House,'#484f43','#8c9b7a','#f1deb8'],'건강·운동':[Dumbbell,'#294740','#608b70','#d7e9b4'],'직업':[BriefcaseBusiness,'#33475c','#698ca0','#d5e6ee'],'교육':[GraduationCap,'#4b5064','#858da9','#f9e3bc'],'경제·소비':[Wallet,'#36514a','#779788','#d6e5c0'],'역사':[Landmark,'#554034','#a77955','#eed7ae'],'과학':[Atom,'#192d4d','#4d6497','#d9e7ff'],'여행·지리':[Map,'#275a62','#83a89b','#f7e5ab'],'동물·자연':[PawPrint,'#304b3b','#7d9b72','#f3e6b6'],'연애·인간관계':[Heart,'#745057','#ba8586','#ffe3cb'],'취미·일상·유머':[Palette,'#61513a','#c79b66','#ffe7b8']
}
export const themeFor=(category:string)=>themes[category]??themes['취미·일상·유머']
export const starterPhotoFor=(category:string,label:string,topicId?:string)=>{
 const result=resolveStarterAsset(registry,category,label,topicId)
 return result?.bucket==='items'&&!result.asset.previewOnly&&!result.asset.illustration?result.asset:undefined
}
export const starterIllustrationFor=(category:string,label:string,topicId?:string)=>{
 const asset=resolveStarterAsset(registry,category,label,topicId)?.asset
 return asset?.illustration?asset:undefined
}
export const visualFor=(category:string,label?:string,topicId?:string)=>{
 if(!label) return registry.categories[category]
 const result=resolveStarterAsset(registry,category,label,topicId)
 if(result && topicId && result.key===topicId+':'+label) return result.asset
 const preview=process.env.NODE_ENV==='development'?(posters[category+':'+label]??(category==='영화'?posters[label]:undefined)):undefined
 return preview??result?.asset
}
const scenes:Record<string,number>={'기생충':0,'극한직업':1,'괴물':2,'암살':3,'택시운전사':4,'명량':5}
const colors=[['#18383d','#a8b89b','#e3c38b'],['#493126','#df9150','#ffd8a1'],['#243d52','#779da2','#d8e6cf'],['#273441','#9e7454','#e2c6a2'],['#27413e','#bbad66','#e8dcb9'],['#22334a','#778896','#e6bb84']]
function FilmScene({name}:{name:string}){
 const i=scenes[name], [dark,mid,light]=colors[i]
 return <svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="rw-film-art"><defs><linearGradient id={'film-bg-'+i} x1="0" y1="0" x2="1" y2="1"><stop stopColor={dark}/><stop offset="1" stopColor={mid}/></linearGradient></defs><rect width="400" height="220" fill={'url(#film-bg-'+i+')'}/><circle cx="311" cy="52" r="37" fill={light} opacity=".8"/>{i===0?<><path d="M0 136L400 104V220H0Z" fill="#5d7453"/><path d="M25 42H337V163H25Z" fill="#182f30"/><path d="M8 36H365V49H8Z" fill="#c8c0a4"/>{[45,114,183,252].map(x=><rect key={x} x={x} y="59" width="57" height="95" fill="#82a2a0" opacity=".8"/>)}<path d="M0 179L400 166V220H0Z" fill="#182c28"/><path d="M120 220V175H159V167H198V159H237V151H276" stroke="#d9d0b4" strokeWidth="7" fill="none"/></>:i===1?<><rect x="30" y="50" width="340" height="170" rx="3" fill="#713e28"/><path d="M14 44H386L368 98H32Z" fill="#f4c47f"/>{[34,114,194,274].map(x=><path key={x} d={'M'+x+' 44h40l-8 54h-40Z'} fill="#b9562c"/>)}<rect x="66" y="113" width="90" height="107" fill="#402e27"/><rect x="175" y="113" width="160" height="75" fill="#e2aa69"/><path d="M190 151h130m-65-30v63" stroke="#76482e" strokeWidth="5"/><circle cx="282" cy="154" r="19" fill="#f7d89b"/></>:i===2?<><path d="M0 113H400V220H0Z" fill="#33566a"/><path d="M0 117Q55 95 115 117T230 117T345 117T460 117" stroke="#b0c7c6" strokeWidth="4" fill="none"/><path d="M0 75H400V87H0Z" fill="#d1c6ac"/>{[45,150,255,360].map(x=><rect key={x} x={x} y="87" width="9" height="67" fill="#526b70"/>)}<path d="M85 193Q149 143 179 147Q219 153 224 112Q224 85 253 94L273 109L306 111L285 124Q266 119 252 139Q244 173 213 181Q161 172 85 193Z" fill="#162c36"/><path d="M7 201H393" stroke="#a8bfbe" strokeWidth="2" strokeDasharray="23 17"/></>:i===3?<><path d="M0 127L400 83V220H0Z" fill="#34383c"/>{[8,73,138,203,268,333].map((x,j)=><g key={x}><rect x={x} y={55+j%3*12} width="56" height="142" fill={j%2?'#715342':'#414952'}/><path d={'M'+(x+10)+' 95h36v45h-36Z'} fill="#e8c39a" opacity=".6"/></g>)}<path d="M0 220L160 136H235L400 220" fill="#ad8967"/><path d="M190 114L173 148L164 218H221L211 148L199 114Z" fill="#28323a"/><circle cx="194" cy="104" r="17" fill="#28323a"/></>:i===4?<><path d="M0 145L400 145V220H0Z" fill="#544f40"/><path d="M0 155H400" stroke="#e8d9ab" strokeWidth="5" strokeDasharray="35 25"/><path d="M78 123L112 76H231L278 123L320 134V176H59V142Z" fill="#d9bb59" stroke="#263a39" strokeWidth="5"/><path d="M118 88H171V121H95ZM181 88H225L259 121H181Z" fill="#627c7d"/><rect x="161" y="66" width="38" height="10" rx="2" fill="#f2e0b4"/><circle cx="111" cy="176" r="22" fill="#233635"/><circle cx="266" cy="176" r="22" fill="#233635"/></>:<><path d="M0 125Q100 103 200 130T400 125V220H0Z" fill="#314b60"/><path d="M0 160Q100 145 200 160T400 160M0 188Q100 174 200 189T400 188" stroke="#9daeb2" fill="none" strokeWidth="3"/><path d="M65 143H328L291 180H107Z" fill="#382e2b"/><path d="M109 143V107H285V143Z" fill="#805f45"/><path d="M95 110L135 90H258L298 110Z" fill="#3a3530"/><path d="M196 91V33" stroke="#ded1b4" strokeWidth="5"/><path d="M198 36L262 47L198 63Z" fill="#b95732"/></>}<rect y="199" width="400" height="21" fill="#151d22" opacity=".65"/><text x="388" y="213" textAnchor="end" fill="#fff" fontSize="10" fontWeight="600">랭킹위키 콘셉트 삽화</text></svg>
}
export function MediaCredit({asset}:{asset:Asset}){return <small className="rw-media-credit">{asset.illustration?<span>{asset.caption} · {asset.artist}</span>:<a href={asset.source} target="_blank" rel="noreferrer">{asset.caption} · {asset.artist} · {asset.license}</a>}{asset.licenseUrl&&<> · <a href={asset.licenseUrl} target="_blank" rel="noreferrer">라이선스</a></>}</small>}
export function StarterVisual({category,label,topicId,cover=false,assetOverride}:{category:string;label?:string;topicId?:string;cover?:boolean;assetOverride?:Asset|null}){
 const [Icon,dark,mid,light]=themeFor(category)
 const candidate=assetOverride===undefined?visualFor(category,label,topicId):assetOverride??undefined
 const [failedSrc,setFailedSrc]=useState<string>()
 const asset=candidate?.src===failedSrc?undefined:candidate
 const scene=!cover&&category==='영화'&&label!==undefined&&label in scenes
 return <div className={'rw-starter-visual '+(cover?'is-cover':'')+(asset?.previewOnly?' is-real-poster'+(category==='음악'?' is-album-art':category==='스포츠'?' is-sports-photo':''):'')} style={{background:'linear-gradient(135deg,'+dark+','+mid+')',color:light}}>
 {asset?<Image src={asset.src} alt={asset.caption} fill sizes={cover?'(max-width: 700px) 100vw, 650px':'(max-width: 700px) 120px, 320px'} unoptimized={!!(asset.previewOnly||asset.illustration)} onError={()=>setFailedSrc(asset.src)} style={{objectFit:asset.previewOnly||asset.presentation==='contain'?'contain':'cover'}}/>:scene?<FilmScene name={label!}/>:<div className="rw-visual-graphic"><span className="rw-visual-orbit"/><span className="rw-visual-orbit two"/><Icon size={cover?94:58} strokeWidth={1.15}/>{cover&&<span className="rw-visual-tiny">RANKINGWIKI / {category}</span>}</div>}
 {asset&&!cover&&<span className="rw-asset-tag">{asset.previewOnly?(category==='음악'?'앨범 아트':category==='스포츠'?'관련 사진':'작품 이미지'):asset.illustration?'편집부 도식':registry.context[label??'']?'관련 인물·자료':'참고 이미지'}</span>}
 </div>
}
