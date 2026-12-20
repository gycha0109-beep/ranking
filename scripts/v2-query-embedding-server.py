"""Opt-in loopback-only query inference. No search text is retained or sent externally."""
import hmac
import json
import os
from http.server import HTTPServer, BaseHTTPRequestHandler
from benchmark_v2_models import E5_MODELS, load_model, encode

ALIAS="e5-ko-v2"
def main():
    if os.environ.get("RW_V2_QUERY_SERVER_ENABLED")!="1":
        raise SystemExit("query server disabled")
    token=os.environ.get("RW_V2_QUERY_TOKEN","")
    if len(token)<32 or len(token)>256 or not token.isascii():
        raise SystemExit("invalid query server token")
    model,tok,torch=load_model(ALIAS,local_only=True)
    name,revision=E5_MODELS[ALIAS]
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(5)
        def log_message(self,*args):pass
        def reply(self,status,data):
            body=json.dumps(data,separators=(",",":")).encode()
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def do_POST(self):
            if self.path!="/embed":return self.reply(404,{"error":"not_found"})
            supplied=self.headers.get("Authorization","").encode("utf-8")
            if not hmac.compare_digest(supplied,("Bearer "+token).encode()):return self.reply(403,{"error":"denied"})
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 1<=n<=4096 or self.headers.get_content_type()!="application/json":raise ValueError()
                q=json.loads(self.rfile.read(n))
                if not isinstance(q,dict) or set(q)!={"query"} or not isinstance(q["query"],str) or not 1<=len(q["query"].strip())<=200:raise ValueError()
            except (ValueError,UnicodeError,TimeoutError):
                return self.reply(422,{"error":"invalid_query"})
            try:
                vector=encode(model,tok,[q["query"].strip()],"query: ",torch)[0].tolist()
                self.reply(200,{"model":name+"@"+revision,"embedding":vector})
            except Exception:
                self.reply(503,{"error":"inference_unavailable"})
    class LocalServer(HTTPServer):
        def handle_error(self,*args):pass
    with LocalServer(("127.0.0.1",8767),Handler) as server:
        print("query encoder ready on loopback",flush=True)
        server.serve_forever()
if __name__=="__main__":main()
