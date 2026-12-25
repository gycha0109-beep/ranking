import { PostgrestClient } from '@supabase/postgrest-js'

export function createPublicRpcClient() {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  const url = new URL('rest/v1', new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/?$/, '/')))
  return new PostgrestClient(url.href, {
    schema: 'public',
    headers: { apikey: key, Authorization: 'Bearer ' + key },
  })
}

