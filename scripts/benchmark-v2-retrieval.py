"""Synthetic retrieval benchmark; no user data, no API charges, no approval authority."""
import argparse
import hashlib
import json
import time
import unicodedata
from pathlib import Path

from benchmark_v2_models import E5_MODELS as MODELS, encode, load_model

def grams(s):
    s = "".join(unicodedata.normalize("NFKC", s).lower().split())
    return set(zip(s,s[1:])) if len(s)>1 else set(s)

def lexical(a,b):
    a,b=grams(a),grams(b)
    return len(a&b)/max(1,len(a|b))

def rank(scores, ids):
    return sorted(range(len(ids)),key=lambda i:(-float(scores[i]),ids[i]))

def metrics(ranks, targets, negatives):
    positions=[r.index(t)+1 for r,t in zip(ranks,targets)]
    return {
        "recall_at_1":sum(p<=1 for p in positions)/len(positions),
        "recall_at_5":sum(p<=5 for p in positions)/len(positions),
        "recall_at_20":sum(p<=20 for p in positions)/len(positions),
        "mrr":sum(1/p for p in positions)/len(positions),
        "same_group_hard_negative_first":sum(any(r.index(n)<r.index(t) for n in ns) for r,t,ns in zip(ranks,targets,negatives))/len(positions),
    }

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--models",nargs="+",choices=list(MODELS),default=list(MODELS))
    p.add_argument("--out",required=True,type=Path)
    p.add_argument("--lexical-only",action="store_true")
    args=p.parse_args()
    data_path=Path(__file__).resolve().parents[1]/"tests/v2/retrieval-smoke.json"
    data=json.loads(data_path.read_text(encoding="utf-8"))
    docs,ids,queries,targets,negatives=[],[],[],[],[]
    for g in data["groups"]:
        start=len(docs)
        docs.extend([g["target"],*g["hardNegatives"]])
        ids.extend([g["id"]+"-"+str(i) for i in range(1+len(g["hardNegatives"]))])
        for q in g["queries"]:
            queries.append(q); targets.append(start); negatives.append(list(range(start+1,len(docs))))
    lex=[rank([lexical(q,d) for d in docs],ids) for q in queries]
    result={"corpus":data["version"],"corpus_sha256":hashlib.sha256(data_path.read_bytes()).hexdigest(),"provenance":data["provenance"],"queries":len(queries),"documents":len(docs),"lexical":metrics(lex,targets,negatives),"models":{}}
    def save():
        args.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    save()
    print("lexical",result["lexical"],flush=True)
    if args.lexical_only:return
    import torch
    import transformers
    result["runtime"]={"torch":torch.__version__,"transformers":transformers.__version__,"device":"cpu"}
    torch.set_num_threads(min(6,torch.get_num_threads()))
    for alias in args.models:
        name,rev=MODELS[alias]
        try:
            print("loading",alias,rev,flush=True)
            t=time.perf_counter()
            model,tokenizer,torch=load_model(alias,local_only=False)
            load=time.perf_counter()-t
            t=time.perf_counter()
            dv=encode(model,tokenizer,docs,"passage: ",torch)
            qv=encode(model,tokenizer,queries,"query: ",torch)
            elapsed=time.perf_counter()-t
            if dv.shape[1]!=384 or not torch.isfinite(dv).all() or not torch.isfinite(qv).all():raise ValueError("invalid vectors")
            scores=(qv@dv.T).tolist()
            ranks=[rank(s,ids) for s in scores]
            hybrids=[]
            for left,right in zip(lex,ranks):
                fused=[0.0]*len(ids)
                for r in (left,right):
                    for i,j in enumerate(r):fused[j]+=1/(61+i)
                hybrids.append(rank(fused,ids))
            result["models"][alias]={"model":name,"revision":rev,"dimensions":384,"load_seconds":round(load,3),"encode_seconds":round(elapsed,3),"dense":metrics(ranks,targets,negatives),"hybrid_rrf":metrics(hybrids,targets,negatives),"status":"ok"}
            print(alias,result["models"][alias],flush=True)
            del model,tokenizer,dv,qv
        except Exception as e:
            result["models"][alias]={"model":name,"revision":rev,"status":"failed","error_type":type(e).__name__}
            print(alias,type(e).__name__,str(e)[:500],flush=True)
        save()
    if any(x["status"]!="ok" for x in result["models"].values()):raise SystemExit(1)

if __name__=="__main__":main()
