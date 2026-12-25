import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { getPublishedStarterArticle } from '@/lib/v2/starter-article-seo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const width = 1200, height = 630
let font: Promise<Buffer> | undefined

export async function GET(_request: Request, {params}: {params:Promise<{id:string}>}) {
  const unavailable=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}})
  if(process.env.RANKINGWIKI_V2_ENABLED!=='1'||process.env.RW_V2_STARTER_PREVIEW!=='1'||
     process.env.RW_V2_STARTER_DB_READS!=='1')return unavailable()
  const {id}=await params
  if(!/^rw[0-9]{3}$/.test(id))return unavailable()
  const article=await getPublishedStarterArticle(id)
  if(!article)return unavailable()
  // vinext inlines this literal relative file reference into the Worker bundle.
  // Next.js deployments retain the traced public file path.
  font??=process.env.RW_DEPLOYMENT_ENV !== undefined
    ? Promise.resolve(fs.readFileSync(fileURLToPath(new URL('../../../../../public/v2-search/RankingWikiHangul-Bold.ttf', import.meta.url))))
    : readFile(join(process.cwd(),'public/v2-search/RankingWikiHangul-Bold.ttf'))
  const kind = article.type === '참여' ? '시민 랭킹 참여' : article.type === '객관' ? '자료 기반 순위' : '편집 추천'
  return new ImageResponse(
    <div style={{display:'flex',width,height,flexDirection:'column',padding:'66px 82px',backgroundColor:'#0f172a',color:'#f8fafc',fontFamily:'RankingWiki Hangul'}}>
      <div style={{display:'flex',alignItems:'center',gap:18,fontSize:36,color:'#fff'}}>
        <div style={{display:'flex',justifyContent:'center',alignItems:'center',width:68,height:68,backgroundColor:'#2563eb',borderRadius:15}}>#1</div>
        <div style={{display:'flex'}}>랭킹위키</div>
      </div>
      <div style={{display:'flex',marginTop:50,color:'#93c5fd',fontSize:29}}>{article.category} · {kind}</div>
      <div style={{display:'flex',marginTop:18,width:'100%',fontSize:article.title.length>34?61:68,lineHeight:1.22,wordBreak:'break-all'}}>{article.title}</div>
      <div style={{display:'flex',position:'absolute',bottom:63,left:82,right:82,justifyContent:'space-between',fontSize:28,color:'#cbd5e1'}}>
        <div style={{display:'flex'}}>당신의 취향도 순위가 됩니다</div>
        <div style={{display:'flex'}}>{article.id}</div>
      </div>
    </div>,
    {
      width,height,
      fonts:[{ name:'RankingWiki Hangul',data:await font,style:'normal',weight:700 }],
      headers:{'Cache-Control':'public, max-age=1800, s-maxage=1800','X-Robots-Tag':'noindex'},
    },
  )
}
