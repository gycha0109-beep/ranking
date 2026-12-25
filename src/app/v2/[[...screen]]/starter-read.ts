'use client'
import {useEffect,useState} from 'react'
type ReadState<T>={url:string;value:T|null;failed:boolean}
export function useStarterRead<T>(url:string,delayMs=0) {
 const [state,setState]=useState<ReadState<T>|null>(null)
 useEffect(()=>{
  if(!url)return
  const controller=new AbortController()
  const timer=window.setTimeout(()=>{
   void fetch(url,{signal:controller.signal,cache:'no-store'}).then(async response=>{
    if(!response.ok)throw new Error('starter read failed')
    const result=await response.json() as {data:T}
    if(!result.data)throw new Error('starter data missing')
    if(!controller.signal.aborted)setState({url,value:result.data,failed:false})
   }).catch(()=>{if(!controller.signal.aborted)setState({url,value:null,failed:true})})
  },delayMs)
  return ()=>{window.clearTimeout(timer);controller.abort()}
 },[url,delayMs])
 return state?.url===url?state:null
}

type StarterReferenceRelated={items:{id:string;matching_references:number}[]}
export function useStarterReferenceRelated(id?:string):string[]{
 const result=useStarterRead<StarterReferenceRelated>(id?'/api/v2/starter/'+encodeURIComponent(id)+'/reference-related':'')
 return Array.isArray(result?.value?.items)?result.value.items.flatMap(item=>
  typeof item?.id==='string'&&Number.isSafeInteger(item.matching_references)&&item.matching_references>0?[item.id]:[]):[]
}
