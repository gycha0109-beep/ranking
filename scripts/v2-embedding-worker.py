"""Bounded, one-shot V2 embedding worker. Only public approved text comes from DB RPCs.
Use explicit environment config; no hosted service is enabled by this script.
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from benchmark_v2_models import E5_MODELS, encode, load_model

DEFAULT_MODEL="e5-ko-v2"

class RPCError(Exception):
    pass

def vector_literal(values):
    if len(values)!=384 or any(not math.isfinite(float(v)) for v in values):
        raise ValueError("invalid embedding")
    if not any(float(v)!=0 for v in values):
        raise ValueError("zero embedding")
    return "["+",".join(format(float(v),".9g") for v in values)+"]"

class HTTPRPC:
    def __init__(self):
        url=os.environ["RW_V2_SUPABASE_URL"].rstrip("/")
        parsed=urllib.parse.urlsplit(url)
        if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("","/"):
            raise ValueError("invalid Supabase URL")
        if parsed.scheme!="https" and not (parsed.scheme=="http" and parsed.hostname in ("localhost","127.0.0.1","::1")):
            raise ValueError("HTTPS or local loopback required")
        self.url=url
        self.key=os.environ["RW_V2_SERVICE_ROLE_KEY"]
        if not self.key:raise ValueError("missing worker key")
        # Never follow a redirect carrying privileged credentials.
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*args,**kwargs):
                return None
        self.opener=urllib.request.build_opener(NoRedirect())
    def call(self,name,args):
        request=urllib.request.Request(self.url+"/rest/v1/rpc/"+name,
            data=json.dumps(args).encode("utf-8"),
            headers={"Content-Type":"application/json","apikey":self.key,"Authorization":"Bearer "+self.key},method="POST")
        try:
            with self.opener.open(request,timeout=20) as response:
                body=response.read(2_000_001)
                if len(body)>2_000_000:raise RPCError("rpc_response_limit")
                return json.loads(body)
        except urllib.error.HTTPError as error:
            raise RPCError("rpc_http_"+str(error.code)) from None
        except (OSError,ValueError):
            raise RPCError("rpc_transport_error") from None

class FixtureRPC:
    """Local-only transport for the disposable full-schema verification runner."""
    def __init__(self,container):
        if not re.fullmatch(r"supabase_db_rankingwiki-v2-replay-[0-9a-f]{10}",container):
            raise ValueError("not a generated replay fixture container")
        self.container=container
        info=json.loads(subprocess.check_output(["docker","inspect",container],text=True))[0]
        if info["Name"]!="/"+container or not info["State"]["Running"]:
            raise ValueError("fixture not running")
        # No generic SQL or identifiers from the job are interpolated.
    def call(self,name,args):
        allowed={
          "v2_reconcile_semantic_jobs": [("p_model","text"),("p_limit","integer")],
          "v2_claim_semantic_job": [("p_model","text")],
          "v2_complete_semantic_job": [("p_id","uuid"),("p_lease","uuid"),("p_embedding","extensions.vector"),("p_query_embedding","extensions.vector")],
          "v2_fail_semantic_job": [("p_id","uuid"),("p_lease","uuid"),("p_code","text")],
        }
        spec=allowed[name]
        def quote(value,kind):
            return "'"+str(value).replace("'","''")+"'::"+kind
        sql="SET ROLE service_role; SELECT coalesce(to_jsonb(public."+name+"("+",".join(quote(args[k],t) for k,t in spec)+"))::text,'null');"
        result=subprocess.run(["docker","exec","-i",self.container,"psql","-U","postgres","-d","postgres","-Atq","-v","ON_ERROR_STOP=1"],input=sql,encoding="utf-8",capture_output=True,timeout=30)
        if result.returncode!=0:raise RPCError("fixture_rpc_failed")
        return json.loads(result.stdout.strip())

def process(rpc,alias,limit):
    name,revision=E5_MODELS[alias]
    key=name+"@"+revision
    model,tokenizer,torch=load_model(alias,local_only=True)
    queued=rpc.call("v2_reconcile_semantic_jobs",{"p_model":key,"p_limit":limit})
    stats={"queued":queued,"completed":0,"stale":0,"failed":0}
    for _ in range(limit):
        job=rpc.call("v2_claim_semantic_job",{"p_model":key})
        if job is None:break
        identity={"p_id":job["id"],"p_lease":job["lease_token"]}
        try:
            if job["model_key"]!=key or not isinstance(job["text"],str) or len(job["text"])>2500:
                raise ValueError("invalid job")
            passage=encode(model,tokenizer,[job["text"]],"passage: ",torch)[0].tolist()
            query=encode(model,tokenizer,[job["text"]],"query: ",torch)[0].tolist()
            accepted=rpc.call("v2_complete_semantic_job",{**identity,"p_embedding":vector_literal(passage),"p_query_embedding":vector_literal(query)})
            stats["completed" if accepted else "stale"]+=1
        except Exception:
            # Do not log user text or exception bodies.
            stats["failed"]+=1
            rpc.call("v2_fail_semantic_job",{**identity,"p_code":"embedding_worker_failure"})
    return stats

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--model",choices=E5_MODELS,default=DEFAULT_MODEL)
    parser.add_argument("--limit",type=int,default=20)
    parser.add_argument("--fixture-container")
    a=parser.parse_args()
    if not 1<=a.limit<=100:parser.error("limit must be 1..100")
    if a.fixture_container:
        rpc=FixtureRPC(a.fixture_container)
    else:
        if os.environ.get("RW_V2_EMBEDDING_WORKER_ENABLED")!="1":parser.error("worker is disabled")
        rpc=HTTPRPC()
    try:
        stats=process(rpc,a.model,a.limit)
        print(json.dumps({"model":a.model,**stats}),flush=True)
        return int(stats["failed"]>0)
    except (RPCError,ValueError,KeyError,OSError,RuntimeError) as error:
        print("worker failed: "+type(error).__name__,file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
