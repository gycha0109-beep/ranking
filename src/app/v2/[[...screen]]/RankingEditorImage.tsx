'use client'
import {useEffect,useRef,useState} from 'react'
import {ImagePlus,ImageOff,X,RefreshCw} from 'lucide-react'

export const memberImageUrl=(id:string)=>'/api/v2/media/'+encodeURIComponent(id)
const MAX_BYTES=1024*1024
export async function prepareMemberImage(file:File):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*MAX_BYTES)throw new Error('JPG, PNG, WebP 사진(12 MB 이하)을 선택해 주세요.')
 const src=URL.createObjectURL(file)
 try{
  const image=new window.Image();image.src=src;await image.decode()
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>48_000_000)throw new Error('사진 해상도가 너무 큽니다.')
  const ratio=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight))
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio))
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('사진을 변환하지 못했습니다.')
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  for(const quality of [.85,.7,.55,.4]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',quality))
   if(blob?.type==='image/webp'&&blob.size<=MAX_BYTES)return blob
  }
  throw new Error('사진을 1 MB 이하로 줄이지 못했습니다. 더 작은 사진을 선택해 주세요.')
 }finally{URL.revokeObjectURL(src)}
}
export function MemberImage({id,alt,className,onLoad,eager=false}:{id:string;alt:string;className?:string;onLoad?:()=>void;eager?:boolean}){
 const [failed,setFailed]=useState(false)
 return failed?<span className={(className??'')+' photo-fallback'} aria-label="사진을 불러오지 못했습니다"><ImageOff size={22}/></span>:<img className={className} src={memberImageUrl(id)} alt={alt} onError={()=>setFailed(true)} onLoad={onLoad} loading={eager?'eager':'lazy'}/>
}
export type BulkPhotoTask={key:string;file:File}
export default function RankingEditorImage({id,onChange,onPending,onExpired,label,cover=false,bulkTask,onBulkSettled,locked=false}:{id?:string|null;onChange:(id:string|null)=>void;onPending:(delta:number)=>void;onExpired:()=>void;label:string;cover?:boolean;bulkTask?:BulkPhotoTask;onBulkSettled?:(key:string,success:boolean)=>void;locked?:boolean}){
 const input=useRef<HTMLInputElement>(null),pending=useRef<{blob:Blob;key:string}|null>(null),active=useRef(false)
 const lastBulk=useRef('')
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[hasRetry,setHasRetry]=useState(false)
 async function send(request:{blob:Blob;key:string}){
  const response=await fetch('/api/v2/media',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'image/webp','Idempotency-Key':request.key},body:request.blob})
  if(response.status===401){onExpired();throw new Error('로그인 만료로 사진을 저장하지 못했습니다.')}
  if(!response.ok){
   const failure=await response.json().catch(()=>null) as {error?:string}|null
   if(failure?.error==='MEDIA_USER_QUOTA')throw new Error('내 사진 보관 공간이 부족합니다. 필요 없는 미첨부 사진을 먼저 정리해 주세요.')
   if(failure?.error==='MEDIA_STORAGE_QUOTA')throw new Error('현재 서비스 사진 보관 공간이 부족합니다. 나중에 다시 시도해 주세요.')
   throw new Error(response.status===413?'사진 용량이 너무 큽니다.':'사진을 저장하지 못했습니다. 다시 시도해 주세요.')
  }
  const result=await response.json() as {data?:{id?:string}}
  if(!result.data?.id)throw new Error('사진 저장 결과를 확인하지 못했습니다.')
  onChange(result.data.id);pending.current=null;setHasRetry(false)
 }
 async function select(file?:File){
  if(active.current)return false
  let success=false
  active.current=true;setBusy(true);setError('');onPending(1)
  try{
   if(file){pending.current=null;setHasRetry(false);const blob=await prepareMemberImage(file);pending.current={blob,key:crypto.randomUUID()};setHasRetry(true)}
   if(pending.current){await send(pending.current);success=true}
  }catch(e){setError(e instanceof Error?e.message:'사진을 저장하지 못했습니다.')}
  finally{active.current=false;setBusy(false);onPending(-1);if(input.current)input.current.value=''}
  return success
 }
 useEffect(()=>{if(bulkTask&&lastBulk.current!==bulkTask.key){lastBulk.current=bulkTask.key;void select(bulkTask.file).then(ok=>onBulkSettled?.(bulkTask.key,ok))}},[bulkTask?.key])
 function accept(file?:File){if(file&&!locked&&!busy)void select(file)}
 return <div className={'re-photo '+(cover?'re-cover':'re-item-photo')} onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect=locked||busy?'none':'copy'}}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();e.stopPropagation();accept(e.dataTransfer.files[0])}}} onPaste={e=>{const file=Array.from(e.clipboardData.files).find(x=>x.type.startsWith('image/'));if(file){e.preventDefault();e.stopPropagation();accept(file)}}}>
  <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} className="re-file-input" disabled={locked||busy} onChange={e=>accept(e.target.files?.[0])}/>
  {id?<div className="re-photo-present"><button type="button" className="re-photo-thumb" disabled={busy||locked} onClick={()=>input.current?.click()} aria-label={label+' 변경'}><MemberImage key={id} id={id} alt={label}/><span className="re-photo-replace" aria-hidden="true"><ImagePlus size={16}/></span></button><button type="button" className="re-photo-remove" disabled={busy||locked} onClick={()=>{pending.current=null;setHasRetry(false);setError('');onChange(null)}} aria-label={label+' 제거'}><X size={15}/></button></div>:<button type="button" className="re-photo-empty" disabled={busy||locked} onClick={()=>input.current?.click()} aria-label={label+' 추가'}><ImagePlus size={cover?25:21}/>{cover?<span>대표 사진 추가<small>내 사진 또는 직접 제작한 이미지</small></span>:<small>사진</small>}</button>}
  {busy&&<span className="re-photo-progress" role="status">사진 저장 중…</span>}
  {error&&<div className="re-photo-error" role="status">{error}{hasRetry&&<button type="button" className="re-retry" disabled={busy||locked} onClick={()=>void select()}><RefreshCw size={13}/> 재시도</button>}</div>}
 </div>
}
