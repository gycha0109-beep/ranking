"""Validate a generated 50-topic pack without contacting sites or posting."""
import csv
import json
import subprocess
import sys
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from PIL import Image
import generate as g

out=Path(sys.argv[1]).resolve()
m=json.loads((out/'manifest.json').read_text('utf8'))
assert len(m)==50 and len({x['canonical'] for x in m})==50
assert all(x['state']=='DRAFT_DO_NOT_PUBLISH' for x in m)
with (out/'schedule.csv').open(encoding='utf-8-sig',newline='') as f: rows=list(csv.DictReader(f))
assert len(rows)==len({x['콘텐츠'] for x in rows})==50
assert len({x['일차(KST)'] for x in rows})==30
assert Counter(x['채널'] for x in rows)==Counter({g.TITLES[p]:n for p,n in g.COUNTS.items()})
assert all(x['게시 상태']=='승인 전 게시 금지' and parse_qs(urlsplit(x['링크']).query)['utm_content']==[x['콘텐츠'].lower()] for x in rows)
def verify(x):
    d=out/'topics'/x['id']
    assert len(list(d.glob('*.txt')))==7
    for p in ('threads.txt','instagram.txt','youtube-shorts.txt','tiktok.txt','naver-blog.txt','community.txt'):
        txt=(d/p).read_text('utf8')
        assert urlsplit(x['canonical']).path in txt and '랭킹' in txt, (x['id'],p)
    assert (d/'index.html').exists()
    assert len(list(d.glob('*.jpg')))==3
    for p in d.glob('*.jpg'):
        with Image.open(p) as i: assert i.size==(1080,1350) and i.mode=='RGB'
    v=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height,codec_name,duration,r_frame_rate','-of','json',str(d/'vertical.mp4')],text=True))['streams'][0]
    assert [v[k] for k in ('codec_name','width','height','r_frame_rate')]==['h264',720,1280,'30/1']
    assert float(v['duration'])==12, v
with ThreadPoolExecutor(5) as pool: list(pool.map(verify,m))
if len(sys.argv)>2:
    archive=Path(sys.argv[2]).resolve()
    with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for f in sorted(out.rglob('*')):
            if f.is_file(): z.write(f,f.relative_to(out).as_posix())
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert len(z.namelist())==655, len(z.namelist())
    print(str(archive),archive.stat().st_size)
print('Passed: 50 unique topics, 30 days, 300 channel drafts, 150 cards, 50 H.264 videos')
