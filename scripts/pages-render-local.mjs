import {Miniflare} from 'miniflare';
import {readFile,readdir} from 'node:fs/promises';
import {resolve,relative,join} from 'node:path';
import {createServer} from 'node:http';
const base=resolve('.cloudflare/output/v1/workers/default');
const config=JSON.parse(await readFile(join(base,'worker.config.json'),'utf8'));
const root=join(base,'bundle');
async function walk(path){let result=[];for(const e of await readdir(path,{withFileTypes:true})){const p=join(path,e.name);if(e.isDirectory())result.push(...await walk(p));else if(/\.(js|wasm)$/.test(p))result.push(p)}return result}
const paths=await walk(root);const modules=Object.fromEntries(await Promise.all(paths.map(async path=>[relative(root,path).replaceAll('\\','/'),{type:path.endsWith('.wasm')?'wasm':'esm',contents:path.endsWith('.wasm')?new Uint8Array(await readFile(path)):await readFile(path,'utf8')}])));
const bindings=Object.fromEntries(Object.entries(config.env).filter(([k,v])=>v.type==='text').map(([k,v])=>[k,v.value]));
bindings.SUPABASE_SERVICE_ROLE_KEY=bindings.NEXT_PUBLIC_SUPABASE_ANON_KEY;bindings.RW_V2_TOPIC_SCHEDULE_SECRET='0'.repeat(64);
const upstream=new URL(bindings.NEXT_PUBLIC_SUPABASE_URL).origin;
const allow=new Set(['v2_starter_get','v2_starter_search','v2_browse','v2_starter_reference_related','v2_starter_recommendation_count','v2_starter_list_comments','v2_starter_citizen_topic','v2_starter_reader_posts']);
const env={...config.env,SUPABASE_SERVICE_ROLE_KEY:{type:'text',value:bindings.SUPABASE_SERVICE_ROLE_KEY},RW_V2_TOPIC_SCHEDULE_SECRET:{type:'text',value:bindings.RW_V2_TOPIC_SCHEDULE_SECRET},VINEXT_KV_CACHE:{type:'kv',id:'local-rw-pages-cache'}};
const outbound=async req=>{const u=new URL(req.url);const route=u.pathname.split('/').pop();if(u.origin!==upstream||!u.pathname.startsWith('/rest/v1/rpc/')||!allow.has(route)||req.method!=='POST')return new Response('Local capture blocked external path',{status:403});let headers=new Headers(req.headers);headers.delete('host');headers.delete('content-length');headers.set('apikey',bindings.NEXT_PUBLIC_SUPABASE_ANON_KEY);headers.set('authorization','Bearer '+bindings.NEXT_PUBLIC_SUPABASE_ANON_KEY);const r=await fetch(u,{method:'POST',headers,body:await req.arrayBuffer(),redirect:'error'});return new Response(await r.arrayBuffer(),{status:r.status,headers:{'content-type':r.headers.get('content-type')||'application/json'}})};
modules['capture-debug.js']={type:'esm',contents:`import handler from './index.js';export default {async fetch(req,env,ctx){const url=new URL(req.url);if(url.origin!==env.NEXT_PUBLIC_SITE_URL)return new Response('Invalid capture origin',{status:403});const h=new Headers(req.headers);h.set('host',url.host);return handler.fetch(new Request(req,{headers:h}),env,ctx)}}`};
const m=new Miniflare({enableDevRegistry:false,workers:[{config:{...config,env,manifest:{mainModule:'capture-debug.js',modulesRoot:root,modules},assets:{...config.assets,directory:join(base,'assets'),hasUserWorker:true}},dev:{outboundService:{type:'fetcher',handler:outbound}}}]});
if(process.argv.includes('--serve')){
 const server=createServer(async(req,res)=>{try{if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end()}const url=new URL(req.url,bindings.NEXT_PUBLIC_SITE_URL);if(url.origin!==bindings.NEXT_PUBLIC_SITE_URL){res.writeHead(403);return res.end()}const h=new Headers();for(const key of ['accept','accept-language','user-agent'])if(req.headers[key])h.set(key,req.headers[key]);h.set('host',url.host);const r=await m.dispatchFetch(url.href,{method:req.method,headers:h});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch(e){res.writeHead(500);res.end('Local renderer failed: '+e.message)}});
 await m.ready;server.listen(57640,'127.0.0.1',()=>console.log('Local Pages capture renderer ready'));
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{server.close();await m.dispose();process.exit(0)});
}else{try{for(const [path,type]of [['/v2/starter/rw001','text/html'],['/v2/starter-share/rw001','image/png'],['/','text/html'],['/login','text/html'],['/v2/starter','text/html']]){const r=await m.dispatchFetch(bindings.NEXT_PUBLIC_SITE_URL+path,{headers:{Accept:type}});const data=await r.arrayBuffer();console.log(path,r.status,data.byteLength,r.headers.get('content-type'),r.headers.get('x-robots-tag'))}}finally{await m.dispose()}}
