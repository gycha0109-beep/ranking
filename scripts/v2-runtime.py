"""Bounded independent scheduler for ranking and local embedding workers.
Production is disabled unless explicitly approved and configured. Never sends content to an external model.
"""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import signal
import sys
import threading
import time

ROOT = Path(__file__).resolve().parent
helpers = runpy.run_path(str(ROOT / "v2-worker-cycle.py"))
step, exclusive = helpers["step"], helpers["exclusive"]
HOSTED = "https://yjdubukqkcvkymabskzd.supabase.co"
LOCAL = {"http://127.0.0.1:55421", "http://127.0.0.1:54321", "http://127.0.0.1:8000"}
ROLES = {
    "embedding": (("queued", "completed", "stale", "failed"), 180, 60),
    "topic": (("pending", "completed", "stale", "failed"), 120, 30),
}

def configuration(fixture, once):
    env = os.environ.copy()
    for key in ("GOOGLE_AI_API_KEY", "GEMINI_API_KEY", "RW_V2_GEMINI_KEY",
                "SUPABASE_SERVICE_ROLE_KEY", "RW_V2_SERVICE_ROLE_KEY", "RW_V2_QUERY_TOKEN"):
        env.pop(key, None)
    env["RW_V2_EXTERNAL_EXTRACTION_ENABLED"] = "0"
    env["HF_HUB_OFFLINE"] = "1"
    env["TRANSFORMERS_OFFLINE"] = "1"
    env["PYTHONUTF8"] = "1"
    if fixture:
        if not once or not re.fullmatch(r"supabase_db_rankingwiki-v2-replay-[a-f0-9]{10}", fixture):
            raise ValueError("one-shot disposable fixture required")
        return fixture, ["--fixture-container", fixture], env
    if env.get("RW_V2_RUNTIME_ENABLED") != "1":
        raise ValueError("runtime disabled")
    url = env.get("RW_V2_SUPABASE_URL", "").rstrip("/")
    if url == HOSTED:
        if env.get("RW_V2_HOSTED_WORKER_APPROVED") != "1" or once:
            raise ValueError("hosted activation not approved")
    elif url in LOCAL:
        if env.get("RW_V2_LOCAL_RUNTIME_TEST") != "1":
            raise ValueError("local runtime test not approved")
    else:
        raise ValueError("unknown target")
    key_file = Path(env.get("RW_V2_SERVICE_ROLE_KEY_FILE", "/run/secrets/rw_service_key"))
    key = key_file.read_text(encoding="utf-8").strip()
    if not 20 <= len(key) <= 4096 or any(c.isspace() for c in key):
        raise ValueError("invalid worker credential")
    env["RW_V2_SERVICE_ROLE_KEY"] = key
    env["RW_V2_SUPABASE_URL"] = url
    env["RW_V2_EMBEDDING_WORKER_ENABLED"] = "1"
    env["RW_V2_TOPIC_WORKER_ENABLED"] = "1"
    return url, [], env

def record(path, result):
    value = {**result, "checked_at": int(time.time())}
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value), encoding="utf-8")
    tmp.replace(path)
    print(json.dumps(value), flush=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--role", choices=ROLES, required=True)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--fixture-container")
    parser.add_argument("--health", action="store_true")
    args = parser.parse_args()
    path = Path(os.environ.get("RW_V2_RUNTIME_STATE_DIR", "/tmp" if os.name != "nt" else os.environ["TEMP"])) / ("rw-v2-" + args.role + ".json")
    fields, timeout, interval = ROLES[args.role]
    if args.health:
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
            return int(value["state"] != "ok" or not 0 <= time.time() - value["checked_at"] <= timeout + interval + 30)
        except (OSError, ValueError, KeyError, TypeError):
            return 1
    try:
        scope, target, env = configuration(args.fixture_container, args.once)
    except (OSError, ValueError):
        print("runtime configuration rejected", file=sys.stderr)
        return 2
    command = ([sys.executable, str(ROOT / "v2-embedding-worker.py"), "--limit", "20"]
               if args.role == "embedding" else ["node", str(ROOT / "v2-topic-worker.mjs")]) + target
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    failures = 0
    # Single supervisor per target/role on a host; DB leases and snapshot compare-and-set
    # are still required for cross-host concurrency. Compose is single-replica by design.
    with exclusive("runtime:" + scope + ":" + args.role) as locked:
        if not locked:
            print('{"state":"busy"}', flush=True)
            return 1
        while not stop.is_set():
            result = step(command, fields, timeout, env)
            ok = result.pop("ok")
            record(path, {"role": args.role, "state": "ok" if ok else "degraded", **result})
            if args.once:
                return 0 if ok else 1
            failures = 0 if ok else min(failures + 1, 4)
            stop.wait(interval if ok else min(300, interval * (2 ** failures)))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
