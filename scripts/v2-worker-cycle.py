"""One bounded local worker cycle; suitable for an explicit external scheduler.
No hosted target, external AI extraction, or automatic topic approval is permitted.
"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parent
LOCAL_URLS={"http://127.0.0.1:55421","http://127.0.0.1:54321"}

@contextlib.contextmanager
def exclusive(scope):
    filename="rankingwiki-v2-cycle-"+hashlib.sha256(scope.encode()).hexdigest()[:24]+".lock"
    with open(Path(tempfile.gettempdir())/filename,"a+b") as f:
        if not f.tell():f.write(b"0");f.flush()
        f.seek(0)
        if os.name=="nt":
            import msvcrt
            try:msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
            except OSError:yield False;return
            try:yield True
            finally:
                f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
        else:
            import fcntl
            try:fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:yield False;return
            try:yield True
            finally:fcntl.flock(f.fileno(),fcntl.LOCK_UN)

def step(command,fields,timeout,env):
    try:
        p=subprocess.run(command,cwd=ROOT.parent,env=env,capture_output=True,encoding="utf-8",timeout=timeout,check=False)
        rows=[json.loads(line) for line in p.stdout.splitlines() if line.startswith("{")]
        if len(rows)!=1 or not isinstance(rows[0],dict):raise ValueError()
        stats={k:rows[0][k] for k in fields}
        if any(type(v) is not int or v<0 for v in stats.values()):raise ValueError()
        return {"ok":p.returncode==0 and stats.get("failed",0)==0,**stats}
    except (ValueError,KeyError,OSError,subprocess.TimeoutExpired,UnicodeError):
        return {"ok":False,"error":"worker_unavailable"}

def main():
    a=argparse.ArgumentParser()
    a.add_argument("--fixture-container")
    a.add_argument("--limit",type=int,default=20)
    args=a.parse_args()
    if not 1<=args.limit<=100:a.error("limit must be 1..100")
    env=os.environ.copy()
    if args.fixture_container:
        scope=args.fixture_container
        if not re.fullmatch(r"supabase_db_rankingwiki-v2-replay-[a-f0-9]{10}",scope):a.error("disposable fixture required")
        # Each worker separately verifies Docker identity. Never pass hosted keys to fixture workers.
        for k in ("GOOGLE_AI_API_KEY","GEMINI_API_KEY","RW_V2_GEMINI_KEY","RW_V2_SERVICE_ROLE_KEY","SUPABASE_SERVICE_ROLE_KEY"):
            env.pop(k,None)
        target=["--fixture-container",scope]
    else:
        scope=env.get("RW_V2_SUPABASE_URL","").rstrip("/")
        if env.get("RW_V2_CYCLE_ENABLED")!="1" or scope not in LOCAL_URLS:a.error("explicit local cycle opt-in required")
        if env.get("RW_V2_EMBEDDING_WORKER_ENABLED")!="1" or env.get("RW_V2_TOPIC_WORKER_ENABLED")!="1":a.error("both local worker gates required")
        target=[]
    with exclusive(scope) as locked:
        if not locked:print('{"state":"busy"}');return 0
        embedding=step([sys.executable,str(ROOT/"v2-embedding-worker.py"),"--limit",str(args.limit),*target],("queued","completed","stale","failed"),180,env)
        # Aggregate is independent of retrieval. One failure must not suppress a valid other job.
        topics=step(["node",str(ROOT/"v2-topic-worker.mjs"),*target],("pending","completed","stale","failed"),120,env)
        ok=embedding["ok"] and topics["ok"]
        print(json.dumps({"state":"ok" if ok else "degraded","embedding":embedding,"topics":topics,"external_extraction":False,"automatic_approval":False}),flush=True)
        return 0 if ok else 1
if __name__=="__main__":raise SystemExit(main())
