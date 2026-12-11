'use strict';
/*
 * Sumagna Academy app: core (helpers, local store, sync, sign-in).
 * Every piece of data is a "record" {id, kind, data}. Records live in IndexedDB on the phone,
 * so the app works offline, and sync with the shared Supabase database when there is signal.
 * Without config.js filled in, the app runs on this device only ("local mode").
 */

/* ---------------- helpers ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const nowISO = () => new Date().toISOString();
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const monthOf = (date) => String(date).slice(0, 7);
const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); const x = new Date(y, m - 1, d + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
const monthName = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long' }); };
const monthShort = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'short' }); };
const fmtDate = (d, withYear) => { if (!d) return ''; const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString(undefined, withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }); };
const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never';
const timeAgo = (iso) => { if (!iso) return 'never'; const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return fmtDateTime(iso); };
const sum = (arr, f = (x) => x.amount) => arr.reduce((a, x) => a + (+f(x) || 0), 0);
const round2 = (n) => Math.round(n * 100) / 100;
const parseAmount = (v) => round2(parseFloat(String(v ?? '').replace(/,/g, '')));
const slug = (s) => String(s || 'club').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'club';
const pct = (v, max) => (max ? Math.round((v / max) * 100) : 0);
const ageOn = (dob, on = todayISO()) => { if (!dob) return null; const [y, m, d] = dob.split('-').map(Number); const [Y, M, D] = on.split('-').map(Number); return Y - y - (M < m || (M === m && D < d) ? 1 : 0); };
const initials = (name) => { const w = String(name || '?').trim().split(/\s+/); return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };

/* ---------------- local store (IndexedDB) ---------------- */
const IDB = {
  db: null,
  async open() {
    if (!('indexedDB' in window)) return;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('sumagna-app', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('records', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  },
  async all() { if (!this.db) return mem.records; const q = await this.tx('records', 'readonly', (s) => s.getAll()); return q; },
  async putMany(recs) { if (!this.db) { recs.forEach((r) => { mem.records = mem.records.filter((x) => x.id !== r.id).concat(r); }); return; } return this.tx('records', 'readwrite', (s) => { recs.forEach((r) => s.put(r)); }); },
  async deleteMany(ids) { if (!this.db) { mem.records = mem.records.filter((x) => !ids.includes(x.id)); return; } return this.tx('records', 'readwrite', (s) => { ids.forEach((id) => s.delete(id)); }); },
  async clear() { if (!this.db) { mem.records = []; mem.meta = {}; return; } await this.tx('records', 'readwrite', (s) => s.clear()); await this.tx('meta', 'readwrite', (s) => s.clear()); },
  async getMeta(k) { if (!this.db) return mem.meta[k]; return this.tx('meta', 'readonly', (s) => s.get(k)); },
  async setMeta(k, v) { if (!this.db) { mem.meta[k] = v; return; } return this.tx('meta', 'readwrite', (s) => s.put(v, k)); },
};
const mem = { records: [], meta: {} }; // fallback when IndexedDB is unavailable

/* ---------------- records ---------------- */
const recs = new Map(); // id -> {id, kind, data, deleted, updatedAt, dirty}
const R = {
  get(id) { const r = recs.get(id); return r && !r.deleted ? r.data : null; },
  all(kind) { const out = []; for (const r of recs.values()) if (r.kind === kind && !r.deleted) out.push(r.data); return out; },
  async save(kind, obj) {
    obj.id = obj.id || uid();
    const r = { id: obj.id, kind, data: obj, deleted: false, updatedAt: nowISO(), dirty: 1 };
    recs.set(r.id, r);
    await IDB.putMany([r]);
    Sync.soon();
    return obj;
  },
  async saveMany(kind, objs) {
    const list = objs.map((obj) => { obj.id = obj.id || uid(); return { id: obj.id, kind, data: obj, deleted: false, updatedAt: nowISO(), dirty: 1 }; });
    list.forEach((r) => recs.set(r.id, r));
    await IDB.putMany(list);
    Sync.soon();
  },
  async remove(id) {
    const r = recs.get(id);
    if (!r) return;
    Object.assign(r, { deleted: true, updatedAt: nowISO(), dirty: 1 });
    await IDB.putMany([r]);
    Sync.soon();
  },
  dirtyCount() { let n = 0; for (const r of recs.values()) if (r.dirty) n++; return n; },
};

/* ---------------- data hygiene ---------------- */
// Everything shared between phones is checked here before the app uses it, so a bad or
// tampered record can only ever show up as plain text, never as code.
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const str = (v, max = 4000) => (v == null ? '' : String(v)).slice(0, max);
const numOr = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const imgUrl = (v) => (typeof v === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : null);
const SCORE_KEYS = ['tech', 'phys', 'psych', 'social'];
// Technical tests (juggling): each skill is Pass or Fail, a Fail can note how many were reached
// Coach reports: the three templates coaches fill in
const REPORT_TYPES = { match: 'Match report', training: 'Training report', programme: 'Training programme', period: 'End of term / season / year' };
// Match formats and formations ("GK 2-1" = with a goalkeeper; 4v4 can be played without one)
const FORMATS = {
  '4v4': { label: '4v4', list: ['1-2-1', '2-2', 'GK 2-1', 'GK 1-2'] },
  '5v5': { label: '5v5', list: ['GK 2-2', 'GK 1-2-1', 'GK 2-1-1', 'GK 3-1'] },
  '7v7': { label: '7v7', list: ['GK 2-3-1', 'GK 3-2-1', 'GK 3-1-2', 'GK 2-1-2-1'] },
  '8v8': { label: '8v8', list: ['GK 3-3-1', 'GK 2-3-2', 'GK 3-2-2', 'GK 3-1-3'] },
  '9v9': { label: '9v9', list: ['GK 3-2-3', 'GK 3-3-2', 'GK 2-3-2-1', 'GK 3-4-1'] },
  '11v11': { label: '11v11', list: ['GK 4-4-2', 'GK 4-3-3', 'GK 4-2-3-1', 'GK 3-5-2', 'GK 4-1-4-1', 'GK 3-4-3', 'GK 5-3-2', 'GK 4-4-1-1'] },
};
const SKILLS = [['feet', 'Both feet'], ['thigh', 'Thigh'], ['instep', 'Instep'], ['outstep', 'Outstep'], ['shoulder', 'Shoulder'], ['head', 'Head']];
function clean(kind, d) {
  d = d && typeof d === 'object' ? d : {};
  const out = { ...d };
  if (kind === 'expense') { out.amount = numOr(d.amount); out.date = isDate(d.date) ? d.date : '1970-01-01'; ['note', 'details', 'method', 'categoryId', 'planItemId', 'by'].forEach((k) => { if (k in d) out[k] = str(d[k]); }); }
  if (kind === 'plan') {
    out.note = str(d.note, 300);
    out.editedAt = str(d.editedAt, 40);
    out.review = d.review && typeof d.review === 'object' ? { status: 'submitted', at: str(d.review.at, 40), by: str(d.review.by, 80), message: str(d.review.message, 500) } : null;
    out.items = (Array.isArray(d.items) ? d.items : []).map((i) => ({ id: str(i?.id, 80), categoryId: str(i?.categoryId, 80), label: str(i?.label, 200), amount: numOr(i?.amount) }));
    out.received = (Array.isArray(d.received) ? d.received : []).map((r) => ({ id: str(r?.id, 80), label: str(r?.label, 200), amount: numOr(r?.amount) }));
  }
  if (kind === 'review') {
    out.month = /^\d{4}-\d{2}$/.test(d.month) ? d.month : '';
    out.status = ['approved', 'changes'].includes(d.status) ? d.status : 'changes';
    ['comment', 'byId', 'byName', 'byRole', 'at', 'submittedAt', 'planEditedAt'].forEach((k) => { out[k] = str(d[k], k === 'comment' ? 1000 : 80); });
  }
  if (kind === 'category') { out.name = str(d.name, 60); out.order = numOr(d.order, 999); }
  if (kind === 'settings') { out.name = str(d.name, 60); out.currency = str(d.currency, 5); out.logo = imgUrl(d.logo); }
  if (kind === 'photo') out.data = imgUrl(d.data);
  if (kind === 'person') {
    ['name', 'firstName', 'lastName', 'position', 'foot', 'region', 'city', 'notes', 'createdBy', 'createdById'].forEach((k) => { out[k] = str(d[k], k === 'notes' ? 1000 : 100); });
    ['dob', 'trialStart', 'trialEnd', 'trialOriginalEnd', 'joinedOn'].forEach((k) => { out[k] = isDate(d[k]) ? d[k] : ''; });
    out.height = numOr(d.height, 0) || ''; out.weight = numOr(d.weight, 0) || '';
    out.status = ['active', 'left', 'trial', 'extended', 'not-selected'].includes(d.status) ? d.status : 'active';
    out.extensions = Math.max(0, Math.floor(numOr(d.extensions, 0)));
    out.decision = d.decision && typeof d.decision === 'object' ? { result: str(d.decision.result, 20), date: isDate(d.decision.date) ? d.decision.date : '', by: str(d.decision.by, 80) } : null;
  }
  if (kind === 'report') {
    out.scores = {}; out.comments = {};
    for (const k of SCORE_KEYS) {
      const v = Number(d.scores?.[k]);
      if (Number.isInteger(v) && v >= 1 && v <= 5) out.scores[k] = v;
      if (d.comments?.[k]) out.comments[k] = str(d.comments[k], 2000);
    }
    out.date = isDate(d.date) ? d.date : '1970-01-01';
    out.stage = d.stage === 'trial' ? 'trial' : 'progress';
    ['personId', 'summary', 'recommendation', 'authorId', 'authorName', 'authorRole'].forEach((k) => { out[k] = str(d[k], k === 'summary' ? 4000 : 120); });
  }
  if (kind === 'gphoto') {
    ['personId', 'path', 'caption', 'byId', 'byName', 'createdAt', 'album', 'albumId'].forEach((k) => { out[k] = str(d[k], k === 'caption' ? 300 : 120); }); // album: team photos (no personId)
    out.thumb = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.thumb || '') && d.thumb.length <= 80000 ? d.thumb : '';
    out.takenOn = isDate(d.takenOn) ? d.takenOn : '';
    if (!CLOUD && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.img || '')) out.img = d.img; else delete out.img; // full picture kept on the device only when not using the cloud
  }
  if (kind === 'album') { // club memories
    out.name = str(d.name, 120); out.story = str(d.story, 4000); out.date = isDate(d.date) ? d.date : '';
    out.players = (Array.isArray(d.players) ? d.players : []).map((x) => str(x, 80)).slice(0, 80);
    out.cover = str(d.cover, 120); ['byId', 'byName', 'createdAt'].forEach((k) => { out[k] = str(d[k], 120); });
  }
  if (kind === 'video') { // video library
    out.url = /^https:\/\/[^\s<>"]+$/.test(d.url || '') ? String(d.url).slice(0, 600) : '';
    out.title = str(d.title, 200); out.notes = str(d.notes, 2000); out.age = str(d.age, 40);
    out.themes = (Array.isArray(d.themes) ? d.themes : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 12);
    ['byId', 'byName', 'createdAt'].forEach((k) => { out[k] = str(d[k], 120); });
  }
  if (kind === 'rtemplate') {
    out.type = REPORT_TYPES[d.type] ? d.type : 'match';
    out.questions = (Array.isArray(d.questions) ? d.questions : []).slice(0, 40).map((q) => ({ id: str(q?.id, 60) || uid(), label: str(q?.label, 200), hint: str(q?.hint, 300), kind: ['short', 'long', 'rating'].includes(q?.kind) ? q.kind : 'long' })).filter((q) => q.label);
    out.editedBy = str(d.editedBy, 120); out.editedAt = str(d.editedAt, 40);
  }
  if (kind === 'creport') {
    out.type = REPORT_TYPES[d.type] ? d.type : 'match';
    out.status = ['draft', 'submitted', 'reviewed', 'changes'].includes(d.status) ? d.status : 'draft';
    out.date = isDate(d.date) ? d.date : '1970-01-01';
    ['team', 'opponent', 'competition', 'venue', 'focus', 'periodType', 'periodLabel', 'scorers', 'assists', 'cards', 'motm', 'authorId', 'authorName', 'authorRole', 'createdAt', 'submittedAt', 'title'].forEach((k) => { out[k] = str(d[k], 400); });
    out.dateTo = isDate(d.dateTo) ? d.dateTo : '';
    const n = (v, max) => (v === '' || v == null || !Number.isFinite(+v) ? '' : Math.max(0, Math.min(max, Math.round(+v))));
    out.goalsFor = n(d.goalsFor, 99); out.goalsAgainst = n(d.goalsAgainst, 99); out.minutes = n(d.minutes, 600);
    out.lineup = (Array.isArray(d.lineup) ? d.lineup : []).map((x) => str(x, 80)).slice(0, 80);
    out.present = (Array.isArray(d.present) ? d.present : []).map((x) => str(x, 80)).slice(0, 200);
    // match: format, formation, players on the pitch and on the bench
    out.format = FORMATS[d.format] ? d.format : '';
    out.formation = out.format && FORMATS[out.format].list.includes(d.formation) ? d.formation : '';
    out.xi = (Array.isArray(d.xi) ? d.xi : []).slice(0, 11).map((s) => ({ pos: str(s?.pos, 8), pid: str(s?.pid, 80) }));
    out.bench = (Array.isArray(d.bench) ? d.bench : []).map((x) => str(x, 80)).slice(0, 40);
    // weekly training programme: header, daily routine, session structure, coaching focus, players' strength and weakness
    out.time = str(d.time, 60); out.theme = str(d.theme, 200); out.message = str(d.message, 500);
    out.routine = (Array.isArray(d.routine) ? d.routine : []).slice(0, 30).map((x) => ({ label: str(x?.label, 120), minutes: Number.isFinite(+x?.minutes) && x?.minutes !== '' ? Math.max(0, Math.min(300, Math.round(+x.minutes))) : '', note: str(x?.note, 500) })).filter((x) => x.label);
    out.parts = (Array.isArray(d.parts) ? d.parts : []).slice(0, 12).map((x) => ({ videos: (Array.isArray(x?.videos) ? x.videos : []).map((v) => str(v, 80)).slice(0, 8), label: str(x?.label, 120), minutes: Number.isFinite(+x?.minutes) && x?.minutes !== '' ? Math.max(0, Math.min(300, Math.round(+x.minutes))) : '', what: str(x?.what, 4000), points: str(x?.points, 4000), progression: str(x?.progression, 2000) })).filter((x) => x.label || x.what);
    const fw = d.focusWeek && typeof d.focusWeek === 'object' ? d.focusWeek : {};
    out.focusWeek = Object.fromEntries(['early', 'middle', 'later', 'final'].map((k) => [k, str(fw[k], 300)]));
    out.players = (Array.isArray(d.players) ? d.players : []).slice(0, 80).map((x) => ({ pid: str(x?.pid, 80), strength: str(x?.strength, 300), weakness: str(x?.weakness, 300) })).filter((x) => x.pid);
    // (older programmes) planned sessions
    out.sessions = (Array.isArray(d.sessions) ? d.sessions : []).slice(0, 120).map((s) => ({ day: str(s?.day, 80), focus: str(s?.focus, 40), minutes: Number.isFinite(+s?.minutes) && s?.minutes !== '' ? Math.max(0, Math.min(600, Math.round(+s.minutes))) : '', plan: str(s?.plan, 2000) })).filter((s) => s.day || s.plan);
    out.answers = (Array.isArray(d.answers) ? d.answers : []).slice(0, 40).map((a) => ({ id: str(a?.id, 60), q: str(a?.q, 200), kind: ['short', 'long', 'rating'].includes(a?.kind) ? a.kind : 'long', a: a?.kind === 'rating' ? (score(a?.a) || '') : str(a?.a, 6000) }));
    // goals and assists per player ("og" = own goal by the other team)
    const tally = (v) => (Array.isArray(v) ? v : []).slice(0, 30).map((x) => ({ pid: str(x?.pid, 80), n: Math.max(1, Math.min(20, Math.round(+x?.n || 1))) })).filter((x) => x.pid);
    out.goalsBy = tally(d.goalsBy); out.assistsBy = tally(d.assistsBy);
    out.guests = [...new Set((Array.isArray(d.guests) ? d.guests : []).map((x) => str(x, 60).replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 25);
    out.top = (Array.isArray(d.top) ? d.top : []).slice(0, 10).map((x) => ({ pid: str(x?.pid, 80), g: Math.max(0, Math.round(+x?.g || 0)), a: Math.max(0, Math.round(+x?.a || 0)) })).filter((x) => x.pid);
    out.summary = d.summary && typeof d.summary === 'object' ? Object.fromEntries(['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'sessions', 'avgPresent'].map((k) => [k, Number.isFinite(+d.summary[k]) ? +d.summary[k] : 0])) : null;
    out.review = d.review && typeof d.review === 'object' ? { status: ['reviewed', 'changes'].includes(d.review.status) ? d.review.status : 'reviewed', comment: str(d.review.comment, 2000), at: str(d.review.at, 40), byName: str(d.review.byName, 120), byRole: str(d.review.byRole, 20) } : null;
  }
  if (kind === 'skilltest') {
    out.results = {};
    for (const [k] of SKILLS) {
      const v = d.results?.[k];
      if (!v || !['pass', 'fail'].includes(v.r)) continue;
      out.results[k] = { r: v.r };
      const n = Number(v.n);
      if (v.r === 'fail' && v.n !== '' && v.n !== null && v.n !== undefined && Number.isFinite(n) && n >= 0 && n <= 10000) out.results[k].n = Math.round(n);
    }
    out.date = isDate(d.date) ? d.date : '1970-01-01';
    ['personId', 'note', 'byId', 'byName', 'createdAt', 'sessionId'].forEach((k) => { out[k] = str(d[k], k === 'note' ? 500 : 120); });
  }
  return out;
}

/* ---------------- sign-in & sync (Supabase) ---------------- */
const CFG = window.APP_CONFIG || {};
const CLOUD = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase);
const MAX_OFFLINE_DAYS = 30; // after this long without checking in, the app asks to reconnect before showing data
const FINANCE_KINDS = ['expense', 'plan', 'category', 'review'];
const allowedKinds = (r) => (['admin', 'td'].includes(r) ? null /* everything */ : r === 'coach' ? (k) => !FINANCE_KINDS.includes(k) : () => false);
let sb = null;

const Auth = {
  user: null,     // {id, email}
  profile: null,  // {id, name, email, role}
  checkedAt: null,
  async init() {
    if (!CLOUD) return;
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    this.user = data.session?.user || null;
    this.profile = (await IDB.getMeta('profile')) || null;
    this.checkedAt = (await IDB.getMeta('profileCheckedAt')) || null;
    if (this.profile && this.user && this.profile.id !== this.user.id) this.profile = null;
    sb.auth.onAuthStateChange((_e, session) => { this.user = session?.user || null; });
    if (this.user) await this.refreshProfile();
  },
  lastError: null,
  // Only a phone that HAS checked in before, and not for over 30 days, is asked to reconnect.
  stale() { return CLOUD && !!this.user && !!this.checkedAt && Date.now() - Date.parse(this.checkedAt) > MAX_OFFLINE_DAYS * 864e5; },
  async refreshProfile() {
    if (!CLOUD || !this.user || !navigator.onLine) return;
    const { data, error } = await sb.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
    if (error) {
      // Offline or a passing server problem: keep what we have. A real setup problem: show it.
      const msg = error.message || String(error);
      this.lastError = /fetch|network|timeout|load failed/i.test(msg) ? null : msg;
      if (this.lastError && !this.profile) render();
      return;
    }
    this.lastError = null;
    const before = this.profile?.role;
    this.profile = data || { id: this.user.id, role: 'none' };
    this.checkedAt = nowISO();
    await IDB.setMeta('profile', this.profile);
    await IDB.setMeta('profileCheckedAt', this.checkedAt);
    await purgeForRole(this.profile.role); // access lowered or removed: drop what this person may no longer see
    if (this.profile.role !== before) { await Sync.resetCursor(); render(); Sync.now(); }
    else if (document.querySelector('.offline-lock')) render();
  },
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await this.afterSignIn(data.user);
  },
  async signUp(name, email, password, firstName = '', lastName = '') {
    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name, first_name: firstName, last_name: lastName } } });
    if (error) throw error;
    if (!data.session) throw new Error('Account created. Check your email to confirm it, then sign in.');
    await this.afterSignIn(data.user);
  },
  async afterSignIn(user) {
    const last = await IDB.getMeta('lastUser');
    if (last !== user.id) { await IDB.clear(); recs.clear(); } // one person's data per phone
    await IDB.setMeta('lastUser', user.id);
    this.user = user;
    this.profile = null; this.checkedAt = null;
    await this.refreshProfile();
    await Sync.now();
    if (typeof refreshPush === 'function') refreshPush();
  },
  async signOut() {
    if (sb) await sb.auth.signOut();
    await IDB.clear(); recs.clear();
    this.user = null; this.profile = null; this.checkedAt = null;
  },
};

