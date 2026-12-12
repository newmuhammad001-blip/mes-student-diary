import os, glob, json, copy, threading
import config

_ready = False


def init_firebase():
    """Start firebase-admin with the service account JSON. Returns True if ready."""
    global _ready
    if _ready:
        return True
    import firebase_admin
    from firebase_admin import credentials
    here = os.path.dirname(os.path.abspath(__file__))
    raw = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")
    path = os.environ.get("SERVICE_ACCOUNT_FILE")
    if not path:
        found = glob.glob(os.path.join(here, "*firebase-adminsdk*.json"))
        path = found[0] if found else None
    if raw:
        cred = credentials.Certificate(json.loads(raw))
    elif path and os.path.exists(path):
        cred = credentials.Certificate(path)
    else:
        raise RuntimeError(
            "Private key file nahi mili. 'firebase-adminsdk' wali .json file ko app.py ke folder mein rakho.")
    opts = {"storageBucket": config.FIREBASE_WEB_CONFIG["storageBucket"]}
    firebase_admin.initialize_app(cred, opts)
    _ready = True
    return True


def firebase_ready():
    return _ready


class MemoryDB:
    """Only for testing without Firebase."""
    def __init__(self):
        self.d = {}
        self.lock = threading.RLock()

    def _c(self, col):
        return self.d.setdefault(col, {})

    def get(self, col, id):
        with self.lock:
            v = self._c(col).get(id)
            return copy.deepcopy(v) if v is not None else None

    def set(self, col, id, data):
        with self.lock:
            self._c(col)[id] = copy.deepcopy(data)

    def update(self, col, id, changes):
        with self.lock:
            doc = self._c(col)[id]
            for k, v in changes.items():
                parts = k.split(".")
                cur = doc
                for p in parts[:-1]:
                    cur = cur.setdefault(p, {})
                cur[parts[-1]] = v

    def delete(self, col, id):
        with self.lock:
            self._c(col).pop(id, None)

    def where(self, col, conds):
        with self.lock:
            out = []
            for id, v in self._c(col).items():
                if all(v.get(f) == val for f, val in conds):
                    x = copy.deepcopy(v); x["_id"] = id; out.append(x)
            return out

    def all(self, col):
        return self.where(col, [])

    def recent(self, col, field, limit):
        rows = sorted(self.all(col), key=lambda r: r.get(field, 0), reverse=True)
        return rows[:limit]


class FirestoreDB:
    def __init__(self):
        from firebase_admin import firestore
        self.c = firestore.client()

    def get(self, col, id):
        s = self.c.collection(col).document(id).get()
        return s.to_dict() if s.exists else None

    def set(self, col, id, data):
        self.c.collection(col).document(id).set(data)

    def update(self, col, id, changes):
        self.c.collection(col).document(id).update(changes)

    def delete(self, col, id):
        self.c.collection(col).document(id).delete()

    def where(self, col, conds):
        from google.cloud.firestore_v1.base_query import FieldFilter
        q = self.c.collection(col)
        for f, v in conds:
            q = q.where(filter=FieldFilter(f, "==", v))
        out = []
        for s in q.stream():
            x = s.to_dict(); x["_id"] = s.id; out.append(x)
        return out

    def all(self, col):
        return self.where(col, [])

    def recent(self, col, field, limit):
        from google.cloud import firestore as gf
        q = self.c.collection(col).order_by(field, direction=gf.Query.DESCENDING).limit(limit)
        out = []
        for s in q.stream():
            x = s.to_dict(); x["_id"] = s.id; out.append(x)
        return out


def get_db():
    if config.DEV_MEMORY_DB:
        return MemoryDB()
    init_firebase()
    return FirestoreDB()
