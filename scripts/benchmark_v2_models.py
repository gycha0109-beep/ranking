"""Pinned local multilingual E5 embedding implementation; no remote code execution."""
import os
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY","1")
os.environ.setdefault("HF_HUB_DISABLE_XET","1")
os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT","60")

E5_MODELS={
    "e5-small":("intfloat/multilingual-e5-small","614241f622f53c4eeff9890bdc4f31cfecc418b3"),
    "e5-ko-v2":("dragonkue/multilingual-e5-small-ko-v2","fcfc26bf355882620c48df58be112275bd756f50"),
}

def load_model(alias,local_only):
    import torch
    from transformers import AutoModel,AutoTokenizer
    torch.set_num_threads(min(6,torch.get_num_threads()))
    name,rev=E5_MODELS[alias]
    tokenizer=AutoTokenizer.from_pretrained(name,revision=rev,trust_remote_code=False,local_files_only=local_only)
    model=AutoModel.from_pretrained(name,revision=rev,trust_remote_code=False,use_safetensors=True,local_files_only=local_only).eval()
    return model,tokenizer,torch

def encode(model,tokenizer,values,prefix,torch):
    if prefix not in ("query: ","passage: "):raise ValueError("invalid embedding role")
    chunks=[]
    for i in range(0,len(values),16):
        batch=tokenizer([prefix+x for x in values[i:i+16]],padding=True,truncation=True,max_length=512,return_tensors="pt")
        with torch.inference_mode():
            h=model(**batch).last_hidden_state
            mask=batch["attention_mask"].unsqueeze(-1)
            pooled=(h*mask).sum(1)/mask.sum(1).clamp_min(1)
            chunks.append(torch.nn.functional.normalize(pooled,p=2,dim=1))
    output=torch.cat(chunks,dim=0)
    if output.shape!=(len(values),384) or not torch.isfinite(output).all():raise ValueError("invalid vectors")
    return output
