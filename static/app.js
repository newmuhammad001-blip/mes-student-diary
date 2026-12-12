import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";
import { initializeFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where, orderBy, limit, onSnapshot, getDocs, arrayUnion } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const A = window.APP;
const fbApp = initializeApp(A.firebase);
const auth = getAuth(fbApp);
const db = initializeFirestore(fbApp, { experimentalForceLongPolling: true, useFetchStreams: false });
const HEADS = A.heads || [];

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (n) => String(n || "?").split(/[\s.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const IC = {
  back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0B1F5C" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  share: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2"><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.7 10.7l6.6-4M8.7 13.3l6.6 4"/></svg>',
  clip: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4a5a86" stroke-width="2" stroke-linecap="round"><path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7L10 17.5a1.7 1.7 0 0 1-2.4-2.4L15 7.7"/></svg>',
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="#e0a800"><rect x="4" y="10" width="16" height="12" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#8a6a1f" stroke-width="3"/></svg>',
  bldg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M4 21V8l8-5 8 5v13zM9 21v-6h6v6"/></svg>',
  doc: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  cam: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  img: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 18l5-5 3 3 3-3 3 3"/></svg>',
};
const DOTS = '<i></i><i></i><i></i>';

const S = {
  view: "splash", splashText: "Loading…", me: null, home: null, side: null,
  group: null, msgs: [], loadingMsgs: false, menu: null, modal: null, lightbox: null,
  files: [], clip: false, draft: "", members: null, mCampus: "btk", mMenu: null,
  askNotif: false, loginErr: "", uploading: false, names: {},
};
const nameSubs = {};
let fcmToken = null, hbT = null, unsubMe = null, unsubMsgs = null, presT = null;
const seenDone = new Set();
const localPending = {};   // abhi-abhi bheje hue messages (turant dikhane ke liye)
let srvMsgs = [];
const groupId = (c, l) => `${c}_${l}`;
const msgCol = (g) => collection(db, "groups", g, "messages");
const roleOf = (u) => u.role || "parent";

/* ------------------------------------------------------------ api (sirf Python wale kaam) */
async function api(path, opt = {}) {
  const u = auth.currentUser;
  if (!u) throw new Error("Login zaroori hai");
  const tok = await u.getIdToken();
  const h = { Authorization: "Bearer " + tok, ...(opt.headers || {}) };
  let body = opt.body;
  if (body && !(body instanceof FormData) && typeof body === "object") { h["Content-Type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(path, { method: opt.method || "GET", headers: h, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Error " + r.status);
  return j;
}

const toFV = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFV) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFV(x)])) } };
async function restCreate(path, id, obj) {      // seedha ek chhota HTTPS request (tez, bina streaming ke)
  const tok = await auth.currentUser.getIdToken();
  const url = `https://firestore.googleapis.com/v1/projects/${A.firebase.projectId}/databases/(default)/documents/${path}?documentId=${encodeURIComponent(id)}`;
  const r = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toFV(v)])) }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new Error((j.error && j.error.message) || "HTTP " + r.status); e.code = r.status === 403 ? "permission-denied" : "http"; throw e; }
}
const levelName = (id) => A.levels[id] || id;
const campusName = (id) => A.campuses[id] || id;
const roleLabel = (r) => ({ head: "Head Minister", admin: "Admin" }[r] || "Parent");
const fmtSize = (n) => { n = +n || 0; if (n < 1024) return n + " B"; if (n < 1048576) return (n / 1024).toFixed(0) + " KB"; if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB"; return (n / 1073741824).toFixed(2) + " GB"; };
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayLabel = (ms) => { const d = new Date(ms), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1); const same = (a, b) => a.toDateString() === b.toDateString(); return same(d, t) ? "Today" : same(d, y) ? "Yesterday" : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); };
const isImg = (a) => (a.type || "").startsWith("image/");

