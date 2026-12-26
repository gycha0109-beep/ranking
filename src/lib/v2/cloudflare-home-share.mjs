// Only the public homepage has a single canonical share card. Add it to the
// head itself even when the framework emits late metadata into the body.
export function ensureHomepageShareMetadata(request,env,response) {
  if(request.method!=='GET'||env.RW_DEPLOYMENT_ENV!=='production'||env.RW_CF_READ_ONLY_PREVIEW==='1'||env.RW_CF_CUTOVER_SMOKE==='1'||!response.ok||!response.headers.get('content-type')?.includes('text/html')||!globalThis.HTMLRewriter)return response
  const url=new URL(request.url)
  if(!['/','/v2','/v2/home'].includes(url.pathname)||request.headers.has('rsc')||request.headers.get('accept')?.includes('text/x-component'))return response
  let origin
  try{origin=new URL(env.NEXT_PUBLIC_SITE_URL).origin}catch{return response}
  if(url.origin!==origin||!origin.startsWith('https://'))return response
  const esc = value => String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  const title='랭킹위키 - 신뢰받는 랭킹 아카이브',description='다양한 주제의 순위와 선정 기준, 이유를 투명하게 공개하는 위키형 랭킹 아카이브',image=origin+'/rankingwiki-og.jpg'
  const og={'title':title,'description':description,'type':'website','url':origin+'/','site_name':'랭킹위키','locale':'ko_KR','image':image,'image:secure_url':image,'image:type':'image/jpeg','image:width':'1200','image:height':'630','image:alt':'랭킹위키 - 당신의 1위는 무엇인가요?'}
  const twitter={'card':'summary_large_image','title':title,'description':description,'image':image,'image:alt':og['image:alt']}
  const markup=[...Object.entries(og).map(([key,value])=>'<meta property="og:'+key+'" content="'+esc(value)+'">'),...Object.entries(twitter).map(([key,value])=>'<meta name="twitter:'+key+'" content="'+esc(value)+'">')].join('')
  return new globalThis.HTMLRewriter()
    .on('head',{element(el){el.prepend(markup,{html:true})}})
    .on('head meta[property^="og:"]',{element(el){el.remove()}})
    .on('head meta[name^="twitter:"]',{element(el){el.remove()}})
    .transform(response)
}
