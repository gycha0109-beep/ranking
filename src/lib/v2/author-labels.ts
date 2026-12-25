import {decorateAuthorLabelsWith} from './author-labels-shared'

export function decorateAuthorLabels(data:unknown):Promise<unknown>{
 return decorateAuthorLabelsWith(data,async handles=>{
  const {createAdminClient}=await import('@/lib/supabase/admin')
  const admin=createAdminClient()
  const {data:result,error}=await admin.rpc('v2_author_labels',{p_handles:handles}).abortSignal(AbortSignal.timeout(1800))
  return error?null:result
 })
}
