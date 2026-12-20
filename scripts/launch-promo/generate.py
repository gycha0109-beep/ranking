"""Export unpublished RankingWiki launch material from the checked-in public V2 catalog."""
import argparse, csv, html, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from PIL import Image, ImageDraw, ImageFont

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
CATALOG = REPO / 'src/app/v2/[[...screen]]/starter-content.json'
CAMPAIGN = 'rankingwiki_v2_launch'
PALETTES = [
    ('#161D30','#232E49','#A7F2C8'), ('#241B33','#38274E','#F5C3FE'),
    ('#2A1B20','#3E2934','#FFC1A1'), ('#14282C','#213E42','#B9F6EF'),
    ('#28241D','#403728','#FFE493'), ('#181F35','#263455','#BDD4FF'),
]
COUNTS = {'threads':16,'instagram':8,'youtube':8,'tiktok':8,'naver_blog':6,'community':4}
TITLES = {'threads':'Threads','instagram':'인스타그램','youtube':'유튜브 쇼츠','tiktok':'틱톡','naver_blog':'네이버 블로그','community':'커뮤니티'}
SEO_INTENT = {
  'RW513':'차 없이 국내 여행, 기차로 1박 2일', 'RW106':'2인 협동 게임 추천, 둘이 할 게임',
  'RW312':'기차 좌석 추천, 창가와 통로', 'RW115':'농장 게임 추천, 생활 시뮬레이션',
  'RW519':'호텔 예약 체크리스트, 방음과 객실', 'RW429':'면접 준비 방법, 채용 공고 읽는 법',
  'RW257':'무선 이어폰 고르는 법', 'RW103':'스토리 RPG 입문 추천', 'RW385':'월세 집 고르는 기준',
}
BLOG_ANGLE = {
 'RW513':'역에서 숙소까지 첫 이동과, 다음 날 짐을 든 채 마지막으로 돌아오는 길을 따로 생각해보세요. 지도를 열어 두 구간을 먼저 그려보면 사진만 보고 고를 때와 후보가 달라집니다. 부산과 경주를 놓고도 걷기 범위와 숙소 위치를 다르게 잡을 수 있습니다.',
 'RW312':'여행이 시작되는 느낌을 원하면 창밖을 보는 시간이 중요하고, 자주 일어날 일이 있으면 통로가 편할 수 있습니다. 진행 방향까지 중요하다면 언제나 같은 조건이라고 가정하지 말고 실제 예매 화면의 좌석 표시를 확인하세요.',
 'RW519':'사진 속 조명이나 가구보다 내가 잠을 설치는 이유부터 떠올려보세요. 침대가 불편하면 오래 눕기 어렵고, 방음에 민감하면 같은 객실 사진으로는 비교하기 어렵습니다. 예약 전 최근 객실 후기에서 내 기준에 해당하는 말을 직접 찾아보는 순서를 추천합니다.',
 'RW429':'공고를 열고 실제로 맡을 일과 단순한 자격 조건을 다른 색으로 표시해보세요. 맡을 일 하나를 골라 내가 비슷한 일을 했던 상황, 선택, 결과를 적으면 외워 온 답변보다 구체적인 사례를 준비할 수 있습니다.',
 'RW115':'농장 게임을 고를 때는 농사만 많이 하고 싶은지, 마을을 천천히 산책하고 싶은지부터 나눠보세요. 같은 생활 게임이라도 플레이 후 남고 싶은 장면이 다릅니다. 시간을 재촉받기 싫은 날에 켤 게임과 목표를 세우고 싶은 날에 켤 게임을 따로 놓아볼 수도 있습니다.',
 'RW103':'이야기 때문에 오래 붙잡고 싶은 RPG를 고를 때, 처음 한 저녁에 익혀야 할 조작과 끝까지 보고 싶은 등장인물을 따로 비교해보세요. 반전이나 결말을 이야기하지 않고도 친구에게 추천할 이유가 하나 나온다면 첫 후보로 충분합니다.',
}
COMMUNITIES = {
  '게임':('게임 카페의 추천·잡담 게시판','친구랑 둘이 한 저녁에 즐기기 좋았던 게임이 있었나요?'),
  '전자기기':('전자기기 커뮤니티의 사용기·자유 게시판','스펙보다 매일 쓰게 만드는 기준을 사례로 듣고 싶습니다.'),
  '여행·지리':('국내 여행 카페의 여행 팁 게시판','역에서 내려 바로 돌아다니기 편했던 동네를 듣고 싶습니다.'),
  '음식':('음식 취향 커뮤니티의 자유 게시판','한 그릇만 정해야 할 때 뭘 먼저 고르는지 궁금합니다.'),
}
CATEGORY_RUBRIC = {
 '영화':'작품명 검색과 스포일러 없는 취향 공유','드라마':'주말 정주행 검색과 완주 경험','음악':'추천곡 탐색과 개인 플레이리스트 공유',
 '게임':'입문·협동 검색과 경험 공유','애니메이션':'작품명 검색과 세대별 취향 차이','예능·연예':'짧게 볼 콘텐츠 탐색과 취향 공유',
 '음식':'일상 메뉴 선택과 쉬운 참여','외식·프랜차이즈':'브랜드 검색과 주문 취향','식품·간식':'제품명 검색과 추억 공유',
 '전자기기':'구매 기준 검색과 실제 사용 경험','AI·소프트웨어':'기능 비교와 개인 작업 습관','여행·지리':'여행지·숙소 검색과 경험 공유',
 '교통':'기차·좌석 탐색과 여행 경험 공유','주거':'주거 조건 검색과 우선순위','직업':'면접·업무 기준 검색과 경험 공유',
 '경제·소비':'소비 기준 공유와 참여','취미·일상·유머':'한 줄 참여와 친구 공유',
}
def add_link(origin, item, channel):
    medium = {'threads':'social','instagram':'social','youtube':'video','tiktok':'video','naver_blog':'blog','community':'community'}[channel]
    return origin + item['path'] + '?' + urlencode(dict(utm_source=channel,utm_medium=medium,utm_campaign=CAMPAIGN,utm_content=item['id'].lower()))
