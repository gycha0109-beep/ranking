type AuthAction='signin'|'signup'|'signout'
type AuthResult={ok:boolean;error?:string;message?:string}
export async function submitCloudflareAuth(action:AuthAction,formData?:FormData):Promise<AuthResult>{
  const response=await fetch('/api/v2/auth/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(formData?Object.fromEntries(formData):{})})
  if(!response.ok)throw Error('요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  const result:unknown=await response.json()
  if(!result||typeof result!=='object'||typeof (result as AuthResult).ok!=='boolean')throw Error('요청 응답을 확인할 수 없습니다.')
  return result as AuthResult
}
