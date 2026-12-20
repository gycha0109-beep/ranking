export const publicHandle=/^[a-z0-9][a-z0-9_-]{2,29}$/
export const safeLabel=(x:unknown):x is string=>typeof x==='string' && x.length>0 && x.length<=80 && !/[<>@\p{Cc}]/u.test(x)

export function displayAuthorName(handle?:string,label?:string){
 return safeLabel(label)?label:handle&&publicHandle.test(handle)&&!/^rw-[0-9a-f]{27}$/.test(handle)?handle:'랭킹위키 회원'
}

