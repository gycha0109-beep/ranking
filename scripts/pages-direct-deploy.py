import os,sys,json,pathlib,gzip,subprocess,requests,shutil
project='rankingwiki';base='https://api.cloudflare.com/client/v4'; account=os.environ['CLOUDFLARE_ACCOUNT_ID']; token=os.environ['CLOUDFLARE_PAGES_API_TOKEN']; branch=sys.argv[1] if len(sys.argv)>1 else 'main'
assert branch=='main','production deployment requires the reviewed main branch'
root=pathlib.Path('.cloudflare/output/v1/workers/default'); assets=root/'assets'; snapshots=assets/'__rw_snapshots'
(assets/'v2').mkdir(exist_ok=True)
shutil.copyfile('src/app/v2/icon.svg', assets/'v2/icon.svg')
shutil.copyfile('src/app/favicon.ico', assets/'favicon.ico')
assert len(list(snapshots.glob('rw*.snapshot')))==600 and len(list(snapshots.glob('rw*.png')))==600
headers={'Authorization':'Bearer '+token}; project_api=f'{base}/accounts/{account}/pages/projects/{project}'
response=requests.get(project_api+'/upload-token',headers=headers,timeout=30);response.raise_for_status();jwt=response.json()['result']['jwt']
subprocess.run([sys.executable,'scripts/pages-direct-assets.py',str(assets),'all'],input=jwt+'\n',text=True,check=True)
subprocess.run([sys.executable,'scripts/pages-prepare-bundle.py',str(root/'bundle'),'pages-worker.bundle.gz'],check=True)
manifest=pathlib.Path('pages-asset-manifest-all.json').read_text();bundle=gzip.decompress(pathlib.Path('pages-worker.bundle.gz').read_bytes()); sha=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
routes=json.dumps({'version':1,'include':['/*'],'exclude':['/_next/static/*','/v2-content/*','/v2-search/*','/rankingwiki-v2-mark.svg','/favicon.ico','/rankingwiki-og.jpg','/v2/icon.svg']})
files={'_worker.bundle':('_worker.bundle',bundle,'multipart/form-data; boundary=rw-pages-bundle-20261226'),'_routes.json':('_routes.json',routes,'application/json'),'_headers':('_headers','/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n','text/plain')}
r=requests.post(project_api+'/deployments',headers=headers,data={'branch':branch,'manifest':manifest,'commit_hash':sha,'commit_message':'RankingWiki Pages publication'},files=files,timeout=180);r.raise_for_status(); result=r.json();assert result['success'];print('Deployment:',result['result']['url'])
