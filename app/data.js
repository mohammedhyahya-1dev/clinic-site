// Data layer: Firebase (live) or localStorage (demo mode: ?demo=1)
import { firebaseConfig, EMAIL_DOMAIN, HUDA_API } from './config.js?v=10';

const DEMO = new URLSearchParams(location.search).has('demo');
const COLS = ['patients', 'appointments', 'treatments', 'payments', 'settings', 'files', 'expenses'];

let api;

if (DEMO) {
  const KEY = 'clinic-demo-db';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  let mem = load();
  COLS.forEach(c => mem[c] = mem[c] || {});
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch {} };
  const uid = () => Math.random().toString(36).slice(2, 12);
  let user = null; const listeners = [];
  api = {
    demo: true,
    onAuth(cb) { listeners.push(cb); setTimeout(() => cb(user), 0); },
    async login(u, p) { if (!u || !p) throw new Error('auth/invalid-credential'); user = { email: u + '@' + EMAIL_DOMAIN }; listeners.forEach(f => f(user)); },
    async logout() { user = null; listeners.forEach(f => f(user)); },
    async list(col, where) {
      let rows = Object.entries(mem[col] || {}).map(([id, d]) => ({ id, ...d }));
      if (where) rows = rows.filter(r => where.every(([k, op, v]) =>
        op === '==' ? r[k] === v : op === '>=' ? r[k] >= v : op === '<=' ? r[k] <= v : true));
      return rows;
    },
    async listServer(col, where) { return this.list(col, where); },
    async get(col, id) { const d = mem[col][id]; return d ? { id, ...d } : null; },
    async add(col, data) { const id = uid(); mem[col][id] = { ...data, createdAt: Date.now() }; save(); return id; },
    async set(col, id, data) { mem[col][id] = { ...(mem[col][id] || {}), ...data, updatedAt: Date.now() }; save(); },
    async put(col, id, data) { (mem[col] ||= {})[id] = { ...data }; save(); },
    async del(col, id) { delete mem[col][id]; save(); },
    // Demo chats: made-up people, nothing is sent anywhere.
    async huda(path, { body } = {}) {
      const now = Date.now(), m = 60000;
      const D = api._chats ||= [
        { key: 'wa:9647700000001', channel: 'wa', contact: '9647700000001', name: 'ام علي', paused: 0, pausedUntil: 0, lastInboundTs: now - 3 * m, pauseHours: 2, messages: [
          { from: 'patient', text: 'السلام عليكم، شكد سعر الزرعة؟', ts: now - 9 * m }, { from: 'huda', text: 'وعليكم السلام، اهلاً وسهلاً بيكم 💐 (رد تجريبي)', ts: now - 8 * m },
          { from: 'patient', text: 'اريد احجي ويه الدكتور', ts: now - 3 * m }] },
        { key: 'ig:900000000000001', channel: 'ig', contact: '900000000000001', name: 'ahmed_basra', paused: 0, pausedUntil: now + 90 * m, lastInboundTs: now - 40 * m, pauseHours: 2, messages: [
          { from: 'patient', text: 'مرحبا دكتور', ts: now - 40 * m }, { from: 'staff', text: 'هلا بيك، تفضل', ts: now - 30 * m }] },
        { key: 'wa:9647700000002', channel: 'wa', contact: '9647700000002', name: '', paused: 0, pausedUntil: 0, lastInboundTs: now - 30 * 3600000, pauseHours: 2, messages: [
          { from: 'patient', text: 'شوكت الدوام؟', ts: now - 30 * 3600000 }, { from: 'huda', text: 'رد تجريبي', ts: now - 30 * 3600000 + 20000 }] },
      ];
      const full = c => ({ ...c, now: Date.now(), canSend: Date.now() - c.lastInboundTs < 24 * 3600000 });
      const line = c => { const l = c.messages.at(-1); return { key: c.key, channel: c.channel, contact: c.contact, name: c.name, lastTs: l.ts, lastText: l.text, lastFrom: l.from, paused: !!c.paused, pausedUntil: c.pausedUntil }; };
      const key = body?.key ?? new URLSearchParams(path.split('?')[1] || '').get('key');
      const c = D.find(x => x.key === key);
      if (path.startsWith('/staff/chats')) return { status: 200, data: { ok: true, now: Date.now(), chats: D.map(line).sort((a, b) => b.lastTs - a.lastTs) } };
      if (!c) return { status: 404, data: { ok: false, error: 'unknown_chat' } };
      if (path.startsWith('/staff/send')) {
        if (Date.now() - c.lastInboundTs >= 24 * 3600000) return { status: 409, data: { ok: false, error: 'window_closed' } };
        c.messages.push({ from: 'staff', text: body.text, ts: Date.now() });
        if (!c.paused) c.pausedUntil = Date.now() + c.pauseHours * 3600000;
      }
      if (path.startsWith('/staff/pause')) { c.paused = body.paused ? 1 : 0; if (!body.paused) c.pausedUntil = 0; }
      return { status: 200, data: { ok: true, chat: full(c) } };
    },
  };
} else {
  const V = '10.12.2';
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  // Fast reads: answer from the copy saved on this device straight away (if there is one),
  // then check the server; if the server has newer data, api.onStale() redraws the page.
  const sig = rows => JSON.stringify(rows.map(r => [r.id, r.updatedAt || 0, r.createdAt || 0, r.status || '']));
  const fastRead = (ref, toRows) => new Promise((resolve, reject) => {
    let first = true, firstSig = '', unsub = () => {};
    const stop = () => { try { unsub(); } catch {} };
    unsub = F.onSnapshot(ref, snap => {
      const rows = toRows(snap);
      if (first) {
        first = false; firstSig = sig([].concat(rows || []));
        resolve(rows);
        if (!snap.metadata.fromCache) setTimeout(stop, 0);
        return;
      }
      if (!snap.metadata.fromCache) {
        stop();
        if (sig([].concat(rows || [])) !== firstSig) api.onStale && api.onStale();
      }
    }, err => { stop(); if (first) { first = false; reject(err); } });
    setTimeout(stop, 30000);
  });
  api = {
    demo: false,
    onAuth(cb) { A.onAuthStateChanged(auth, cb); },
    async login(u, p) {
      const email = u.includes('@') ? u : `${u.trim().toLowerCase()}@${EMAIL_DOMAIN}`;
      await A.setPersistence(auth, A.browserLocalPersistence);
      await A.signInWithEmailAndPassword(auth, email, p);
    },
    async logout() { await A.signOut(auth); },
    async list(col, where) {
      const q = where ? F.query(F.collection(db, col), ...where.map(w => F.where(...w))) : F.collection(db, col);
      return fastRead(q, s => s.docs.map(d => ({ id: d.id, ...d.data() })));
    },
    // Always from the server (used where stale data could cause a wrong write).
    async listServer(col, where) {
      const q = where ? F.query(F.collection(db, col), ...where.map(w => F.where(...w))) : F.collection(db, col);
      const s = await F.getDocsFromServer(q);
      return s.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async get(col, id) { return fastRead(F.doc(db, col, id), s => s.exists() ? { id: s.id, ...s.data() } : null); },
    async add(col, data) { const r = await F.addDoc(F.collection(db, col), { ...data, createdAt: Date.now(), by: auth.currentUser?.email || '' }); return r.id; },
    async set(col, id, data) { await F.setDoc(F.doc(db, col, id), { ...data, updatedAt: Date.now(), by: auth.currentUser?.email || '' }, { merge: true }); },
    async put(col, id, data) { await F.setDoc(F.doc(db, col, id), data); },
    async del(col, id) { await F.deleteDoc(F.doc(db, col, id)); },
    // Talks to Huda's server with this login (so only signed-in staff get an answer).
    async huda(path, { method = 'GET', body } = {}) {
      const tok = await auth.currentUser?.getIdToken();
      if (!tok) return { status: 401, data: null };
      const res = await fetch(HUDA_API + path, {
        method, cache: 'no-store',
        headers: { authorization: `Bearer ${tok}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      let data = null; try { data = await res.json(); } catch {}
      return { status: res.status, data };
    },
  };
}

export default api;