async function purgeForRole(r) {
  const ok = allowedKinds(r);
  if (ok === null) return;
  const gone = [...recs.values()].filter((x) => !ok(x.kind)).map((x) => x.id);
  if (!gone.length) return;
  gone.forEach((id) => recs.delete(id));
  await IDB.deleteMany(gone);
}

// Errors that will never succeed on retry (permissions, rules, bad data). Anything else is retried.
const PERMANENT_CODES = new Set(['42501', '23514', '23502', '22P02', 'P0001', 'PGRST204', 'PGRST102']);
const isPermanent = (res) => !!res.error && (PERMANENT_CODES.has(res.error.code) || res.status === 403);

// Gallery pictures: full-size pictures go to Supabase Storage (bucket "gallery"); the record keeps a small preview.
// Pictures added without internet wait here and upload on the next sync.
const Gallery = {
  waiting: 0, full: new Map(),
  async outbox() { return (await IDB.getMeta('gallery-outbox')) || {}; },
  async count() { this.waiting = Object.keys(await this.outbox()).length; return this.waiting; },
  async queue(path, dataUrl) { const q = await this.outbox(); q[path] = dataUrl; await IDB.setMeta('gallery-outbox', q); this.waiting = Object.keys(q).length; },
  async upload() {
    if (!CLOUD || !sb || !navigator.onLine) return;
    const q = await this.outbox();
    for (const [path, data] of Object.entries(q)) {
      const blob = await (await fetch(data)).blob();
      const res = await sb.storage.from('gallery').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      const status = Number(res.error?.statusCode || res.error?.status || 0);
      if (res.error && status !== 409 && !/exists|duplicate/i.test(res.error.message || '')) {
        if (status === 403 || status === 400 || /row-level|not allowed|unauthori[sz]ed|mime/i.test(res.error.message || '')) { console.warn('gallery upload refused', path, res.error); }
        else throw new Error(res.error.message || 'Picture upload failed');
      }
      delete q[path]; await IDB.setMeta('gallery-outbox', q); this.waiting = Object.keys(q).length;
    }
  },
  // the full-size picture: from this phone if it is still waiting to upload, otherwise downloaded from Storage
  async fullUrl(g) {
    if (g.img) return g.img;
    if (this.full.has(g.path)) return this.full.get(g.path);
    const q = await this.outbox();
    if (q[g.path]) return q[g.path];
    if (!CLOUD || !sb || !navigator.onLine) return null;
    const { data, error } = await sb.storage.from('gallery').download(g.path);
    if (error || !data) return null;
    const url = URL.createObjectURL(data);
    this.full.set(g.path, url);
    return url;
  },
  async removeFile(path) {
    const q = await this.outbox();
    if (q[path]) { delete q[path]; await IDB.setMeta('gallery-outbox', q); this.waiting = Object.keys(q).length; return; }
    if (CLOUD && sb && navigator.onLine) { try { await sb.storage.from('gallery').remove([path]); } catch (e) { console.warn(e); } }
  },
};

