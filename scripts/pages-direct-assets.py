import os,sys,json,base64,mimetypes,time,pathlib,concurrent.futures,urllib.request,urllib.error,gzip
import blake3
root=pathlib.Path(sys.argv[1]).resolve()
mode=sys.argv[2] if len(sys.argv)>2 else 'all'
token=sys.stdin.readline().strip()
if not token: raise SystemExit('Missing short-lived Pages upload credential')
api='https://api.cloudflare.com/client/v4/pages/assets/'
headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
def post(endpoint,body):
    data=json.dumps(body,separators=(',',':')).encode()
    for retry in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(api+endpoint,data=data,headers=headers,method='POST'),timeout=90) as r:
                result=json.load(r)
            if not result.get('success'): raise RuntimeError(f'API rejected {endpoint}: {result.get("errors")}')
            return result.get('result')
        except urllib.error.HTTPError as e:
            body=e.read(600).decode(errors='replace')
            if e.code not in (429,500,502,503,504) or retry==3: raise RuntimeError(f'{endpoint}: HTTP {e.code} {body}') from None
            time.sleep(2**retry)
        except urllib.error.URLError as e:
            if retry==3: raise RuntimeError(f'{endpoint}: {type(e.reason).__name__}') from None
            time.sleep(2**retry)
manifest={}; files={}
for f in sorted(root.rglob('*')):
    if not f.is_file():continue
    rel=f.relative_to(root).as_posix()
    if rel in ('_headers','_redirects','_routes.json','.assetsignore') or rel.startswith('.vite/') or rel.endswith('.map'):continue
    if mode=='base' and rel.startswith('__rw_snapshots/'):continue
    raw=f.read_bytes()
    if len(raw)>25*1024*1024:raise RuntimeError('File exceeds 25MiB: '+rel)
    ext=f.suffix[1:]
    h=blake3.blake3(base64.b64encode(raw)+ext.encode()).hexdigest()[:32]
    manifest['/'+rel]=h
    files[h]=f
assert len(manifest)<=20000
pathlib.Path('pages-asset-manifest-'+mode+'.json').write_text(json.dumps(manifest,separators=(',',':')))
print('Manifest',len(manifest),'unique',len(files),flush=True)
missing=[]
keys=list(files)
for i in range(0,len(keys),1000):
    result=post('check-missing',{'hashes':keys[i:i+1000]})
    if not isinstance(result,list):raise RuntimeError('Unexpected check-missing result')
    missing+=result
print('Missing',len(missing),flush=True)
chunks=[]; chunk=[]; size=0
for h in missing:
    f=files[h]; raw=f.read_bytes(); b64=base64.b64encode(raw).decode(); mime=mimetypes.guess_type(f.name)[0] or 'application/octet-stream'
    if f.suffix=='.js':mime='application/javascript'
    item={'key':h,'value':b64,'metadata':{'contentType':mime},'base64':True}
    if chunk and (size+len(b64)>6*1024*1024 or len(chunk)>=40):chunks.append(chunk);chunk=[];size=0
    chunk.append(item);size+=len(b64)
if chunk:chunks.append(chunk)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for i,_ in enumerate(pool.map(lambda c:post('upload',c),chunks),1):
        if i%10==0 or i==len(chunks):print('Uploaded batches',i,'/',len(chunks),flush=True)
for i in range(0,len(keys),1000):post('upsert-hashes',{'hashes':keys[i:i+1000]})
print('Verified uploads',len(keys),flush=True)