def wt(path, text):
    path.write_text(text.rstrip()+chr(10),encoding='utf8')
def csv_file(path, lines):
    with path.open('w',encoding='utf-8-sig',newline='') as f: csv.writer(f).writerows(lines)
def catalog(selection):
    rows=json.loads(CATALOG.read_text(encoding='utf8'))
    assert len(rows)==600 and sum(len(r['items']) for r in rows)==3704
    idx={r['id']:r for r in rows}
    pairs=[line.split('|',1) for line in selection.read_text(encoding='utf-8-sig').splitlines() if line.strip() and not line.startswith('#')]
    if not pairs or len({p[0] for p in pairs})!=len(pairs): raise ValueError('empty or duplicate selection')
    for mid,hook in pairs:
        r=idx[mid]
        yield dict(r,hook=hook,path='/v2/starter/'+mid.lower())
def fit(draw, text, width, size, file, max_lines, min_size=19):
    while size>=min_size:
        font=ImageFont.truetype(file,size)
        lines=[]
        for p in text.split('\n'):
            line=''
            for word in p.split():
                candidate=(line+' '+word).strip()
                if draw.textlength(candidate,font=font)<=width:
                    line=candidate
                else:
                    if line: lines.append(line)
                    line=''
                    for c in word:
                        if draw.textlength(line+c,font=font)>width:
                            lines.append(line); line=''
                        line+=c
            if line: lines.append(line)
        if len(lines)<=max_lines and all(draw.textlength(l,font=font)<=width for l in lines): return font,lines
        size-=2
    raise ValueError(f'text does not fit: {text}')
