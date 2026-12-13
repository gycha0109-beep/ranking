// Local fixture only. Keep browser and server Supabase URLs identical without routing to the host LAN.
import {createServer,connect} from 'node:net'
import {spawn} from 'node:child_process'
const host=process.env.RW_FIXTURE_KONG
if(!/^supabase_kong_rankingwiki-v2-replay-[a-f0-9]{10}$/.test(host??'')||
 process.env.NEXT_PUBLIC_SUPABASE_URL!=='http://127.0.0.1:55421'||
 process.env.NEXT_PUBLIC_SITE_URL!=='http://127.0.0.1:3047'||
 !process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)throw Error('synthetic Docker fixture required')
const server=createServer(socket=>{
 const upstream=connect(8000,host)
 socket.on('error',()=>upstream.destroy())
 upstream.on('error',()=>socket.destroy())
 socket.on('close',()=>upstream.destroy())
 upstream.on('close',()=>socket.destroy())
 socket.pipe(upstream).pipe(socket)
})
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(55421,'127.0.0.1',resolve)})
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','0.0.0.0','-p','3047'],{stdio:'inherit'})
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>child.kill(signal))
child.on('exit',code=>{server.close();process.exit(code??1)})
child.on('error',()=>process.exit(1))