const Sync = {
  state: 'idle', lastSync: null, error: null, timer: null, busy: false, fails: 0,
  PAGE: 1000,
  soon(ms = 1500) { if (!CLOUD) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.now(), ms); },
  async resetCursor() { await IDB.setMeta('cursor2', null); },
  refused() { return [...recs.values()].filter((r) => r.refused); },
  async push() {
    const dirty = [...recs.values()].filter((r) => r.dirty);
    for (let i = 0; i < dirty.length; i += 200) {
      const chunk = dirty.slice(i, i + 200);
      const stamps = new Map(chunk.map((r) => [r.id, r.updatedAt]));
      const row = (r) => ({ id: r.id, kind: r.kind, data: r.data, deleted: r.deleted });
      const res = await sb.from('records').upsert(chunk.map(row));
      if (!res.error) {
        const done = chunk.filter((r) => r.updatedAt === stamps.get(r.id));
        done.forEach((r) => { r.dirty = 0; delete r.refused; });
        await IDB.putMany(done);
        continue;
      }
      if (!isPermanent(res)) throw new Error(res.error.message || 'Upload failed'); // keep everything queued
      // a rule refused something in this batch: send one by one so only the refused record is held back
      for (const r of chunk) {
        const one = await sb.from('records').upsert(row(r));
        if (!one.error) { if (r.updatedAt === stamps.get(r.id)) { r.dirty = 0; delete r.refused; await IDB.putMany([r]); } }
        else if (isPermanent(one)) { r.dirty = 0; r.refused = one.error.message || 'Not allowed'; await IDB.putMany([r]); }
        else throw new Error(one.error.message || 'Upload failed');
      }
    }
  },
  async pull() {
    // Page through changes in (time, id) order so no record is skipped, however many share a time.
    const saved = (await IDB.getMeta('cursor2')) || { ts: '1970-01-01T00:00:00Z' };
    let ts = new Date(Date.parse(saved.ts) - 120000).toISOString(), id = null, newest = saved.ts, changed = false;
    for (;;) {
      let q = sb.from('records').select('*').order('updated_at', { ascending: true }).order('id', { ascending: true }).limit(this.PAGE);
      q = id === null ? q.gt('updated_at', ts) : q.or(`updated_at.gt."${ts}",and(updated_at.eq."${ts}",id.gt."${id}")`);
      const { data, error } = await q;
      if (error) throw error;
      const incoming = [];
      for (const row of data) {
        const local = recs.get(row.id);
        if (local?.dirty || local?.refused) continue; // our own pending change, or one waiting for the user
        if (local && local.updatedAt === row.updated_at && local.deleted === row.deleted) continue;
        const r = { id: row.id, kind: row.kind, data: { ...clean(row.kind, row.data), id: row.id }, deleted: row.deleted, updatedAt: row.updated_at, dirty: 0 };
        recs.set(r.id, r); incoming.push(r);
      }
      if (incoming.length) { await IDB.putMany(incoming); changed = true; }
      if (data.length) { const last = data[data.length - 1]; ts = last.updated_at; id = last.id; if (Date.parse(last.updated_at) > Date.parse(newest)) newest = last.updated_at; }
      if (data.length < this.PAGE) break;
    }
    await IDB.setMeta('cursor2', { ts: newest });
    return changed;
  },
  async now() {
    if (!CLOUD || !Auth.user || !navigator.onLine || this.busy) { updateSyncBadge(); return; }
    if (!['admin', 'td', 'coach'].includes(Auth.profile?.role)) { await Auth.refreshProfile(); if (!['admin', 'td', 'coach'].includes(Auth.profile?.role)) return; }
    this.busy = true; this.state = 'syncing'; updateSyncBadge();
    let changed = false;
    try {
      try { await Gallery.upload(); } catch (e) { console.warn('gallery upload will retry', e); this.galleryError = e.message; }
      await this.push();
      changed = await this.pull();
      this.lastSync = nowISO(); await IDB.setMeta('lastSync', this.lastSync);
      this.state = 'idle'; this.error = null; this.fails = 0;
    } catch (e) {
      console.warn('sync failed', e);
      this.state = 'error'; this.error = e.message || String(e); this.fails++;
    } finally {
      this.busy = false; updateSyncBadge();
      if (changed || this.refused().length) render();
      if (this.state === 'error') this.soon(Math.min(15000 * 2 ** (this.fails - 1), 600000)); // retry with back-off
      else if (R.dirtyCount() || Gallery.waiting) this.soon(Gallery.waiting && !R.dirtyCount() ? 30000 : 1500);
    }
  },
  async dismissRefused(id) {
    // Throw away the refused local version; the shared version (if any) comes back on the next sync.
    recs.delete(id); await IDB.deleteMany([id]); await this.resetCursor(); this.now();
  },
};