def visual(item, origin, slide, format, regular, bold):
    video=format=='video'
    w,h=(1080,1920) if video else (1080,1350)
    margin=104
    start=340 if video else 190
    bg,panel,accent=PALETTES[(sum(map(ord,item['category'])))%len(PALETTES)]
    im=Image.new('RGB',(w,h),bg); d=ImageDraw.Draw(im)
    for coord in range(-h,w,72):
        d.line((coord,0,coord+h,h),fill=panel,width=2)
    top=270 if video else 120
    d.rounded_rectangle((56,top,w-56,h-(295 if video else 94)),radius=54,fill=bg,outline=panel,width=5)
    d.rounded_rectangle((margin,start,w-margin,start+74),radius=20,fill=panel)
    d.text((margin+22,start+15),'랭킹위키  /  '+item['category'],font=ImageFont.truetype(bold,31),fill=accent)
    d.text((w-margin-125,start+17),f'0{slide} / 03',font=ImageFont.truetype(regular,25),fill=accent)
    def block(text, y, size, n, color='#FAFAFF', b=True):
        f,lines=fit(d,text,w-2*margin-42,size,bold if b else regular,n)
        for line in lines:
            d.text((margin+12,y),line,font=f,fill=color)
            y+=f.size+17
        return y
    if slide==1:
        y=block(item['hook'],start+130,79,5)
        block('이 순서, 나는 다르게 놓을 것 같다면?',max(y+70,start+625),39,2,color=accent,b=False)
    elif slide==2:
        block('어떤 후보를 먼저 고를까요?',start+118,56,2)
        for i,x in enumerate(item['items'][:3]):
            y=start+265+i*148
            d.rounded_rectangle((margin,y,w-margin,y+116),radius=25,fill=panel)
            d.ellipse((margin+24,y+44,margin+47,y+67),fill=accent)
            f,lines=fit(d,x['label'],w-2*margin-110,48,bold,2)
            for j,line in enumerate(lines): d.text((margin+67,y+22+j*(f.size+2)),line,font=f,fill='#FAFAFF')
        block('일부 후보만 소개 · 순위나 참여 집계 아님',start+730,32,2,color=accent,b=False)
    else:
        y=block('내 1위는\n내가 정합니다.',start+141,87,3)
        y=block('후보를 보고 나만의 랭킹을 작성해 보세요.',y+71,51,3,color=accent)
        host=urlsplit(origin).netloc
        d.rounded_rectangle((margin,y+65,w-margin,y+217),radius=26,fill=panel)
        for j,line in enumerate([host,item['path']]):
            f,ls=fit(d,line,w-2*margin-70,33,regular,1)
            d.text((margin+27,y+88+j*56),ls[0],font=f,fill='#FAFAFF')
    return im
