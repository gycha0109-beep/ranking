'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { acquisitionChannel, publicArticleId, V2_ANALYTICS_LIFETIME, V2_ANALYTICS_ENDPOINT, V2_CHOICE_COOKIE, V2_CHOICE_EVENT, type AnalyticsEvent } from '@/lib/v2/launch-analytics-contract'

type Choice='granted'|'denied'|'unset'
const serverChoice=():Choice=>'unset'
function currentChoice():Choice{
  if(typeof document==='undefined') return 'unset'
  const value=document.cookie.split(';').map(s=>s.trim()).find(s=>s.startsWith(V2_CHOICE_COOKIE+'='))?.split('=')[1]
  return value==='granted'||value==='denied' ? value : 'unset'
}
function subscribe(update:()=>void){
  window.addEventListener(V2_CHOICE_EVENT,update)
  window.addEventListener('focus',update)
  return ()=>{
    window.removeEventListener(V2_CHOICE_EVENT,update)
    window.removeEventListener('focus',update)
  }
}
export function recordV2Analytics(event:AnalyticsEvent){
  if(currentChoice()!=='granted') return
  void fetch(V2_ANALYTICS_ENDPOINT,{
    method:'POST',credentials:'same-origin',keepalive:true,
    headers:{'content-type':'application/json'},body:JSON.stringify(event),
  }).catch(()=>undefined)
}

export function useV2EditorialView(id:string|undefined){
  const choice=useSyncExternalStore(subscribe,currentChoice,serverChoice)
  const previous=useRef<string|null>(null)
  useEffect(()=>{
    const articleId=publicArticleId(id)
    if(choice!=='granted') {previous.current=null;return}
    if(!articleId||previous.current===articleId) return
    previous.current=articleId
    recordV2Analytics({event:'article_view',articleId})
  },[choice,id])
}

export function V2LaunchAnalytics(){
  const choice=useSyncExternalStore(subscribe,currentChoice,serverChoice)
  const [pending,setPending]=useState(false)
  const [failed,setFailed]=useState(false)
  const [cleanupDeferred,setCleanupDeferred]=useState(false)
  useEffect(()=>{
    if(choice!=='granted') return
    const channel=acquisitionChannel(window.location.href,document.referrer)??'direct'
    recordV2Analytics({event:'visit',channel})
  },[choice])

  async function choose(consent:'granted'|'denied'){
    setPending(true);setFailed(false);setCleanupDeferred(false)
    // Stop client writes immediately; do not make refusal depend on connectivity.
    if(consent==='denied'){
      document.cookie=V2_CHOICE_COOKIE+'=denied; Path=/; Max-Age='+V2_ANALYTICS_LIFETIME+'; Secure; SameSite=Lax'
      window.dispatchEvent(new Event(V2_CHOICE_EVENT))
    }
    try{
      const r=await fetch(V2_ANALYTICS_ENDPOINT,{
        method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({consent}),
      })
      if(!r.ok||currentChoice()!==consent) {
        if(consent==='denied'&&currentChoice()==='denied') setCleanupDeferred(true)
        else setFailed(true)
        return
      }
      setCleanupDeferred(r.status===202)
      window.dispatchEvent(new Event(V2_CHOICE_EVENT))
    }catch{
      if(consent==='denied'&&currentChoice()==='denied') setCleanupDeferred(true)
      else setFailed(true)
    }finally{setPending(false)}
  }
  return <details id="rw-v2-analytics-consent" style={{marginTop:12}} open={choice==='unset'||undefined} aria-label="서비스 이용 분석 설정">
    <summary>이용 분석 설정</summary>
    <p style={{marginTop:6}}>선택 사항입니다. 동의하면 유입 경로, 공개 콘텐츠 조회, 가입 요청, 랭킹·공유·시민 참여 여부를 분석합니다. 이메일, 검색어, 작성 내용은 기록하지 않습니다. 선택은 언제든 바꿀 수 있고, 이용 기록은 최대 30일 보관합니다.</p>
    <div style={{display:'flex',flexWrap:'wrap',gap:6,marginTop:8}}>
      <button type="button" className="btn secondary" disabled={pending||choice==='granted'} onClick={()=>void choose('granted')}>분석 허용</button>
      <button type="button" className="btn secondary" disabled={pending||choice==='denied'} onClick={()=>void choose('denied')}>{choice==='granted'?'동의 철회':'허용하지 않음'}</button>
    </div>
    <p role="status" style={{marginTop:6}}>{failed?'설정이 저장되지 않았습니다. 다시 시도해 주세요.':cleanupDeferred?'이 기기에서 분석을 중단했습니다. 기존 기록은 보관기간이 지나면 삭제됩니다.':choice==='granted'?'분석 허용됨':choice==='denied'?'분석 사용 안 함':''}</p>
  </details>
}