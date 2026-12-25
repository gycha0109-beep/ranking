import { displayAuthorName, publicHandle, safeLabel } from './author-display'

export async function decorateAuthorLabelsWith(data:unknown,load:(handles:string[])=>Promise<unknown>):Promise<unknown>{
 const handles=new Set<string>()
 function gather(value:unknown){
  if(Array.isArray(value)){value.forEach(gather);return}
  if(!value||typeof value!=='object')return
  const item=value as Record<string,unknown>
  if(typeof item.handle==='string'&&publicHandle.test(item.handle))handles.add(item.handle)
  if(typeof item.actor_handle==='string'&&publicHandle.test(item.actor_handle))handles.add(item.actor_handle)
  for(const child of Object.values(item))gather(child)
 }
 gather(data)
 if(!handles.size)return data
 let labels:Record<string,unknown>={}
 try{
  const result=await load([...handles].slice(0,200))
  if(result&&typeof result==='object'&&!Array.isArray(result)) labels=result as Record<string,unknown>
 }catch{/* Existing endpoints remain available during rollout and rollback. */}
 function display(handle:string){
  const value=Object.hasOwn(labels,handle)?labels[handle]:undefined
  return displayAuthorName(handle,safeLabel(value)?value:undefined)
 }
 function format(value:unknown):unknown{
  if(Array.isArray(value))return value.map(format)
  if(!value||typeof value!=='object')return value
  const item=value as Record<string,unknown>
  const result=Object.fromEntries(Object.entries(item).map(([key,child])=>[key,format(child)]))
  if(typeof item.handle==='string')result.display_name=display(item.handle)
  if(typeof item.actor_handle==='string')result.actor_display_name=display(item.actor_handle)
  return result
 }
 return format(data)
}