def write_topic(item, out, origin, ffmpeg, regular, bold, media):
    td=out/'topics'/item['id']; td.mkdir(parents=True,exist_ok=True)
    link=origin+item['path']
    links={p:add_link(origin,item,p) for p in COUNTS}
    ls=[x['label'] for x in item['items']]
    choice=' · '.join(ls[:3]); editor=item['type']=='편집'
    kind={'편집':'랭킹위키 편집 추천','참여':'취향 비교용 후보','객관':'표기된 기준·기간으로 정리한 자료'}[item['type']]
    if editor: lead='편집 순서는 출발점입니다. 내 경험으로 순서를 바꿔 내 랭킹을 만들어보세요.'
    elif item['type']=='객관': lead='원문의 기준과 기간을 확인하고, 나만의 주제는 별도 랭킹으로 만들어 보세요.'
    else: lead='내 1위와 이유를 남겨주세요. 목록에 없는 후보도 내 랭킹에 넣을 수 있어요.'
    hook=item['hook']; title=item['title']
    threads=f"""{hook}

예를 들면 {choice}. 제시 순서는 인기 순위가 아닙니다.
{lead}

주제 열기 → {links['threads']}"""
    instagram=f"""{hook}
카드에 담은 선택지: {choice}
{lead}
프로필의 랭킹위키 링크에서 {item['id']} 주제를 열어보세요.
{links['instagram']}
#랭킹위키 #나만의랭킹"""
    shorts=f"""제목: {hook}
설명: {kind}: {title}
후보를 더 보거나 내 랭킹을 만들려면 채널 프로필의 랭킹위키 링크를 열고 {item['id']}을 찾아주세요.
#Shorts #랭킹위키
프로필 링크에 연결할 주소: {links['youtube']}"""
    tiktok=f"""{hook}
{choice}. 내 1위는?
프로필에 웹사이트 링크가 보이면 랭킹위키에서 {item['id']}을 열어보세요.
#랭킹위키 #내랭킹
프로필 링크에 연결할 주소: {links['tiktok']}"""
    intent=SEO_INTENT.get(item['id'],f"{item['category']} 추천 · {ls[0]} 비교")
    scope=item.get('scope','').strip(); criteria=item.get('criteria','').strip()
    if editor: baseline='아래 목록은 원문에 실린 편집 후보입니다. 소개 순서를 구매 우열이나 인기 순위로 해석할 필요는 없습니다.'
    elif item['type']=='객관': baseline='아래는 원문에 실린 후보입니다. 수치와 순서는 원문에 적힌 기간과 출처를 함께 확인해 주세요.'
    else: baseline='아래는 원문에 실린 선택지 일부입니다. 실제 인기 순위나 투표 결과를 뜻하지 않습니다.'
    opening=BLOG_ANGLE.get(item['id'],'이 질문에 바로 답하기 어렵다면 먼저 자신이 실제로 선택하는 상황을 하나 떠올려 보세요. 언제, 누구와, 무엇을 기대하는지가 달라지면 같은 후보도 순서가 달라집니다.')
    blog=f"""제목: {title}
검색 의도 메모(게시 전 삭제): {intent}

{hook}

{opening}

무엇을 비교했나요?
{scope}
비교 기준: {criteria}

후보부터 비교하기
{baseline}
""" + '\n'.join(f"- {i['label']}: {i['note']}" if i.get('note') else f"- {i['label']}" for i in item['items'][:3]) + f"""

내 기준을 정하는 법
{ls[0]}과 {ls[1]} 중 하나를 꼭 먼저 놓아야 한다면, 기준을 한 문장으로 붙여보세요. 이유가 바로 떠오르는 쪽을 첫 줄에 두고, 떠오르지 않으면 다른 후보부터 시작해도 됩니다.

원문에서 전체 후보 보기 · 내 랭킹 작성하기
{links['naver_blog']}
"""
    target,open_line=COMMUNITIES.get(item['category'],('해당 주제 커뮤니티의 자유·추천 게시판','저마다 기준이 다른 주제라 실제로 어떻게 고르는지 궁금합니다.'))
    if item['id'] in ('RW260','RW106','RW513','RW181'): target,open_line=COMMUNITIES[item['category']]
    community=f"""게시 대상: {target} (홍보·외부 링크 규칙 확인 후 사용)
제목: {hook}

{open_line} 제가 만든 랭킹위키에서 {choice} 등을 놓고 비교해볼 수 있게 했습니다. 이 목록을 기준으로 어느 후보를 1위에 놓을지, 목록에 빠진 게 있다면 그것도 듣고 싶습니다.

링크 허용 게시판에서만 붙이기: {links['community']}
"""
    for name,txt in [('threads.txt',threads),('instagram.txt',instagram),('youtube-shorts.txt',shorts),('tiktok.txt',tiktok),('naver-blog.txt',blog),('community.txt',community)]:
        wt(td/name,txt)
    wt(td/'voiceover-optional.txt',f'00:00 {hook}\n00:04 {choice}. 아직 정해진 순위는 없습니다.\n00:08 랭킹위키에서 {title}을 열고 내 1위를 정해보세요.')
    manifest={'id':item['id'],'origin':origin,'canonical':link,'links':links,'category':item['category'],'title':title,'hook':hook,'format':kind,'candidates':ls,'search_intent':intent,'image_source':'original-typography-no-third-party-material','state':'DRAFT_DO_NOT_PUBLISH'}
    wt(td/'topic.json',json.dumps(manifest,ensure_ascii=False,indent=2))
    if media:
        frames=[]
        for slide in range(1,4):
            visual(item,origin,slide,'card',regular,bold).save(td/f'instagram-{slide:02d}.jpg',quality=89,optimize=True,subsampling=0)
            frames.append(visual(item,origin,slide,'video',regular,bold).resize((720,1280),Image.Resampling.LANCZOS).tobytes())
        cmd=[ffmpeg,'-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','720x1280','-framerate','1/4','-i','-','-an','-vf','fps=30','-t','12',
             '-c:v','libx264','-threads','2','-preset','fast','-crf','22','-pix_fmt','yuv420p','-movflags','+faststart',str(td/'vertical.mp4')]
        subprocess.run(cmd,input=b''.join(frames),check=True)
    return manifest

