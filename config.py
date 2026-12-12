import os

APP_NAME = "MES Student Diary"

# ---- Firebase web config (from your Firebase console) ----
FIREBASE_WEB_CONFIG = {
    "apiKey": "AIzaSyDhmFZq2PJD-avHlT4dCXhNarlxz587m3k",
    "authDomain": "mes-student-diary.firebaseapp.com",
    "projectId": "mes-student-diary",
    "storageBucket": "mes-student-diary.firebasestorage.app",
    "messagingSenderId": "87765955093",
    "appId": "1:87765955093:web:8965e1e933899973d6541c",
    "measurementId": "G-XBKT26TQDR",
}

# Web Push key (Cloud Messaging > Web Push certificates)
VAPID_KEY = "BOiNAN3mbqc4nnBcDiwseGfL7Xll0t1dpG3GkJ2DXC_ESqjW-tZAwcP0mqNi3iiVbILieThq_3t7NzTdNPfSyyM"

# Anyone who logs in with these Gmail addresses becomes Head Minister automatically.
HEAD_EMAILS = ["new.muhammad001@gmail.com"]

# Where photos/documents are kept: "local" (uploads folder) or "firebase" (needs Blaze plan)
STORAGE_MODE = os.environ.get("STORAGE_MODE", "local")

CAMPUSES = {"btk": "Bahria Town Karachi Campus", "maymar": "Maymar Campus"}
LEVELS = {"L1": "MAFT Level 1", "L2": "MAFT Level 2", "L3": "MAFT Level 3", "G9": "Grade 9"}

# For testing only. NEVER set these on the real website.
DEV_FAKE_AUTH = os.environ.get("DEV_FAKE_AUTH") == "1"
DEV_MEMORY_DB = os.environ.get("DEV_MEMORY_DB") == "1"