function syncText() {
  if (!CLOUD) return { cls: 'local', text: 'This device only' };
  const n = R.dirtyCount() + Gallery.waiting, bad = Sync.refused().length;
  if (bad) return { cls: 'err', text: `${bad} change${bad === 1 ? '' : 's'} refused` };
  if (!navigator.onLine) return { cls: 'off', text: n ? `Offline · ${n} change${n === 1 ? '' : 's'} waiting` : 'Offline' };
  if (Sync.state === 'syncing') return { cls: 'busy', text: 'Syncing…' };
  if (Sync.state === 'error') return { cls: 'err', text: n ? `Not synced · ${n} waiting · retrying` : 'Sync problem · retrying' };
  if (n) return { cls: 'busy', text: `${n} change${n === 1 ? '' : 's'} waiting` };
  return { cls: 'ok', text: `Synced ${timeAgo(Sync.lastSync)}` };
}
function updateSyncBadge() {
  const el = $('#sync');
  if (!el) return;
  const s = syncText();
  el.className = 'sync ' + s.cls;
  el.querySelector('span').textContent = s.text;
}
window.addEventListener('online', () => { updateSyncBadge(); Auth.refreshProfile(); Sync.now(); });
window.addEventListener('offline', updateSyncBadge);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { Auth.refreshProfile(); Sync.now(); } });
setInterval(() => { if (!document.hidden) { Sync.now(); } else updateSyncBadge(); }, 60000);
setInterval(() => { if (!document.hidden) Auth.refreshProfile(); }, 5 * 60000);

