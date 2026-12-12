import os, re, time, uuid, threading
from flask import Flask, request, jsonify, render_template, send_from_directory, Response
from werkzeug.utils import secure_filename
import config
import db as dbmod

HERE = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(HERE, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder="static", template_folder="templates")
app.json.sort_keys = False                       # levels ka order sahi rahe
app.jinja_env.policies["json.dumps_kwargs"] = {"sort_keys": False}
app.config["MAX_CONTENT_LENGTH"] = None          # photos/documents: koi size limit nahi
DB = dbmod.get_db()
HEADS = [e.lower() for e in config.HEAD_EMAILS]
PRESENCE = {}                                    # uid -> (time, visible)  (online/offline)
USER_CACHE = {}                                  # uid -> (time, user)  (database ke chakkar kam karne ke liye)


def cached_user(uid):
    c = USER_CACHE.get(uid)
    if c and time.time() - c[0] < 30:
        return c[1]
    u = DB.get("users", uid)
    if u:
        USER_CACHE[uid] = (time.time(), u)
    return u


def forget(uid):
    USER_CACHE.pop(uid, None)


def now_ms():
    return int(time.time() * 1000)


# ---------------------------------------------------------------- auth
def verify_token(tok):
    if config.DEV_FAKE_AUTH and tok.startswith("dev:"):
        _, email, name = tok.split(":", 2)
        return {"uid": "dev_" + re.sub(r"\W", "_", email), "email": email.lower(), "name": name, "picture": ""}
    from firebase_admin import auth
    d = auth.verify_id_token(tok, clock_skew_seconds=30)
    email = (d.get("email") or "").lower()
    return {"uid": d["uid"], "email": email, "name": d.get("name") or email.split("@")[0],
            "picture": d.get("picture", "")}


def _load_user(info):
    u = cached_user(info["uid"])
    is_head = info["email"] in HEADS
    if not u:
        u = {"uid": info["uid"], "email": info["email"], "name": info["name"], "photo": info["picture"],
             "role": "head" if is_head else "parent", "nickname": "", "campus": None, "level": None,
             "adminCampuses": [], "fcmTokens": [], "createdAt": now_ms()}
        DB.set("users", info["uid"], u)
        USER_CACHE[info["uid"]] = (time.time(), u)
        return u
    ch = {}
    if is_head and u.get("role") != "head":
        ch["role"] = "head"
    if info["name"] and u.get("name") != info["name"]:
        ch["name"] = info["name"]
    if info["picture"] and u.get("photo") != info["picture"]:
        ch["photo"] = info["picture"]
    if ch:
        DB.update("users", info["uid"], ch)
        u.update(ch)
        forget(info["uid"])
    return u


NAMES_OK = set()


def load_user(info):
    u = _load_user(info)
    if u["uid"] not in NAMES_OK:          # naam + nickname sab ko dikhne ke liye (purane messages par bhi)
        try:
            DB.set("names", u["uid"], {"name": u.get("name") or "User", "nickname": u.get("nickname") or ""})
            NAMES_OK.add(u["uid"])
        except Exception as e:
            app.logger.warning("names sync: %s", e)
    return u


def login_required(roles=None):
    def deco(fn):
        def wrapper(*a, **kw):
            h = request.headers.get("Authorization", "")
            if not h.startswith("Bearer "):
                return jsonify(error="Login zaroori hai"), 401
            try:
                info = verify_token(h[7:])
            except Exception as e:
                app.logger.warning("token error: %s", e)
                return jsonify(error="Login expire ho gaya, dobara login karo"), 401
            me = load_user(info)
            if roles and me["role"] not in roles:
                return jsonify(error="Aapko ye karne ki ijazat nahi"), 403
            return fn(me, *a, **kw)
        wrapper.__name__ = fn.__name__
        return wrapper
    return deco


# ---------------------------------------------------------------- helpers
def can_send(u, campus):
    return u["role"] == "head" or (u["role"] == "admin" and campus in u.get("adminCampuses", []))


def can_view(u, campus, level):
    if campus not in config.CAMPUSES or level not in config.LEVELS:
        return False
    if u["role"] == "head":
        return True
    if u["role"] == "admin":
        return campus in u.get("adminCampuses", [])
    return u.get("campus") == campus and u.get("level") == level


def display_name(u):
    return (u.get("nickname") or "").strip() or u.get("name") or "User"


def role_label(r):
    return {"head": "Head Minister", "admin": "Admin"}.get(r, "Parent")


def pub_user(u):
    return {"uid": u["uid"], "name": u.get("name"), "email": u.get("email"), "photo": u.get("photo"),
            "role": u["role"], "roleLabel": role_label(u["role"]), "nickname": u.get("nickname", ""),
            "campus": u.get("campus"), "level": u.get("level"), "adminCampuses": u.get("adminCampuses", [])}


def is_online(uid):
    p = PRESENCE.get(uid)
    return bool(p and p[1] and time.time() - p[0] < 50)


def group_of(campus, level):
    return f"{campus}_{level}"


def save_file(f):
    name = secure_filename(f.filename) or "file"
    stored = uuid.uuid4().hex[:10] + "_" + name
    if config.STORAGE_MODE == "firebase":
        from firebase_admin import storage
        blob = storage.bucket().blob("diary/" + stored)
        blob.upload_from_file(f.stream, content_type=f.mimetype)
        blob.make_public()
        url = blob.public_url
        size = blob.size or 0
    else:
        path = os.path.join(UPLOAD_DIR, stored)
        f.save(path)
        url = "/uploads/" + stored
        size = os.path.getsize(path)
    return {"name": f.filename, "url": url, "size": size, "type": f.mimetype or "application/octet-stream"}


