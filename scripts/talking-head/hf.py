# A small Higgsfield client for the reel: upload, estimate, submit, status, download.
# Credentials come from the API's env file (HIGGSFIELD_CREDENTIALS "id:secret", or KEY_ID +
# KEY_SECRET) and are never printed. `estimate` prices a request before it is sent.
# Usage: python3 hf.py upload <file> | estimate <model> <json> | submit <model> <json>
#        | status <request_id> | wait <request_id> <out.mp4>
import json, os, sys, time, urllib.request

# The API's env file: ENMO_API_ENV, or apps/api/.env in this checkout.
ENV = os.environ.get("ENMO_API_ENV") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../apps/api/.env")
BASE = "https://api.higgsfield.ai"


def credentials():
    values = {}
    for line in open(ENV, encoding="utf-8"):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.rstrip("\n").split("=", 1)
            values[k.strip()] = v.strip().strip('"')
    if values.get("HIGGSFIELD_CREDENTIALS"):
        return values["HIGGSFIELD_CREDENTIALS"]
    return f"{values['HIGGSFIELD_KEY_ID']}:{values['HIGGSFIELD_KEY_SECRET']}"


def call(method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{BASE}/{path}", data=data, method=method)
    req.add_header("Authorization", f"Key {credentials()}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        return {"http_error": e.code, "body": e.read().decode()[:600]}


cmd = sys.argv[1]
if cmd == "upload":
    path = sys.argv[2]
    ctype = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "mp4": "video/mp4", "wav": "audio/wav"}[path.rsplit(".", 1)[1].lower()]
    up = call("POST", "files/generate-upload-url", {"content_type": ctype})
    req = urllib.request.Request(up["upload_url"], data=open(path, "rb").read(), method="PUT")
    for k, v in up.get("upload_headers", {}).items():
        req.add_header(k, v)
    with urllib.request.urlopen(req, timeout=120) as r:
        print(json.dumps({"public_url": up["public_url"], "put_status": r.status}))
elif cmd == "estimate":
    print(json.dumps(call("POST", f"estimate/{sys.argv[2]}", json.loads(sys.argv[3]))))
elif cmd == "submit":
    print(json.dumps(call("POST", sys.argv[2], json.loads(sys.argv[3]))))
elif cmd == "status":
    print(json.dumps(call("GET", f"requests/{sys.argv[2]}/status")))
elif cmd == "wait":
    rid, out = sys.argv[2], sys.argv[3]
    for _ in range(240):
        s = call("GET", f"requests/{rid}/status")
        state = s.get("status")
        if state == "completed":
            url = (s.get("video") or {}).get("url") or (s.get("images") or [{}])[0].get("url")
            urllib.request.urlretrieve(url, out)
            print(json.dumps({"status": state, "saved": out}))
            break
        if state in ("failed", "nsfw", "canceled"):
            print(json.dumps(s))
            break
        time.sleep(10)
