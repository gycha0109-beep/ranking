import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {captureShellRoutes,shellConfig,shellTarget} from '../src/lib/v2/cloudflare-shell-snapshot.mjs'
import {memberShellRoutes,isStaticDocumentHref} from '../src/lib/v2/static-document-navigation.mjs'
const profile=readFileSync(new URL('../scripts/build-cloudflare-main.mjs',import.meta.url),'utf8')
assert.match(profile,/RW_CF_MEMBER_SHELL_SNAPSHOTS:'0'/)
assert.match(profile,/RW_CF_SHELL_SNAPSHOTS:'1'/)
assert.match(profile,/RW_CF_ARTICLE_SNAPSHOTS:'1'/)
const env={RW_DEPLOYMENT_ENV:'production',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_CF_SHELL_SNAPSHOTS:'1',RW_CF_MEMBER_SHELL_SNAPSHOTS:'0',RW_CF_FAST_AUTH:'1',RW_V2_ONLY:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',NEXT_PUBLIC_SITE_URL:'https://rankingwiki.example.test',NEXT_PUBLIC_SUPABASE_URL:'https://db.example.test',ASSETS:{}}
const routes=captureShellRoutes(shellConfig(env))
for(const path of Object.keys(memberShellRoutes)){
 assert.equal(Object.hasOwn(routes,path),false,path)
 assert.equal(isStaticDocumentHref(path,false),false,path)
 assert.equal(shellTarget(new Request(env.NEXT_PUBLIC_SITE_URL+path),env),null,path)
}
for(const path of ['/','/v2','/v2/starter','/login'])assert.ok(shellTarget(new Request(env.NEXT_PUBLIC_SITE_URL+path),env),path)
console.log('PASS release excludes eight broken member shells; anonymous public captures remain enabled.')