async function loadLocal() {
  const all = await IDB.all();
  recs.clear();
  all.forEach((r) => recs.set(r.id, { ...r, data: { ...clean(r.kind, r.data), id: r.id } }));
  Sync.lastSync = await IDB.getMeta('lastSync');
}

/* ---------------- roles ---------------- */
// Local mode (no Supabase): the person using this device is admin. The preview can switch roles.
const ui = { cr: { type: 'all', status: 'all', q: '' }, role: null, view: 'home', month: monthOf(todayISO()), money: 'budget', reportMode: 'month', catFilter: '', personId: null, peopleFilter: 'active', scoutFilter: 'trial', authMode: 'pin' };
const role = () => (CLOUD ? Auth.profile?.role : ui.role) || 'none';
const isAdmin = () => role() === 'admin';
const canFinanceView = () => ['admin', 'td'].includes(role());
const canFinanceEdit = () => role() === 'admin';
const canPeopleEdit = () => ['admin', 'td', 'coach'].includes(role());
const canPeopleDelete = () => ['admin', 'td'].includes(role());
// Staff sign in with a username + PIN. Behind the scenes Supabase knows them as  you+username@yourmail.com
// (built from staffEmailBase in config.js): a real, valid address that is never emailed.
const STAFF_BASE = () => String((window.APP_CONFIG || {}).staffEmailBase || '').trim().toLowerCase();
const staffEmail = (username) => { const [local, domain] = STAFF_BASE().split('@'); return local && domain ? `${local.split('+')[0]}+${cleanUsername(username)}@${domain}` : ''; };
const cleanUsername = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '').slice(0, 30);
const loginEmail = (who) => (String(who).includes('@') ? String(who).trim() : staffEmail(who));
const pinProblem = (pin) => {
  if (!/^\d{6}$/.test(pin || '')) return 'The PIN must be exactly 6 digits.';
  if (/^(\d)\1{5}$/.test(pin)) return 'The PIN cannot be the same digit six times.';
  if ('0123456789012345'.includes(pin) || '9876543210987654'.includes(pin)) return 'The PIN cannot be a run of digits like 123456.';
  return '';
};
const ROLE_NAMES = { admin: 'Admin', td: 'Club director', coach: 'Coach', pending: 'Waiting for approval', disabled: 'No access' };
const me = () => (CLOUD ? { id: Auth.user?.id, name: Auth.profile?.name || Auth.user?.email } : { id: 'local', name: R.get('settings')?.localName || ROLE_NAMES[role()] || 'Admin' });