def delete_files(atts):
    for a in atts or []:
        if a["url"].startswith("/uploads/"):
            try:
                os.remove(os.path.join(UPLOAD_DIR, a["url"].split("/uploads/", 1)[1]))
            except OSError:
                pass


def send_push(users, title, body, url):
    """Notification bhejna (Firebase Cloud Messaging). Test mode mein kuch nahi karta."""
    if not dbmod.firebase_ready():
        return
    try:
        from firebase_admin import messaging
        owners = {}
        for u in users:
            for t in u.get("fcmTokens", []):
                owners[t] = u
        tokens = list(owners)
        for i in range(0, len(tokens), 500):
            chunk = tokens[i:i + 500]
            msg = messaging.MulticastMessage(
                data={"title": title, "body": body[:180], "url": url, "icon": "/static/icon-192.png"},
                tokens=chunk, webpush=messaging.WebpushConfig(headers={"Urgency": "high"}))
            resp = messaging.send_each_for_multicast(msg)
            for t, r in zip(chunk, resp.responses):
                if not r.success:
                    code = getattr(r.exception, "code", "") or ""
                    if "NOT_FOUND" in str(code).upper() or "UNREGISTERED" in str(r.exception).upper() \
                            or "INVALID" in str(code).upper():
                        o = owners[t]
                        left = [x for x in o.get("fcmTokens", []) if x != t]
                        DB.update("users", o["uid"], {"fcmTokens": left})
    except Exception as e:
        app.logger.warning("push error: %s", e)


# ---------------------------------------------------------------- pages
@app.get("/")
def index():
    cfg = {"firebase": config.FIREBASE_WEB_CONFIG, "vapid": config.VAPID_KEY, "appName": config.APP_NAME,
           "campuses": config.CAMPUSES, "levels": config.LEVELS, "heads": HEADS}
    return render_template("index.html", cfg=cfg)


@app.get("/firebase-messaging-sw.js")
def sw():
    r = Response(render_template("sw.js", cfg=config.FIREBASE_WEB_CONFIG), mimetype="application/javascript")
    r.headers["Service-Worker-Allowed"] = "/"
    r.headers["Cache-Control"] = "no-cache"
    return r


@app.get("/manifest.json")
def manifest():
    return jsonify({"name": config.APP_NAME, "short_name": "MES Diary", "start_url": "/", "display": "standalone",
                    "background_color": "#EEF3FF", "theme_color": "#0B1F5C",
                    "icons": [{"src": "/static/icon-192.png", "sizes": "192x192", "type": "image/png"},
                              {"src": "/static/icon-512.png", "sizes": "512x512", "type": "image/png"}]})


@app.get("/uploads/<path:name>")
def uploads(name):
    return send_from_directory(UPLOAD_DIR, name)


# ---------------------------------------------------------------- api
# Messages, members, levels ab browser seedha Firebase (Firestore) se karta hai (tez + realtime).
# Python sirf ye kaam karta hai: online/offline, file upload, notification bhejna.
def user_or_none(uid):
    return cached_user(uid)


@app.post("/api/heartbeat")
@login_required()
def api_heartbeat(me):
    d = request.get_json(silent=True) or {}
    PRESENCE[me["uid"]] = (time.time(), bool(d.get("visible", True)))
    return jsonify(ok=True)


@app.get("/api/presence")
@login_required(["head"])
def api_presence(me):
    PRESENCE[me["uid"]] = (time.time(), True)
    return jsonify(online=[uid for uid in list(PRESENCE) if is_online(uid)])


@app.post("/api/upload")
@login_required(["admin", "head"])
def api_upload(me):
    campus = request.form.get("campus")
    if campus not in config.CAMPUSES or not can_send(me, campus):
        return jsonify(error="Aap is campus mein file nahi bhej sakte"), 403
    files = [f for f in request.files.getlist("files") if f and f.filename]
    if not files:
        return jsonify(error="Koi file nahi mili"), 400
    return jsonify(ok=True, attachments=[save_file(f) for f in files])


@app.post("/api/notify")
@login_required(["admin", "head"])
def api_notify(me):
    """Message Firestore mein save hone ke baad browser isse notification bhejne ko kehta hai."""
    d = request.get_json(silent=True) or {}
    group, mid = str(d.get("group", "")), str(d.get("id", ""))
    campus, _, level = group.partition("_")
    if campus not in config.CAMPUSES or level not in config.LEVELS or not can_send(me, campus):
        return jsonify(error="Ijazat nahi"), 403
    m = DB.get(f"groups/{group}/messages", mid)
    if not m or m.get("senderUid") != me["uid"]:
        return jsonify(error="Message nahi mila"), 404
    text, atts = m.get("text", ""), m.get("attachments", [])

    def push():
        targets = [u for u in DB.where("users", [("campus", campus), ("level", level)]) if u.get("role") == "parent"]
        for r in ("head", "admin"):
            targets += [u for u in DB.where("users", [("role", r)])
                        if (r == "head" or campus in u.get("adminCampuses", []))]
        seen_uid, uniq = set(), []
        for u in targets:
            if u["uid"] != me["uid"] and u["uid"] not in seen_uid:
                seen_uid.add(u["uid"]); uniq.append(u)
        body = text or f"{len(atts)} file(s)"
        send_push(uniq, m.get("senderName") or display_name(me), f"{config.LEVELS[level]}: {body}", "/")
    threading.Thread(target=push, daemon=True).start()
    return jsonify(ok=True)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    print("\n  MES Student Diary chal raha hai.")
    print(f"  Chrome mein ye kholo:  http://localhost:{port}\n")
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
