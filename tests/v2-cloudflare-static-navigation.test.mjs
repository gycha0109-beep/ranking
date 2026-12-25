import assert from 'node:assert/strict'
import {isStaticDocumentHref} from '../src/lib/v2/static-document-navigation.mjs'
for(const href of ['/','/login','/v2','/v2/starter','/advertising-privacy','/v2/starter/rw001','/v2/starter/rw600'])assert.equal(isStaticDocumentHref(href),true,href)
for(const href of ['//evil.example','https://evil.example','/login?next=/v2/mine','/?q=example','/v2/starter?search=x','/v2/starter/RW001','/v2/starter/rw001/','/v2/create','/v2/mine','/api/v2/posts','javascript:alert(1)',{pathname:'/'}])assert.equal(isStaticDocumentHref(href),false,String(href))
console.log('PASS public static navigation allowlist, query, direct auth and private route exclusions')