/* ---------------- small UI kit ---------------- */
function openModal(html, cls = '') {
  $('#modal').innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="backdrop" data-act="modal-close"></div><div class="sheet ${cls}">${html}</div></div>`;
  setTimeout(() => $('#modal input:not([type=checkbox]):not([type=radio]):not([type=file]), #modal select, #modal textarea')?.focus(), 50);
}
function toTop() { window.scrollTo(0, 0); const m = document.querySelector('.body > main'); if (m) m.scrollTop = 0; }
function closeModal() { $('#modal').innerHTML = ''; }
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3000);
}
function tipEl() { let t = $('#tip'); if (!t) { t = document.createElement('div'); t.id = 'tip'; t.setAttribute('role', 'tooltip'); document.body.appendChild(t); } return t; }
function hideTip() { const t = $('#tip'); if (t) t.style.opacity = '0'; }
function showTip(el, x, y) {
  const t = tipEl(); t.textContent = el.dataset.tip; t.style.opacity = '1';
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + 'px';
  t.style.top = Math.max(8, y - h - 12) + 'px';
}
const card = (label, value, cls = '', sub = '') => `<div class="card"><div class="label">${esc(label)}</div><div class="value ${cls}">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
function progress(v, max) {
  const p = max ? Math.min(100, (v / max) * 100) : 0;
  const cls = v > max ? 'over' : p >= 90 ? 'warn' : '';
  return `<div class="bar"><span class="${cls}" style="width:${p.toFixed(1)}%"></span></div>`;
}

async function shareOrDownload(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (mobile && navigator.canShare) {
    try { const file = new File([blob], filename, { type: mime }); if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return true; } }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return true;
}

// Shrink a picture to at most `max` pixels on its longest side (keeps its shape), as a JPEG data URL.
function shrinkPhoto(file, max = 1600, quality = 0.82) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
    img.src = url;
  });
}
// Resize a picked photo to a small square JPEG so it syncs quickly over mobile data.
function readPhoto(file, size = 400, quality = 0.78) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const c = document.createElement('canvas'); c.width = c.height = size;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
    img.src = url;
  });
}
// WhatsApp: opens WhatsApp (app or web) with the message filled in; the person picks the chat or group.
const waLink = (text) => 'https://wa.me/?text=' + encodeURIComponent(text);
const appUrl = () => (/^https?:$/.test(location.protocol) && !window.PREVIEW && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname.replace(/index\.html$/, '') : '');
let fileHandler = null;
function pickFile(accept, handler) { fileHandler = handler; const i = $('#file-input'); i.accept = accept || ''; i.value = ''; i.click(); }

