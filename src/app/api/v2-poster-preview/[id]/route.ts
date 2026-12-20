import { readFile } from 'node:fs/promises'
import path from 'node:path'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(request: Request, {params}: {params: Promise<{id:string}>}) {
 const host=request.headers.get('host')??''
 if(process.env.NODE_ENV!=='development'||process.env.RW_V2_STARTER_PREVIEW!=='1'||!/^((127\.0\.0\.1)|(localhost))(:\d+)?$/.test(host))return new Response(null,{status:404})
 const {id}=await params
 if(!/^(?:\d{8}|[a-f0-9]{16})$/.test(id))return new Response(null,{status:404})
 try{
  const bytes=await readFile(path.join(process.cwd(),'.rw-local-poster-preview',id+'.webp'))
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, noimageindex'}})
 }catch{return new Response(null,{status:404})}
}
