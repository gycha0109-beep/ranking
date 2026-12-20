"""Frozen synthetic challenge. Retrieval scores are not authority to merge."""
import hashlib,json,math,time
from pathlib import Path
from collections import Counter
from benchmark_v2_models import load_model,encode,E5_MODELS
ROOT=Path(__file__).resolve().parents[1]
PATH=ROOT/"tests/v2/equivalence-challenge-v1.json"
THRESHOLDS=(0.75,0.80,0.85,0.90,0.95,0.98)
def ratio(a,b):return a/b if b else None
def wilson_lower(k,n,z=1.96):
    if not n:return None
    p=k/n
    return (p+z*z/(2*n)-z*math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/(1+z*z/n)
def summarize(rows):
    positives=sum(r["equivalent"] for r in rows)
    table=[]
    for t in THRESHOLDS:
        tp=sum(r["equivalent"] and r["similarity"]>=t for r in rows)
        fp=sum(not r["equivalent"] and r["similarity"]>=t for r in rows)
        table.append({"threshold":t,"tp":tp,"fp":fp,"fn":positives-tp,"tn":len(rows)-positives-fp,
          "precision":ratio(tp,tp+fp),"recall":ratio(tp,positives),"precision_wilson95_lower_descriptive":wilson_lower(tp,tp+fp),
          "false_positive_reasons":dict(Counter(r["reason"] for r in rows if not r["equivalent"] and r["similarity"]>=t))})
    return table
def main():
    raw=PATH.read_bytes()
    fingerprint=hashlib.sha256(raw).hexdigest()
    assert fingerprint==PATH.with_suffix(".sha256").read_text().strip(),"frozen corpus changed"
    data=json.loads(raw)
    groups=data["groups"]
    assert len(groups)==40 and len({g["id"] for g in groups})==40
    assert all(len(g["positive"])==2 and len(g["negative"])==3 for g in groups)
    docs=[]; ids=[]; truths=[]
    for g in groups:
        start=len(docs)
        docs.extend(g["positive"]+[x["text"] for x in g["negative"]])
        ids.extend([g["id"]+"-"+str(i) for i in range(5)])
        truths.append(set(range(start,start+2)))
    started=time.perf_counter()
    m,t,torch=load_model("e5-ko-v2",True)
    q=encode(m,t,[g["query"] for g in groups],"query: ",torch)
    d=encode(m,t,docs,"passage: ",torch)
    scores=(q@d.T).tolist()
    pairs=[]; retrieval=[]
    for i,g in enumerate(groups):
        ordered=sorted(range(len(docs)),key=lambda j:(-scores[i][j],ids[j]))
        positions=[ordered.index(j)+1 for j in truths[i]]
        negative_indices=range(i*5+2,i*5+5)
        retrieval.append({"id":g["id"],"split":g["split"],"first_positive":min(positions),
          "both_in_top5":max(positions)<=5,"hard_negative_beats_best_positive":max(scores[i][j] for j in negative_indices)>max(scores[i][j] for j in truths[i])})
        for j in range(5):
            pairs.append({"id":ids[i*5+j],"split":g["split"],"equivalent":j<2,"reason":"equivalent" if j<2 else g["negative"][j-2]["reason"],"similarity":scores[i][i*5+j]})
    metrics={}
    for split in ("development","challenge","all"):
        rs=[r for r in retrieval if split=="all" or r["split"]==split]
        ps=[p for p in pairs if split=="all" or p["split"]==split]
        metrics[split]={"queries":len(rs),"pairs":len(ps),"recall_at_1":ratio(sum(r["first_positive"]==1 for r in rs),len(rs)),
          "recall_at_5":ratio(sum(r["first_positive"]<=5 for r in rs),len(rs)),
          "both_in_top5":sum(r["both_in_top5"] for r in rs),
          "hard_negative_beats_best_positive":sum(r["hard_negative_beats_best_positive"] for r in rs),"thresholds":summarize(ps)}
    result={"corpus":data["version"],"sha256":fingerprint,"model":"@".join(E5_MODELS["e5-ko-v2"]),"documents":len(docs),
      "provenance":data["provenance"],"metrics":metrics,"pairs":pairs,"retrieval":retrieval,
      "approval_gate":{"authorized":False,"reason":"retrieval-only scores, synthetic author-labeled challenge; no independent validation of complete question extraction or real-user equivalence"},
      "elapsed_seconds":round(time.perf_counter()-started,2)}
    (ROOT/"tests/v2/equivalence-challenge-result.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8",newline="\n")
    print(json.dumps({"metrics":metrics,"approval_gate":result["approval_gate"],"elapsed_seconds":result["elapsed_seconds"]},ensure_ascii=False),flush=True)
if __name__=="__main__":main()
