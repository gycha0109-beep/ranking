type SessionEnv={NEXT_PUBLIC_SUPABASE_URL?:string;NEXT_PUBLIC_SUPABASE_ANON_KEY?:string}

// Same Supabase SSR client as the framework, with request-scoped cookie storage.
// No browser token from an arbitrary header is used as identity. Call getUser()
// before authorized RPCs, and apply cookies to the actual response.
export async function createCloudflareSession(request:Request,env:SessionEnv,read:typeof fetch=fetch) {
  const {createServerClient,parseCookieHeader,serializeCookieHeader}=await import('@supabase/ssr')
  if(!env.NEXT_PUBLIC_SUPABASE_URL||!env.NEXT_PUBLIC_SUPABASE_ANON_KEY)throw new Error('Supabase session configuration missing')
  const cookieJar=new Map<string,string>()
  for(const {name,value} of parseCookieHeader(request.headers.get('cookie')??''))if(typeof value==='string')cookieJar.set(name,value)
  const serialized=new Map<string,string>()
  const responseHeaders=new Headers()
  const client=createServerClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{
    global:{fetch:read},
    cookies:{
      getAll(){return [...cookieJar].map(([name,value])=>({name,value}))},
      setAll(cookies,headers){
        for(const {name,value,options} of cookies){
          cookieJar.set(name,value)
          serialized.set(JSON.stringify([name,options.path??'',options.domain??'']),serializeCookieHeader(name,value,options))
        }
        for(const [key,value] of Object.entries(headers??{}))responseHeaders.set(key,value)
      }
    }
  })
  function applyCookies(response:Response){
    if(!serialized.size)return response
    const headers=new Headers(response.headers)
    for(const [key,value] of responseHeaders)headers.set(key,value)
    for(const cookie of serialized.values())headers.append('Set-Cookie',cookie)
    headers.set('Cache-Control','private, no-cache, no-store, must-revalidate, max-age=0')
    headers.set('Pragma','no-cache')
    headers.set('Expires','0')
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
  }
  return {client,applyCookies}
}