function toast(title, body, onclick) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<div class="h"><img src="/static/logo.png"> ${esc(A.appName)}<span style="margin-left:auto">now</span></div><b>${esc(title)}</b><br>${esc(body)}`;
  el.onclick = () => { el.remove(); onclick && onclick(); };
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 7000);
}

/* ------------------------------------------------------------ views */
function topBar() {
  const m = S.me;
  const pic = m.photo ? `<img src="${esc(m.photo)}" referrerpolicy="no-referrer">` : esc(initials(m.name));
  return `<div class="top"><img class="lg" src="/static/logo.png"><span class="nm">${esc(A.appName)}</span>
  <span class="u"><b>${esc(m.name)}</b>${roleLabel(m.role)}</span><span class="pic">${pic}</span>
  <button class="lo" data-act="logout">Log out</button></div>`;
}
function tabBar() {
  const t = [["home", "Home"], ["group", "Diary Group"]];
  if (S.me.role === "head") t.push(["members", "Members"]);
  return `<div class="tabs">${t.map(([k, n]) => `<button class="${S.view === k ? "a" : ""}" data-act="tab" data-v="${k}">${n}</button>`).join("")}</div>`;
}
function splash() {
  return `<div class="splash"><div class="ring"><img src="/static/logo.png"></div><h2>${esc(A.appName)}</h2><p>${esc(S.splashText)}</p><div class="pbar"><i></i></div></div>`;
}
function loginView() {
  return `<div class="login"><div class="l"><img src="/static/logo.png"><small>STUDENT DIARY</small><h1>${esc(A.appName)}</h1>
  <p>A Project of Marium Education System (MES). Teachers send the day's diary. Parents open their level's group and read it.</p>
  <div>${Object.values(A.levels).map((l) => `<span class="pill">${esc(l)}</span>`).join("")}</div></div>
  <div class="r"><div class="bx"><h3 style="font-size:22px">Sign in</h3><p>Use your Google account to join the diary group.</p>
  <button class="gbtn" data-act="login">Continue with Google</button><small>New accounts join as Parents and can only read the diary.</small>
  ${S.loginErr ? `<div class="err">${esc(S.loginErr)}</div>` : ""}</div></div></div>`;
}
function notifBar() {
  return S.askNotif ? `<div class="notifbar">🔔 <span>Naye diary messages ki notification chahiye?</span><button class="btn fill" data-act="enable-notif">Turn on</button></div>` : "";
}
function homeView() {
  if (!S.home) return `<div class="wrap"><div class="sk" style="height:26px;width:55%;margin-bottom:14px"></div><div class="grid">${'<div class="sk" style="height:84px"></div>'.repeat(4)}</div><div class="sk" style="height:26px;width:45%;margin:20px 0 14px"></div><div class="grid">${'<div class="sk" style="height:84px"></div>'.repeat(4)}</div></div>`;
  const m = S.me;
  const noLevel = m.role === "parent" && !S.home.some((c) => c.levels.some((l) => l.open));
  const secs = S.home.map((c, ci) => {
    const cards = c.levels.map((l) => l.open
      ? `<button class="card" data-act="open" data-c="${c.id}" data-l="${l.id}"><b>${esc(l.name)}</b><span>Open Diary Group</span></button>`
      : `<div class="card lock"><b>${esc(l.name)}</b><span>🔒 Not your group</span></div>`).join("");
    const adm = m.role === "head" && ci === 0 ? `<button class="card dark" data-act="tab" data-v="members"><b>Administrators</b><span>Manage admins and members</span></button>` : "";
    return `<h3 class="hd">Marium Academy Branch – ${esc(c.name)}</h3>${ci === 0 ? '<p class="sub">Pick a level to open its Diary Group.</p>' : ""}<div class="grid">${cards}${adm}</div>`;
  }).join("");
  let side = "";
  if (m.role === "head" && S.side) {
    const list = S.side.slice(0, 6).map((u) => `<div class="m"><div class="av ${u.online ? "on" : ""}">${esc(initials(u.name))}</div>${esc(u.name)}<span class="tag ${u.role === "head" ? "n" : u.role === "admin" ? "b" : ""}">${u.role === "head" ? "Head Min." : u.role === "admin" ? "Admin" : u.level ? "Parent" : "No level"}</span></div>`).join("");
    side = `<div class="side"><b>Joined members</b>${list}<div style="font-size:12px;color:#6a7698;margin-top:6px">Total members: ${S.sideTotal || S.side.length} · green dot = online</div><button class="btn" data-act="tab" data-v="members">See all members</button></div>`;
  }
  return `<div class="wrap">${notifBar()}${noLevel ? '<div class="warn"><b>Your level is not set yet.</b> Please wait – Head Minister will set your level. Then your group will open here.</div>' : ""}<div class="homewrap"><div class="main">${secs}</div>${side}</div></div>`;
}
function msgHTML(m, i) {
  const prev = S.msgs[i - 1];
  const day = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt) ? `<div class="day">${dayLabel(m.createdAt)}</div>` : "";
  const imgs = m.attachments.filter(isImg), docs = m.attachments.filter((a) => !isImg(a));
  const show = imgs.slice(0, 4);
  const ph = imgs.length ? `<div class="phs">${show.map((a, k) => `<div class="th ${k === 3 && imgs.length > 4 ? "more" : ""}" data-more="+${imgs.length - 3}" data-act="lb" data-id="${m.id}" data-i="${k}"><img loading="lazy" src="${esc(a.url)}"></div>`).join("")}</div>` : "";
  const dc = docs.map((a) => `<a class="doc" href="${esc(a.url)}" target="_blank" download="${esc(a.name)}"><div class="ic">${esc((a.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase())}</div><div>${esc(a.name)}<small>${fmtSize(a.size)} · tap to download</small></div></a>`).join("");
  const dots = m.canDelete || m.canInfo ? `<button class="dots" data-act="msgmenu" data-id="${m.id}">${DOTS}</button>` : "";
  const menu = S.menu === m.id ? `<div class="menu">${m.canInfo ? `<button data-act="info" data-id="${m.id}" data-g="${m.group}">ⓘ Info</button>` : ""}${m.canDelete ? `<button class="red" data-act="del" data-id="${m.id}" data-g="${m.group}">✕ Delete</button>` : ""}</div>` : "";
  return `${day}<div class="msg"><div class="who">${esc(S.names[m.uid] || m.senderName)}</div>${m.text ? `<div class="txt">${esc(m.text)}</div>` : ""}${ph}${dc}
  ${m.pending ? `<div class="foot"><span><span class="mini"></span>Sending…</span></div>` : `<div class="foot"><span>${fmtTime(m.createdAt)}</span><button class="ib" data-act="share" data-id="${m.id}" title="Share">${IC.share}</button>${dots}</div>`}${menu}</div>`;
}
function renderMsgs() {
  const el = $("#msgs"); if (!el) return;
  if (S.loadingMsgs) { el.innerHTML = '<div class="sk" style="height:90px;width:70%"></div><div class="sk" style="height:70px;width:55%"></div>'; return; }
  el.innerHTML = S.msgs.length ? S.msgs.map(msgHTML).join("") : `<div class="none" style="text-align:center;padding:30px">Abhi koi diary nahi hai.</div>`;
}
function groupView() {
  const g = S.group, m = S.me;
  const canSend = m.role === "head" || (m.role === "admin" && (m.adminCampuses || []).includes(g.c));
  const pv = { parent: "Parent view", admin: "Admin view", head: "Head Minister view" }[m.role];
  const chips = S.files.map((f, i) => `<div class="chip"><span>${esc(f.name)}</span><button data-act="rmfile" data-i="${i}">✕</button></div>`).join("");
  const grad = "background:linear-gradient(135deg,#1B357F,#0B1F5C)";
  const compose = !canSend ? "" : `<div class="compose"><div class="in">
   <div id="upg"></div>${S.files.length ? `<div class="chips">${chips}</div>` : ""}
   <div class="crow"><button class="clipbtn" data-act="clip">${IC.clip}</button><textarea id="txt" rows="1" placeholder="Write today's diary…">${esc(S.draft)}</textarea><button class="send" data-act="send" ${S.uploading ? "disabled" : ""}>Send</button></div>
   ${S.clip ? `<div class="amenu"><button data-act="pick" data-k="doc"><div class="ai" style="background:#7e57c2">${IC.doc}</div>Document</button><button data-act="pick" data-k="cam"><div class="ai" style="background:#e5484d">${IC.cam}</div>Take a picture</button><button data-act="pick" data-k="img"><div class="ai" style="background:#2563EB">${IC.img}</div>Photos</button></div>` : ""}
   <input type="file" id="f-doc" hidden multiple><input type="file" id="f-cam" hidden accept="image/*" capture="environment"><input type="file" id="f-img" hidden accept="image/*,video/*" multiple>
  </div></div>`;
  return `<div class="wrap"><div class="dh"><button class="bk" data-act="tab" data-v="home">${IC.back}</button>
  <div><div class="crumb">Home › <b>Diary Group</b></div><h3 class="hd" style="margin:0">${esc(levelName(g.l))}</h3><small>${esc(campusName(g.c))}</small></div><span class="pv">${pv}</span></div>
  ${m.role === "parent" ? `<div class="notice">${IC.lock} Only admins can send messages.</div>` : ""}
  <div id="msgs"></div></div>${compose}`;
}
function boxRow(u) {
  const sub = u.role === "admin" ? "Admin · " + (u.adminCampuses || []).map((c) => (c === "btk" ? "BTK Campus" : "Maymar Campus")).join(" + ") + " only".replace(" only", u.adminCampuses.length > 1 ? "" : " only")
    : u.role === "head" ? "Head Minister" : u.level ? campusName(u.campus) : "Waiting for level";
  const nick = u.nickname ? ` <span class="tag">${esc(u.nickname)}</span>` : "";
  const dots = u.isMe ? "" : `<button class="dots" data-act="mmenu" data-u="${u.uid}">${DOTS}</button>`;
  const menu = S.mMenu === u.uid ? `<div class="menu" style="bottom:auto;top:34px">
    <button data-act="m-nick" data-u="${u.uid}">Nickname</button>
    ${u.role !== "admin" && !u.protected ? `<button data-act="m-admin" data-u="${u.uid}">Make Admin</button>` : ""}
    ${u.role !== "head" ? `<button data-act="m-head" data-u="${u.uid}">Make Head Minister</button>` : ""}
    ${u.role === "admin" && !u.protected ? `<button data-act="m-parent" data-u="${u.uid}">Make Parent</button>` : ""}
    ${u.role !== "head" ? `<button data-act="m-level" data-u="${u.uid}">Set level ▸</button>` : ""}
    ${u.protected ? "" : `<button class="red" data-act="m-remove" data-u="${u.uid}">Remove member</button>`}</div>` : "";
  return `<div class="mr"><div class="av ${u.online ? "on" : ""}">${esc(initials(u.name))}</div><div>${esc(u.name)}${nick}<small>${esc(sub)}</small></div>
  <span class="st ${u.online ? "on" : ""}"><i></i>${u.online ? "Online" : "Offline"}</span>${dots}${menu}</div>`;
}
function box(t, list) {
  return `<div class="box"><div class="bh">${esc(t)}<em>${list.length}</em></div>${list.length ? list.map(boxRow).join("") : '<div class="none">None</div>'}</div>`;
}
function membersView() {
  if (!S.members) return `<div class="wrap"><div class="sk" style="height:30px;width:30%;margin-bottom:14px"></div><div class="sk" style="height:160px"></div></div>`;
  const U = S.members, c = S.mCampus;
  const cnt = (cid) => U.filter((u) => u.role === "parent" && u.campus === cid).length;
  const seg = `<div class="seg">${Object.keys(A.campuses).map((id) => `<button class="${c === id ? "on" : ""}" data-act="mcampus" data-c="${id}">${esc(campusName(id))} <em>${cnt(id)}</em></button>`).join("")}</div>`;
  const lv = Object.keys(A.levels).map((l) => box(levelName(l), U.filter((u) => u.role === "parent" && u.campus === c && u.level === l)));
  return `<div class="wrap"><h3 class="hd">Members</h3><p class="sub">Tap the 3 dots to manage a member. Total: ${U.length}</p>${seg}
  <div class="two"><div class="col">${box("Head Ministers", U.filter((u) => u.role === "head"))}${box("Admins", U.filter((u) => u.role === "admin"))}${box("No level set", U.filter((u) => u.role === "parent" && !u.level))}</div><div class="col">${lv.join("")}</div></div></div>`;
}
function modalView() {
  const M = S.modal; if (!M) return "";
  let inner = "";
  if (M.t === "del") inner = `<h4>Delete this message?</h4><p class="sub">It will be removed for everyone.</p><div class="row2"><button class="btn" data-act="mclose">Cancel</button><button class="btn red" data-act="del-ok">Delete</button></div>`;
  if (M.t === "remove") inner = `<h4>Remove ${esc(M.name)}?</h4><p class="sub">Is member ko list se hata diya jayega. Dobara login karega to naya Parent banega.</p><div class="row2"><button class="btn" data-act="mclose">Cancel</button><button class="btn red" data-act="rm-ok">Remove</button></div>`;
  if (M.t === "info") inner = !M.data ? `<h4>Message info</h4><p class="sub"><span class="mini"></span>Loading…</p>` :
    `<h4>Message info</h4><div class="r"><b>Seen (${M.data.seen.length})</b></div>${M.data.seen.map((s) => `<div class="r"><div class="av">${esc(initials(s.name))}</div>${esc(s.name)}<span class="ok">✓ ${fmtTime(s.ts)}</span></div>`).join("") || '<div class="none">Abhi kisi ne nahi dekha</div>'}
    <div class="r"><b>Not seen (${M.data.notSeen.length})</b></div>${M.data.notSeen.map((s) => `<div class="r"><div class="av">${esc(initials(s.name))}</div>${esc(s.name)}<span class="no">Pending</span></div>`).join("") || '<div class="none">Sab ne dekh liya</div>'}
    <button class="btn" data-act="mclose">Close</button>`;
  if (M.t === "nick") inner = `<h4>Nickname – ${esc(M.name)}</h4><p class="sub">Everyone will see this name on their messages. Khali chhodo to asli naam dikhega.</p><input type="text" id="nickin" maxlength="40" value="${esc(M.value || "")}" placeholder="e.g. Administrator"><div class="row2"><button class="btn" data-act="mclose">Cancel</button><button class="btn fill" data-act="nick-ok">Save</button></div>`;
  if (M.t === "level1") inner = `<h4>Set level – ${esc(M.name)}</h4><p class="sub">Choose campus</p>${Object.keys(A.campuses).map((id) => `<button class="opt" data-act="lv-campus" data-c="${id}"><div class="oi">${IC.bldg}</div><div><b>${esc(campusName(id))}</b><small>${Object.values(A.levels).join(", ")}</small></div><em>›</em></button>`).join("")}<button class="btn" data-act="mclose">Cancel</button>`;
  if (M.t === "level2") inner = `<h4>Set level – ${esc(M.name)}</h4><p class="sub" style="font-weight:700">${esc(campusName(M.c))}</p>${Object.keys(A.levels).map((l) => `<button class="radio ${M.l === l ? "s" : ""}" data-act="lv-pick" data-l="${l}"><b></b>${esc(levelName(l))}</button>`).join("")}<div class="row2"><button class="btn" data-act="mclose">Cancel</button><button class="btn fill" data-act="lv-ok" ${M.l ? "" : "disabled"}>Save</button></div>`;
  if (M.t === "admin") inner = `<h4>Make Admin – ${esc(M.name)}</h4><p class="sub">This admin can send diary in:</p>${[["btk", "Bahria Town Karachi Campus only"], ["maymar", "Maymar Campus only"], ["both", "Both campuses"]].map(([k, n]) => `<button class="radio ${M.pick === k ? "s" : ""}" data-act="ad-pick" data-k="${k}"><b></b>${n}</button>`).join("")}<p class="sub" style="margin-top:8px">In the chosen campus, admin can send in every level.</p><div class="row2"><button class="btn" data-act="mclose">Cancel</button><button class="btn fill" data-act="ad-ok">Make Admin</button></div>`;
  return `<div class="ov" data-act="ovclose"><div class="sheet">${inner}</div></div>`;
}
function lightbox() {
  const L = S.lightbox; if (!L) return "";
  const a = L.list[L.i];
  return `<div class="lb"><div class="bar2"><button data-act="lbclose">← Back</button><span>${L.i + 1} / ${L.list.length}</span><span style="flex:1"></span><a href="${esc(a.url)}" download="${esc(a.name)}">⇩ Download</a><button data-act="lbshare">Share</button></div>
  <div class="im"><img src="${esc(a.url)}"></div><div class="bar2" style="justify-content:center"><button data-act="lbprev">◀ Prev</button><button data-act="lbnext">Next ▶</button></div></div>`;
}

/* ------------------------------------------------------------ render */
function render() {
  const app = $("#app");
  const keepScroll = window.scrollY;
  let html = "";
  if (S.view === "splash") html = splash();
  else if (S.view === "login") html = loginView();
  else {
    const body = S.view === "home" ? homeView() : S.view === "group" ? groupView() : membersView();
    html = topBar() + tabBar() + body + modalView() + lightbox();
  }
  app.innerHTML = html;
  if (S.view === "group") { renderMsgs(); bindComposer(); }
  window.scrollTo(0, keepScroll);
}
function bindComposer() {
  const t = $("#txt"); if (!t) return;
  t.addEventListener("input", () => { S.draft = t.value; t.style.height = "auto"; t.style.height = Math.min(120, t.scrollHeight) + "px"; });
  for (const id of ["f-doc", "f-cam", "f-img"]) {
    const el = $("#" + id);
    el && el.addEventListener("change", () => { S.files.push(...el.files); S.clip = false; render(); });
  }
}

/* ------------------------------------------------------------ flows (Firebase se seedha) */
const friendly = (e) => (e && e.code === "permission-denied") ? "Firebase Rules publish nahi hue ya ijazat nahi hai." : ((e && e.message) || String(e));
const canView = (m, c, l) => m.role === "head" || (m.role === "admin" ? (m.adminCampuses || []).includes(c) : (m.campus === c && m.level === l));
function computeHome() {
  S.home = Object.keys(A.campuses).map((cid) => ({ id: cid, name: A.campuses[cid], levels: Object.keys(A.levels).map((l) => ({ id: l, name: A.levels[l], open: canView(S.me, cid, l) })) }));
}
const meKey = (u) => JSON.stringify([u.role, u.campus, u.level, u.adminCampuses, u.nickname, u.name]);

async function ensureUser(u) {
  const ref = doc(db, "users", u.uid);
  const snap = await getDoc(ref);
  const email = (u.email || "").toLowerCase();
  const isHead = HEADS.includes(email);
  if (!snap.exists()) {
    await setDoc(ref, { uid: u.uid, email, name: u.displayName || email.split("@")[0], photo: u.photoURL || "", role: isHead ? "head" : "parent", nickname: "", campus: null, level: null, adminCampuses: [], fcmTokens: [], createdAt: Date.now() });
    return;
  }
  const d = snap.data();
  if (isHead && d.role !== "head") await updateDoc(ref, { role: "head", adminCampuses: [] });
  const ch = {};
  if (u.displayName && d.name !== u.displayName) ch.name = u.displayName;
  if (u.photoURL && d.photo !== u.photoURL) ch.photo = u.photoURL;
  if (Object.keys(ch).length) await updateDoc(ref, ch);
}

async function startAfterLogin() {
  S.view = "splash"; S.splashText = "Signing you in…"; render();
  try {
    const u = auth.currentUser;
    await ensureUser(u);
    S.splashText = "Loading your diary…"; render();
    await new Promise((res, rej) => {
      let first = true;
      unsubMe && unsubMe();
      unsubMe = onSnapshot(doc(db, "users", u.uid), (snap) => {
        const d = snap.data(); if (!d) return;
        const prev = S.me; S.me = d; computeHome();
        if (first) { first = false; res(); return; }
        if (!prev || meKey(prev) !== meKey(d)) {
          if (S.view === "group" && S.group && !canView(d, S.group.c, S.group.l)) { S.group = null; S.view = "home"; }
          if (S.view === "members" && d.role !== "head") S.view = "home";
          if (S.view !== "splash" && S.view !== "login") render();
        }
      }, (e) => { if (first) rej(e); });
    });
    S.view = "home"; render();
    startTimers(); setupPush();
    if (S.me.role === "head") loadSide();
  } catch (e) { S.loginErr = friendly(e); S.view = "login"; try { await signOut(auth); } catch (_) {} }
  render();
}
async function presenceMap() { try { return new Set((await api("/api/presence")).online); } catch (_) { return new Set(); } }
function toUser(d, on) {
  const x = d.data ? d.data() : d;
  return { uid: x.uid, name: x.name, email: x.email, photo: x.photo, role: x.role || "parent", nickname: x.nickname || "", campus: x.campus, level: x.level, adminCampuses: x.adminCampuses || [],
    online: on.has(x.uid), protected: HEADS.includes((x.email || "").toLowerCase()), isMe: x.uid === auth.currentUser.uid };
}
async function loadSide() {
  try {
    const [snap, on] = await Promise.all([getDocs(query(collection(db, "users"), limit(6))), presenceMap()]);
    S.side = snap.docs.map((d) => toUser(d, on));
    S.sideTotal = snap.size; if (S.view === "home") render();
  } catch (e) { console.warn(e); }
}
function startTimers() {
  clearInterval(hbT); clearInterval(presT);
  hbT = setInterval(heartbeat, 25000); heartbeat();
  presT = setInterval(async () => {
    if (document.visibilityState !== "visible" || S.me.role !== "head") return;
    if (S.view === "members" && S.members) { const on = await presenceMap(); S.members.forEach((u) => (u.online = on.has(u.uid))); if (!S.modal && !S.mMenu) render(); }
    if (S.view === "home" && S.side) { const on = await presenceMap(); S.side.forEach((u) => (u.online = on.has(u.uid))); render(); }
  }, 20000);
}
function heartbeat() { if (auth.currentUser) api("/api/heartbeat", { method: "POST", body: { visible: document.visibilityState === "visible" } }).catch(() => {}); }
document.addEventListener("visibilitychange", heartbeat);

function openGroup(c, l) {
  unsubMsgs && unsubMsgs();
  S.group = { c, l }; S.msgs = []; S.loadingMsgs = true; S.menu = null; S.view = "group"; render();
  const g = groupId(c, l);
  unsubMsgs = onSnapshot(query(msgCol(g), orderBy("createdAt", "desc"), limit(100)), (snap) => {
    const m = S.me; const had = S.msgs.length;
    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 160;
    const rows = snap.docs.map((d) => ({ id: d.id, x: d.data(), pending: d.metadata.hasPendingWrites })).reverse();
    srvMsgs = rows.map((r) => ({ id: r.id, group: g, text: r.x.text || "", attachments: r.x.attachments || [], createdAt: r.x.createdAt || Date.now(), uid: r.x.senderUid, senderName: r.x.senderName || "User",
      mine: r.x.senderUid === m.uid, canDelete: m.role === "head" || (m.role === "admin" && r.x.senderUid === m.uid), canInfo: m.role === "head", pending: r.pending && r.x.senderUid === m.uid }));
    srvMsgs.forEach((x) => delete localPending[x.id]);
    S.msgs = [...srvMsgs, ...Object.values(localPending).filter((x) => x.group === g)].sort((a, b) => a.createdAt - b.createdAt);
    rows.forEach((r) => { const u = r.x.senderUid; if (u && !(u in nameSubs)) {
      nameSubs[u] = onSnapshot(doc(db, "names", u), (sn) => { const d = sn.data(); S.names[u] = d ? ((d.nickname || "").trim() || d.name) : null; if (S.view === "group") renderMsgs(); }, () => {});
    } });
    const first = S.loadingMsgs; S.loadingMsgs = false;
    if (S.view === "group") { renderMsgs(); if (first || (nearBottom && S.msgs.length > had)) window.scrollTo(0, document.body.scrollHeight); }
    if (m.role === "parent") rows.forEach((r) => {
      if (r.x.senderUid !== m.uid && !(r.x.seen && r.x.seen[m.uid]) && !seenDone.has(r.id)) {
        seenDone.add(r.id);
        updateDoc(doc(db, "groups", g, "messages", r.id), { ["seen." + m.uid]: Date.now() }).catch(() => seenDone.delete(r.id));
      }
    });
  }, (e) => { S.loadingMsgs = false; renderMsgs(); toast("Error", friendly(e)); });
}
async function loadMembers() {
  try {
    const [snap, on] = await Promise.all([getDocs(query(collection(db, "users"), limit(500))), presenceMap()]);
    S.members = snap.docs.map((d) => toUser(d, on)).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  } catch (e) { toast("Error", friendly(e)); }
  if (S.view === "members") render();
}
function goTab(v) {
  S.menu = null; S.mMenu = null; S.clip = false;
  if (v === "home") { S.view = "home"; render(); if (S.me.role === "head") loadSide(); return; }
  if (v === "members") { if (S.me.role !== "head") return; S.view = "members"; render(); loadMembers(); return; }
  if (v === "group") {
    if (S.group) { S.view = "group"; if (!unsubMsgs) return openGroup(S.group.c, S.group.l); render(); return; }
    const first = (S.home || []).flatMap((c) => c.levels.filter((l) => l.open).map((l) => ({ c: c.id, l: l.id })))[0];
    if (first) return openGroup(first.c, first.l);
    S.view = "home"; render();
  }
}
function uploadFiles(files, campus) {
  return new Promise(async (resolve, reject) => {
    const tok = await auth.currentUser.getIdToken();
    const fd = new FormData(); fd.append("campus", campus); files.forEach((f) => fd.append("files", f, f.name));
    const x = new XMLHttpRequest();
    x.open("POST", "/api/upload"); x.setRequestHeader("Authorization", "Bearer " + tok);
    x.upload.onprogress = (e) => {
      const el = $("#upg"); if (!el || !e.lengthComputable) return;
      const p = Math.round((e.loaded / e.total) * 100);
      el.innerHTML = `<div class="upg"><span class="mini"></span><b>Uploading… ${p}%</b> (${fmtSize(e.loaded)} / ${fmtSize(e.total)})<div class="bar"><i style="width:${p}%"></i></div></div>`;
    };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (_) {} x.status < 300 ? resolve(j) : reject(new Error(j.error || "Upload fail")); };
    x.onerror = () => reject(new Error("Internet ka masla – dobara try karo"));
    x.send(fd);
  });
}
async function doSend() {
  if (S.uploading) return;
  const t = $("#txt"); const text = (t ? t.value : S.draft).trim(); const files = [...S.files];
  if (!text && !files.length) return;
  const m = S.me, c = S.group.c, g = groupId(c, S.group.l);
  S.uploading = true;
  try {
    let atts = [];
    if (files.length) {
      $(".send") && ($(".send").disabled = true);
      const el = $("#upg"); if (el) el.innerHTML = `<div class="upg"><span class="mini"></span><b>Uploading…</b><div class="bar"><i style="width:3%"></i></div></div>`;
      atts = (await uploadFiles(files, c)).attachments;
    }
    S.draft = ""; S.files = []; if (t) { t.value = ""; t.style.height = "auto"; }
    if (files.length) render();
    const ref = doc(msgCol(g));                               // id turant mil jati hai
    const id = ref.id, t0 = performance.now();
    const data = { senderUid: m.uid, senderName: (m.nickname || "").trim() || m.name, text, attachments: atts, createdAt: Date.now(), seen: {} };
    const loc = { id, group: g, uid: m.uid, text, attachments: atts, createdAt: data.createdAt, senderName: data.senderName, mine: true, canDelete: false, canInfo: false, pending: true };
    localPending[id] = loc;
    S.msgs = [...S.msgs.filter((x) => x.id !== id), loc].sort((a, b) => a.createdAt - b.createdAt);
    renderMsgs(); window.scrollTo(0, document.body.scrollHeight);
    S.uploading = false;
    const done = () => {
      loc.pending = false; if (S.view === "group") renderMsgs();
      const s = (performance.now() - t0) / 1000; console.log("message saved in", s.toFixed(1), "s"); if (s > 4) toast("Internet slow hai", "Message " + s.toFixed(0) + " second mein save hua.");
      api("/api/notify", { method: "POST", body: { group: g, id } }).catch(() => {});
    };
    const fail = (e) => { delete localPending[id]; S.msgs = S.msgs.filter((x) => x.id !== id); if (S.view === "group") renderMsgs(); toast("Send nahi hua", friendly(e)); };
    restCreate(`groups/${g}/messages`, id, data).then(done).catch((e) => {
      if (e.code === "permission-denied" || e.code === "http") return fail(e);
      setDoc(ref, data).then(done).catch(fail);              // network/CORS masla: purana tareeka
    });
  } catch (e) { S.uploading = false; render(); toast("Send nahi hua", friendly(e)); }
}
async function shareMsg(id) {
  const m = S.msgs.find((x) => x.id === id); if (!m) return;
  const text = `${S.names[m.uid] || m.senderName} (${levelName(S.group.l)}):\n${m.text || ""}`.trim();
  try { if (navigator.share) await navigator.share({ title: A.appName, text }); else { await navigator.clipboard.writeText(text); toast("Copied", "Message copy ho gaya, ab kahin bhi paste karo."); } } catch (_) {}
}

/* ------------------------------------------------------------ push */
async function setupPush() {
  try {
    if (!(await isSupported()) || !("serviceWorker" in navigator) || !("Notification" in window)) return;
    if (Notification.permission === "denied") return;
    if (Notification.permission === "default") { S.askNotif = true; if (S.view === "home") render(); return; }
    await registerToken();
  } catch (e) { console.warn("push", e); }
}
async function registerToken() {
  const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  await navigator.serviceWorker.ready;
  const messaging = getMessaging(fbApp);
  fcmToken = await getToken(messaging, { vapidKey: A.vapid, serviceWorkerRegistration: reg });
  if (fcmToken) await updateDoc(doc(db, "users", auth.currentUser.uid), { fcmTokens: arrayUnion(fcmToken) });
  onMessage(messaging, (p) => { const d = p.data || {}; toast(d.title || A.appName, d.body || ""); });
}
async function memberUpdate(uid, changes) { await updateDoc(doc(db, "users", uid), changes); await loadMembers(); }

/* ------------------------------------------------------------ events */
document.addEventListener("click", async (ev) => {
  const t = ev.target.closest("[data-act]");
  if (!t) { if (S.menu || S.mMenu || S.clip) { S.menu = null; S.mMenu = null; S.clip = false; render(); } return; }
  const a = t.dataset.act, d = t.dataset;
  try {
    if (a === "ovclose") { if (ev.target === t) { S.modal = null; render(); } return; }
    if (a === "login") { S.loginErr = ""; try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { S.loginErr = e.code === "auth/popup-closed-by-user" ? "Login window band ho gayi. Dobara try karo." : e.message; render(); } return; }
    if (a === "logout") {
      try { if (fcmToken) await updateDoc(doc(db, "users", auth.currentUser.uid), { fcmTokens: (S.me.fcmTokens || []).filter((x) => x !== fcmToken) }); } catch (_) {}
      clearInterval(hbT); clearInterval(presT); unsubMe && unsubMe(); unsubMsgs && unsubMsgs(); unsubMe = unsubMsgs = null;
      Object.values(nameSubs).forEach((f) => f()); for (const k in nameSubs) delete nameSubs[k]; S.names = {};
      Object.assign(S, { me: null, home: null, group: null, msgs: [], members: null, side: null }); await signOut(auth); return;
    }
    if (a === "enable-notif") { const p = await Notification.requestPermission(); S.askNotif = false; render(); if (p === "granted") await registerToken(); return; }
    if (a === "tab") return goTab(d.v);
    if (a === "open") return openGroup(d.c, d.l);
    if (a === "msgmenu") { ev.stopPropagation(); S.menu = S.menu === d.id ? null : d.id; renderMsgs(); return; }
    if (a === "share") return shareMsg(d.id);
    if (a === "clip") { ev.stopPropagation(); S.clip = !S.clip; render(); return; }
    if (a === "pick") { const el = $("#f-" + d.k); if (el) { el.value = ""; el.click(); } return; }
    if (a === "rmfile") { S.files.splice(+d.i, 1); render(); return; }
    if (a === "send") return doSend();
    if (a === "lb") { const m = S.msgs.find((x) => x.id === d.id); S.lightbox = { list: m.attachments.filter(isImg), i: +d.i }; render(); return; }
    if (a === "lbclose") { S.lightbox = null; render(); return; }
    if (a === "lbprev") { const L = S.lightbox; L.i = (L.i + L.list.length - 1) % L.list.length; render(); return; }
    if (a === "lbnext") { const L = S.lightbox; L.i = (L.i + 1) % L.list.length; render(); return; }
    if (a === "lbshare") { try { const u = S.lightbox.list[S.lightbox.i].url; const full = u.startsWith("http") ? u : location.origin + u; if (navigator.share) await navigator.share({ title: A.appName, url: full }); else { await navigator.clipboard.writeText(full); toast("Copied", "Photo ka link copy ho gaya."); } } catch (_) {} return; }
    if (a === "del") { S.menu = null; S.modal = { t: "del", id: d.id, g: d.g }; render(); return; }
    if (a === "del-ok") { const M = S.modal; S.modal = null; render(); await deleteDoc(doc(db, "groups", M.g, "messages", M.id)); return; }
    if (a === "info") {
      S.menu = null; const M = S.modal = { t: "info", data: null }; render();
      const [c, l] = d.g.split("_");
      const [ms, us] = await Promise.all([getDoc(doc(db, "groups", d.g, "messages", d.id)), getDocs(query(collection(db, "users"), where("campus", "==", c), where("level", "==", l)))]);
      const seen = (ms.data() || {}).seen || {};
      const parents = us.docs.map((x) => x.data()).filter((x) => (x.role || "parent") === "parent");
      const nm = (u) => (u.nickname || "").trim() || u.name;
      M.data = { seen: parents.filter((u) => seen[u.uid]).map((u) => ({ name: nm(u), ts: seen[u.uid] })).sort((x, y) => x.ts - y.ts), notSeen: parents.filter((u) => !seen[u.uid]).map((u) => ({ name: nm(u) })) };
      render(); return;
    }
    if (a === "mclose") { S.modal = null; render(); return; }
    if (a === "mcampus") { S.mCampus = d.c; render(); return; }
    if (a === "mmenu") { ev.stopPropagation(); S.mMenu = S.mMenu === d.u ? null : d.u; render(); return; }
    const mem = (id) => S.members.find((u) => u.uid === id);
    if (a === "m-nick") { const u = mem(d.u); S.mMenu = null; S.modal = { t: "nick", uid: u.uid, name: u.name, value: u.nickname }; render(); setTimeout(() => $("#nickin") && $("#nickin").focus(), 50); return; }
    if (a === "nick-ok") { const M = S.modal; const v = $("#nickin").value.trim().slice(0, 40); S.modal = null; render(); const u0 = S.members.find((x) => x.uid === M.uid); try { await setDoc(doc(db, "names", M.uid), { name: u0.name, nickname: v }); } catch (e) { toast("Error", friendly(e)); } await memberUpdate(M.uid, { nickname: v }); return; }
    if (a === "m-admin") { const u = mem(d.u); S.mMenu = null; S.modal = { t: "admin", uid: u.uid, name: u.name, pick: "btk" }; render(); return; }
    if (a === "ad-pick") { S.modal.pick = d.k; render(); return; }
    if (a === "ad-ok") { const M = S.modal; const campuses = M.pick === "both" ? Object.keys(A.campuses) : [M.pick]; S.modal = null; render(); await memberUpdate(M.uid, { role: "admin", adminCampuses: campuses }); return; }
    if (a === "m-head") { S.mMenu = null; render(); await memberUpdate(d.u, { role: "head", adminCampuses: [] }); return; }
    if (a === "m-parent") { S.mMenu = null; render(); await memberUpdate(d.u, { role: "parent", adminCampuses: [] }); return; }
    if (a === "m-level") { const u = mem(d.u); S.mMenu = null; S.modal = { t: "level1", uid: u.uid, name: u.name }; render(); return; }
    if (a === "lv-campus") { S.modal = { ...S.modal, t: "level2", c: d.c, l: null }; render(); return; }
    if (a === "lv-pick") { S.modal.l = d.l; render(); return; }
    if (a === "lv-ok") { const M = S.modal; S.modal = null; S.mCampus = M.c; render(); await memberUpdate(M.uid, { campus: M.c, level: M.l }); return; }
    if (a === "m-remove") { const u = mem(d.u); S.mMenu = null; S.modal = { t: "remove", uid: u.uid, name: u.name }; render(); return; }
    if (a === "rm-ok") { const M = S.modal; S.modal = null; render(); await deleteDoc(doc(db, "users", M.uid)); await loadMembers(); return; }
  } catch (e) { S.modal = null; toast("Error", friendly(e)); render(); }
});

/* ------------------------------------------------------------ start */
onAuthStateChanged(auth, (u) => {
  if (u) startAfterLogin();
  else { S.view = "login"; render(); }
});
render();
