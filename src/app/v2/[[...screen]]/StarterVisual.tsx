'use client'
import {StarterVisualBase, type StarterAsset} from './StarterVisualBase'
export {MediaCredit, themeFor, type StarterAsset} from './StarterVisualBase'
type Asset=StarterAsset
import photos from './starter-media.json'
import illustrations from './starter-illustrations.json'
import {combineStarterMedia,resolveStarterAsset} from '@/lib/v2/starter-media.mjs'
import previewPosters from './starter-poster-preview.json'

const posters=previewPosters as Record<string,Asset>
const registry=combineStarterMedia(photos,illustrations) as {categories:Record<string,Asset>;items:Record<string,Asset>;context:Record<string,Asset>}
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

export function StarterVisual({category,label,topicId,cover=false,assetOverride}:{category:string;label?:string;topicId?:string;cover?:boolean;assetOverride?:Asset|null}){
 const candidate=assetOverride===undefined?visualFor(category,label,topicId):assetOverride??undefined
 return <StarterVisualBase category={category} label={label} cover={cover} candidate={candidate} context={!!registry.context[label??'']}/>
}