def schedule(items):
    # First pick the native search/community matches, then cycle formats across the remainder.
    strict={'naver_blog':['RW513','RW312','RW519','RW429','RW115','RW103'],
            'community':['RW260','RW106','RW181','RW257']}
    assigned={i:p for p,ids in strict.items() for i in ids}
    order=['threads','instagram','youtube','tiktok','threads','threads','instagram','youtube','tiktok','threads']
    pending=COUNTS.copy()
    for p in assigned.values(): pending[p]-=1
    k=0
    for item in items:
        if item['id'] in assigned: continue
        for _ in order:
            p=order[k%len(order)]; k+=1
            if pending[p]>0: break
        else: raise ValueError('too many scheduled topics')
        assigned[item['id']]=p; pending[p]-=1
    assert not any(pending.values())
    byday=[]
    n=0
    for day in range(30):
        for at in (['12:20','20:10'] if day%3!=2 else ['20:10']):
            i=items[n]; n+=1; p=assigned[i['id']]
            byday.append((day,at,p,i))
    assert n==50
    return byday

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--origin',required=True,help='Approved launch HTTPS origin only')
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--selection',type=Path,default=HERE/'launch50.tsv')
    ap.add_argument('--font',default=r'C:\Windows\Fonts\malgun.ttf')
    ap.add_argument('--bold-font',default=r'C:\Windows\Fonts\malgunbd.ttf')
    ap.add_argument('--ffmpeg',default='ffmpeg')
    ap.add_argument('--jobs',type=int,default=min(4,os.cpu_count() or 1))
    ap.add_argument('--text-only',action='store_true')
    a=ap.parse_args()
    origin=a.origin.rstrip('/')
    u=urlsplit(origin)
    if u.scheme!='https' or not re.fullmatch(r'[a-zA-Z0-9.-]+',u.netloc) or not u.hostname or '.' not in u.hostname or any((u.path,u.query,u.fragment)):
        ap.error('origin must be an HTTPS hostname, no login, port, path, query or fragment')
    if a.out.exists() and any(a.out.iterdir()): ap.error('--out must be new or empty')
    a.out.mkdir(parents=True,exist_ok=True)
    items=list(catalog(a.selection))
    with ThreadPoolExecutor(max_workers=a.jobs) as pool:
        manifests=list(pool.map(lambda i:write_topic(i,a.out,origin,a.ffmpeg,a.font,a.bold_font,not a.text_only),items))
    fields=['일차(KST)','시각(KST)','채널','콘텐츠','제목','링크','게시 상태','폴더']
    byday=schedule(items) if len(items)==50 else []
    rows=[[f'D+{d:02d}',at,TITLES[p],i['id'],i['title'],add_link(origin,i,p),'승인 전 게시 금지','topics/'+i['id']] for d,at,p,i in byday]
    csv_file(a.out/'schedule.csv',[fields,*rows])
    csv_file(a.out/'selected-topics.csv',[['순서','ID','범주','형식','제목','선정 근거','주소'],*[[
        k,i['id'],i['category'],i['type'],i['title'],CATEGORY_RUBRIC.get(i['category'],'일상 경험으로 참여하고 친구에게 공유하기 쉬운 주제'),origin+i['path']] for k,i in enumerate(items,1)]])
    wt(a.out/'manifest.json',json.dumps(manifests,ensure_ascii=False,indent=2))
    h=html.escape
    table=''.join('<tr>'+''.join(f'<td>{h(v)}</td>' if j not in (5,7) else f'<td><a href="{h(v,quote=True)}">'+('원문' if j==5 else '홍보 초안')+'</a></td>' for j,v in enumerate(row))+'</tr>' for row in rows)
    for i in manifests:
        directory=a.out/'topics'/i['id']
        links=''.join(f'<li><a href="{p.name}">{p.name}</a></li>' for p in sorted(directory.iterdir()) if p.is_file())
        cover='<img width="270" src="instagram-01.jpg" alt="인스타그램 표지">' if not a.text_only else ''
        wt(directory/'index.html',f'<!doctype html><html lang="ko"><meta charset="utf-8"><title>{h(i["title"])}</title><h1>{h(i["title"])}</h1>{cover}<ul>{links}</ul><a href="../../index.html">30일 일정</a></html>')
    table=table.replace('">홍보 초안','/index.html">홍보 초안')
    wt(a.out/'index.html','<!doctype html><html lang="ko"><meta charset="utf-8"><title>랭킹위키 V2 | 30일 출시팩</title><style>body{font:16px system-ui;max-width:1120px;margin:3rem auto;padding:0 1rem}td,th{padding:.7rem;text-align:left;border-bottom:1px solid #ddd}a{color:#3055ab}small{color:#475569}</style><h1>랭킹위키 V2 · 출시 후 30일</h1><p>콘텐츠 50편, 게시 슬롯 50개 · KST · 아직 게시하지 않음</p><p><a href="schedule.csv">일정 CSV</a> · <a href="selected-topics.csv">선정 50편</a> · <a href="README.md">운영 매뉴얼</a></p><table><thead><tr>'+''.join(f'<th>{f}</th>' for f in fields)+'</tr></thead><tbody>'+table+'</tbody></table></html>')
    wt(a.out/'README.md',(HERE/'README.md').read_text(encoding='utf-8-sig'))
    print(f'{len(manifests)} topics; {len(rows)} draft slots; media={not a.text_only}')
if __name__=='__main__': main()
