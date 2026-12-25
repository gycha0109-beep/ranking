import assert from 'node:assert/strict'
import {isStaticDocumentHref} from '../src/lib/v2/static-document-navigation.mjs'
for(const href of ['/','/login','/v2','/v2/starter','/advertising-privacy','/v2/starter/rw001','/v2/starter/rw600','/login?next=/v2/mine','/login?next=%2Fv2%2Fcreate-starter%2Frw001'])assert.equal(isStaticDocumentHref(href),true,href)
for(const href of ['//evil.example','https://evil.example','/login?next=//evil.example','/login?next=/v2/mine&error=not_authorized','/?q=example','/v2/starter?search=x','/v2/starter/RW001','/v2/starter/rw001/','/v2/create','/v2/mine','/api/v2/posts','javascript:alert(1)',{pathname:'/'}])assert.equal(isStaticDocumentHref(href),false,String(href))
for(const path of ['/v2/mine','/v2/create','/v2/discover','/v2/saved','/v2/recommended','/v2/following','/v2/taste','/v2/notifications'])assert.equal(isStaticDocumentHref(path,true),true,path)
for(const path of ['/v2/review','/v2/edit/a','/v2/profile/a','/v2/post/a/b','/admin','/me'])assert.equal(isStaticDocumentHref(path,true),false,path)
console.log('PASS public static navigation allowlist, query, direct auth and private route exclusions')
