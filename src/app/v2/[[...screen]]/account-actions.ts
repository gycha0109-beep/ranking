'use server'
import {createClient} from '@/lib/supabase/server'
import {revalidatePath} from 'next/cache'

// Sign out only the current browser session; do not revoke other devices.
export async function signOutV2(): Promise<{ok:boolean}> {
  if(process.env.RANKINGWIKI_V2_ENABLED!=='1')return {ok:false}
  const supabase=await createClient()
  const {error}=await supabase.auth.signOut({scope:'local'})
  if(error)return {ok:false}
  revalidatePath('/v2','layout')
  return {ok:true}
}