/* Line icons (drawn for this app; stroke follows the text colour) */
const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  players: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.3c2.1.7 3.5 2.6 3.5 5.7"/>',
  scouting: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  money: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10.5h18"/><path d="M15.5 15.5h2.5"/>',
  more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  pin: '<path d="M12 16.5V21"/><path d="M8.5 3h7l-1 6 3 3v2h-11v-2l3-3z"/>',
  note: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
ICON_PATHS.back = '<path d="M14.5 5.5 8 12l6.5 6.5"/>';
ICON_PATHS.calendar = '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>';
ICON_PATHS.trash = '<path d="M4.5 7h15M10 4h4M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>';
ICON_PATHS.clipboard = '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5h6v3H9zM8.5 12h7M8.5 16h5"/>';
ICON_PATHS.edit = '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>';
ICON_PATHS.download = '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>';
ICON_PATHS.x = '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>';
ICON_PATHS.ball = '<circle cx="12" cy="12" r="9"/><path d="m12 7.5 4 2.9-1.5 4.6h-5L8 10.4z"/><path d="M12 3v4.5M16 10.4l4.3-1.4M14.5 15l2.6 3.7M9.5 15l-2.6 3.7M8 10.4 3.7 9"/>';
ICON_PATHS.bell = '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>';
ICON_PATHS.whatsapp = '<path d="M20.5 11.6a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.4a8.5 8.5 0 1 1 15.6-4.5z"/><path d="M9 8.6c.3 2.6 2.2 4.8 4.8 5.6l1.3-1.2 2 .9-.4 1.6c-3.9.2-8-3.7-8-7.7l1.5-.5 1 2z"/>';
const icon = (name, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

/* Handlers registered by each section (finance.js, people.js, app.js) */
const ACTIONS = {}, FORMS = {}, CHANGES = {}, INPUTS = {};

/* ---------------- list picker ----------------
   A bottom sheet with a list to choose from. Used for the match pitch, and on iPhones for every
   dropdown (the iPhone's own dropdown is unreliable inside the app's scrolling page). */
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let pickerDone = null;
function pickFrom({ title = 'Choose', options = [], value = '', search = options.length > 12 }) {
  closePicker();
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.id = 'picker'; box.className = 'picker';
    box.innerHTML = `<div class="picker-bg" data-pick-close></div><div class="picker-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="picker-h"><b>${esc(title)}</b><button class="btn small" data-pick-close>Cancel</button></div>
      ${search ? '<input type="search" class="picker-q" placeholder="Search" aria-label="Search the list">' : ''}
      <div class="picker-list" role="listbox">${options.map((o) => o.group != null ? `<div class="picker-g">${esc(o.group)}</div>`
        : `<button type="button" role="option" aria-selected="${String(o.value) === String(value)}" class="picker-o ${String(o.value) === String(value) ? 'on' : ''}" data-v="${esc(o.value)}" ${o.disabled ? 'disabled' : ''} data-n="${esc(String(o.label).toLowerCase())}"><span>${esc(o.label)}</span>${o.note ? `<span class="muted small">${esc(o.note)}</span>` : ''}${String(o.value) === String(value) ? icon('check') : ''}</button>`).join('')}</div></div>`;
    document.body.appendChild(box);
    pickerDone = (v) => { pickerDone = null; box.remove(); resolve(v); };
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-pick-close]')) return pickerDone(undefined);
      const b = e.target.closest('.picker-o'); if (b && !b.disabled) pickerDone(b.dataset.v);
    });
    const q = box.querySelector('.picker-q');
    q?.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); box.querySelectorAll('.picker-o').forEach((b) => { b.hidden = !!t && !b.dataset.n.includes(t); }); box.querySelectorAll('.picker-g').forEach((g) => { g.hidden = !!t; }); });
    requestAnimationFrame(() => { box.classList.add('open'); (box.querySelector('.picker-o.on') || box.querySelector('.picker-o'))?.scrollIntoView({ block: 'center' }); });
  });
}
function closePicker() { if (pickerDone) pickerDone(undefined); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pickerDone) { e.stopPropagation(); closePicker(); } }, true);
async function pickForSelect(sel) {
  const options = [];
  for (const el of sel.children) {
    if (el.tagName === 'OPTGROUP') { options.push({ group: el.label }); for (const o of el.children) options.push({ value: o.value, label: o.textContent, disabled: o.disabled }); }
    else if (el.tagName === 'OPTION') options.push({ value: el.value, label: el.textContent, disabled: el.disabled });
  }
  const lab = sel.getAttribute('aria-label') || sel.closest('label')?.childNodes[0]?.textContent?.trim() || 'Choose';
  const v = await pickFrom({ title: lab, options, value: sel.value });
  if (v === undefined || v === sel.value) return;
  sel.value = v;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
if (IOS) {
  document.documentElement.classList.add('ios');
  let start = null;
  document.addEventListener('touchstart', (e) => { const s = e.target.closest('select'); start = s ? { s, x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const s = e.target.closest('select');
    if (!s || !start || start.s !== s || s.disabled || s.multiple) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) return; // it was a scroll, not a tap
    e.preventDefault(); // stop the iPhone's own picker
    document.activeElement?.blur?.();
    pickForSelect(s);
  }, { passive: false });
}

/* ---------------- calendar ----------------
   Replaces the phone's and browser's own date pickers (slow and old-looking) with one calendar:
   a month of days, tap the month name to jump to any month or year, Today and Clear. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
let calState = null;
function openCalendar(input) {
  closeCalendar(); closePicker();
  const month = input.type === 'month';
  const v = input.value || '', today = todayISO();
  const base = month ? (/^\d{4}-\d{2}$/.test(v) ? v + '-01' : today) : (isDate(v) ? v : today);
  calState = { input, month, y: +base.slice(0, 4), m: +base.slice(5, 7) - 1, view: month ? 'months' : 'days', min: input.min || '', max: input.max || '' };
  const box = document.createElement('div');
  box.id = 'calendar'; box.className = 'picker cal';
  box.innerHTML = `<div class="picker-bg" data-cal="close"></div><div class="picker-sheet cal-sheet" role="dialog" aria-modal="true" aria-label="${esc(calLabel(input))}"></div>`;
  document.body.appendChild(box);
  box.addEventListener('click', calClick);
  drawCalendar();
  requestAnimationFrame(() => box.classList.add('open'));
}
function calLabel(input) {
  return input.getAttribute('aria-label') || input.closest('label')?.childNodes[0]?.textContent?.trim() || (input.type === 'month' ? 'Choose a month' : 'Choose a date');
}
function drawCalendar() {
  const s = calState; if (!s) return;
  const sheet = document.querySelector('#calendar .cal-sheet'); if (!sheet) return;
  const cur = s.input.value, today = todayISO(), out = (iso) => (s.min && iso < s.min) || (s.max && iso > s.max);
  let body = '';
  if (s.view === 'days') {
    const first = new Date(s.y, s.m, 1), lead = (first.getDay() + 6) % 7, days = new Date(s.y, s.m + 1, 0).getDate();
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const iso = isoOf(s.y, s.m, d);
      cells += `<button type="button" class="cal-d ${iso === cur ? 'on' : ''} ${iso === today ? 'today' : ''}" data-cal="day" data-v="${iso}" ${out(iso) ? 'disabled' : ''} aria-label="${d} ${MONTHS[s.m]} ${s.y}" ${iso === cur ? 'aria-pressed="true"' : ''}>${d}</button>`;
    }
    body = `<div class="cal-h"><button type="button" class="cal-nav" data-cal="prev" aria-label="Previous month">‹</button>
        <button type="button" class="cal-title" data-cal="years" aria-label="Choose month and year">${MONTHS[s.m]} ${s.y} <span aria-hidden="true">▾</span></button>
        <button type="button" class="cal-nav" data-cal="next" aria-label="Next month">›</button></div>
      <div class="cal-w" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
      <div class="cal-g">${cells}</div>`;
  } else {
    const yNow = new Date().getFullYear(), years = [];
    for (let y = yNow + 5; y >= 1950; y--) years.push(y);
    body = `<div class="cal-h"><b class="cal-title static">${s.month ? 'Choose a month' : 'Month and year'}</b></div>
      <div class="cal-my"><div class="cal-years" role="listbox" aria-label="Year">${years.map((y) => `<button type="button" class="cal-y ${y === s.y ? 'on' : ''}" data-cal="year" data-v="${y}">${y}</button>`).join('')}</div>
        <div class="cal-months" role="listbox" aria-label="Month">${MONTHS.map((mn, i) => { const iso = isoOf(s.y, i, 1), on = s.month ? cur === iso.slice(0, 7) : i === s.m; return `<button type="button" class="cal-m ${on ? 'on' : ''}" data-cal="mon" data-v="${i}" ${s.month && out(iso.slice(0, 7)) ? 'disabled' : ''}>${mn.slice(0, 3)}</button>`; }).join('')}</div></div>`;
  }
  sheet.innerHTML = `${body}<div class="cal-f">
      <button type="button" class="btn small" data-cal="today">${s.month ? 'This month' : 'Today'}</button>
      ${!s.input.required && cur ? '<button type="button" class="btn small" data-cal="clear">Clear</button>' : ''}
      <span class="grow"></span><button type="button" class="btn small" data-cal="close">Cancel</button></div>`;
  if (s.view !== 'days') sheet.querySelector('.cal-y.on')?.scrollIntoView({ block: 'center' });
}
function calSet(v) {
  const s = calState; if (!s) return;
  const input = s.input; closeCalendar();
  if (input.value === v) return;
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
function calClick(e) {
  const b = e.target.closest('[data-cal]'); if (!b || b.disabled) return;
  const s = calState, a = b.dataset.cal;
  if (a === 'close') return closeCalendar();
  if (a === 'prev' || a === 'next') { s.m += a === 'next' ? 1 : -1; if (s.m < 0) { s.m = 11; s.y--; } if (s.m > 11) { s.m = 0; s.y++; } return drawCalendar(); }
  if (a === 'years') { s.view = 'months'; return drawCalendar(); }
  if (a === 'year') { s.y = +b.dataset.v; return drawCalendar(); }
  if (a === 'mon') { s.m = +b.dataset.v; if (s.month) return calSet(isoOf(s.y, s.m, 1).slice(0, 7)); s.view = 'days'; return drawCalendar(); }
  if (a === 'day') return calSet(b.dataset.v);
  if (a === 'today') return calSet(s.month ? todayISO().slice(0, 7) : todayISO());
  if (a === 'clear') return calSet('');
}
function closeCalendar() { document.getElementById('calendar')?.remove(); calState = null; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && calState) { e.stopPropagation(); closeCalendar(); } }, true);
{
  const isCal = (t) => t?.matches?.('input[type=date], input[type=month]') && !t.disabled && !t.readOnly;
  let start = null;
  document.addEventListener('touchstart', (e) => { start = isCal(e.target) ? { t: e.target, x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!start || start.t !== e.target || !isCal(e.target)) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) return; // a scroll, not a tap
    e.preventDefault(); document.activeElement?.blur?.(); openCalendar(e.target);
  }, { passive: false });
  // mouse: open the calendar on click; typing a date with the keyboard still works
  document.addEventListener('mousedown', (e) => { if (isCal(e.target) && e.button === 0) { e.preventDefault(); openCalendar(e.target); } }, true);
  document.addEventListener('click', (e) => { if (isCal(e.target) && e.detail > 0) e.preventDefault(); }, true);
}
