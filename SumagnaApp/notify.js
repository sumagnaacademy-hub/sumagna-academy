'use strict';
/*
 * Sumagna Academy app: alerts.
 * Alerts are worked out from the shared records (so they work offline and need no extra server):
 * new trialists, trials ending or waiting for a decision, new trial reports, budgets waiting for review
 * and the director's decisions. Each alert can be shared to WhatsApp in one tap.
 * Phone notifications appear when new alerts arrive while the app is open or in the background.
 */

const seen = new Set();      // alerts this person has read (kept on this phone)
const notified = new Set();  // alerts already shown as a phone notification
async function loadAlertState() {
  pushOn = !!(await IDB.getMeta('pushOn'));
  (await IDB.getMeta('seenAlerts') || []).forEach((id) => seen.add(id));
  (await IDB.getMeta('notifiedAlerts') || []).forEach((id) => notified.add(id));
}
const saveSeen = () => IDB.setMeta('seenAlerts', [...seen].slice(-800));
const saveNotified = () => IDB.setMeta('notifiedAlerts', [...notified].slice(-800));

function buildAlerts() {
  const out = [], t = todayISO(), myId = me().id, recent = (iso, days) => iso && daysBetween(String(iso).slice(0, 10), t) <= days;
  for (const p of people()) {
    if (isTrialist(p) && p.trialEnd) {
      const left = daysBetween(t, p.trialEnd);
      if (left < 0) out.push({ id: `due-${p.id}-${p.trialEnd}`, level: 'urgent', title: `Decision needed: ${p.name}`, body: `Trial ended ${fmtDate(p.trialEnd, true)} (${-left} day${left === -1 ? '' : 's'} ago). Sign, extend or mark not selected.`, date: p.trialEnd, go: { person: p.id } });
      else if (left <= 2) out.push({ id: `ending-${p.id}-${p.trialEnd}`, level: 'warn', title: `Trial ending: ${p.name}`, body: left === 0 ? 'Today is the last day of the trial.' : `Trial ends ${fmtDate(p.trialEnd, true)} (${left} day${left === 1 ? '' : 's'} left).`, date: addDays(p.trialEnd, -2), go: { person: p.id } });
    }
    if (p.trialStart && recent(p.createdAt, 14) && (p.createdById ? p.createdById !== myId : p.createdBy !== me().name)) {
      out.push({ id: `new-${p.id}`, level: 'info', title: `New trialist: ${p.name}`, body: [plainBio(p), `Trial ${fmtDate(p.trialStart)} – ${p.trialEnd ? fmtDate(p.trialEnd, true) : 'open'}`, p.createdBy ? `added by ${p.createdBy}` : ''].filter(Boolean).join(' · '), date: String(p.createdAt).slice(0, 10), go: { person: p.id } });
    }
  }
  for (const r of R.all('report')) {
    const p = person(r.personId);
    if (!p || r.authorId === myId || !recent(r.createdAt || r.date, 7)) continue;
    const avg = overall(cornerAverages([r]));
    out.push({ id: `rep-${r.id}`, level: 'info', title: `New ${r.stage === 'trial' ? 'trial' : 'progress'} report: ${p.name}`, body: [r.authorName ? `by ${r.authorName}` : '', avg ? `average ${avg.toFixed(1)}/5` : '', r.recommendation ? `recommends: ${RECS[r.recommendation] || ''}` : ''].filter(Boolean).join(' · '), date: String(r.createdAt || r.date).slice(0, 10), go: { person: p.id } });
  }
  if (canFinanceView()) {
    for (const p of R.all('plan')) {
      const s = reviewState(p.month);
      if (s.state === 'waiting' && role() === 'td') out.push({ id: `review-${p.month}-${p.review.at}`, level: 'warn', title: `${monthLabel(p.month)} budget ready for your review`, body: `${money(planned(p.month))}${p.review.by ? ` · sent by ${p.review.by}` : ''}${p.review.message ? ` · “${p.review.message}”` : ''}`, date: p.review.at.slice(0, 10), go: { month: p.month } });
      if (['approved', 'changes'].includes(s.state) && isAdmin() && s.rv.byId !== myId && recent(s.rv.at, 30)) out.push({ id: `decided-${p.month}-${s.rv.at}`, level: s.state === 'approved' ? 'info' : 'warn', title: s.state === 'approved' ? `${monthLabel(p.month)} budget approved` : `Changes requested: ${monthLabel(p.month)} budget`, body: `${s.rv.byName || 'Director'}${s.rv.comment ? `: “${s.rv.comment}”` : ''}`, date: s.rv.at.slice(0, 10), go: { month: p.month } });
    }
  }
  for (const r of R.all('creport')) {
    const t = crTitle(r);
    if (isLead() && r.status === 'submitted' && !isMine(r)) out.push({ id: `cr-${r.id}-${r.submittedAt}`, level: 'warn', title: `Coach report to read: ${t}`, body: [r.authorName ? `from ${r.authorName}` : '', REPORT_TYPES[r.type], fmtDate(r.date, true)].filter(Boolean).join(' · '), date: String(r.submittedAt || r.date).slice(0, 10), go: { creport: r.id } });
    if (isMine(r) && r.review && r.status === 'changes') out.push({ id: `crc-${r.id}-${r.review.at}`, level: 'warn', title: `Changes asked: ${t}`, body: `${r.review.byName || 'Club director'}${r.review.comment ? `: “${r.review.comment}”` : ''}`, date: String(r.review.at).slice(0, 10), go: { creport: r.id } });
    if (isMine(r) && r.review && r.status === 'reviewed' && !isLead() && recent(r.review.at, 14)) out.push({ id: `crr-${r.id}-${r.review.at}`, level: 'info', title: `Report read: ${t}`, body: `${r.review.byName || 'Club director'}${r.review.comment ? `: “${r.review.comment}”` : ''}`, date: String(r.review.at).slice(0, 10), go: { creport: r.id } });
  }
  const rank = { urgent: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || b.date.localeCompare(a.date));
}
function plainBio(p) { const age = ageOn(p.dob); return [age !== null ? `${age} yrs` : '', p.position, p.foot ? p.foot + ' foot' : '', p.region].filter(Boolean).join(', '); }
const unreadAlerts = () => buildAlerts().filter((a) => !seen.has(a.id));

/* ---------------- WhatsApp ---------------- */
// where to find an item in the app, written out for WhatsApp ("In the app: Scouting → Kojo Mensah")
function inAppPath(go) {
  if (go?.person) { const p = person(go.person); if (p) return `${isTrialist(p) || p.status === 'not-selected' ? 'Scouting' : 'Players'} → ${p.name}`; }
  if (go?.month) return `Finances → Budget → ${monthLabel(go.month)}`;
  if (go?.creport) { const r = R.get(go.creport); if (r) return `Reports → ${crTitle(r)}`; }
  return '';
}
const goHash = (go) => (go?.person ? '#person-' + go.person : go?.month ? '#budget-' + go.month : go?.creport ? '#creport-' + go.creport : '');
function alertText(a) {
  const path = inAppPath(a.go);
  return `*${club().name || 'Sumagna Academy'}*\n${a.title}\n${a.body}${path ? `\n\nIn the app: ${path}` : ''}${appUrl() ? `\nLink: ${appUrl()}${goHash(a.go)}` : ''}`;
}
function summaryText(list) {
  return `*${club().name || 'Sumagna Academy'}: updates ${fmtDate(todayISO(), true)}*\n` + list.map((a) => `• ${a.title}: ${a.body}`).join('\n') + `\n\nOpen the Sumagna app and tap the bell to see these.${appUrl() ? `\nLink: ${appUrl()}` : ''}`;
}

/* ---------------- views ---------------- */
function alertItem(a, opts = {}) {
  return `<li class="alert ${a.level} ${seen.has(a.id) ? '' : 'unread'}">
    <button class="alert-main" data-act="alert-open" data-id="${esc(a.id)}"><span class="dot" aria-hidden="true"></span>
      <span class="alert-t"><b>${esc(a.title)}</b><span class="tx-sub">${esc(a.body)}</span></span></button>
    ${opts.share !== false ? `<button class="btn small wa" data-act="wa-alert" data-id="${esc(a.id)}" aria-label="Share “${esc(a.title)}” on WhatsApp">${icon('whatsapp')}<span>Share</span></button>` : ''}
  </li>`;
}
function alertsModal() {
  const list = buildAlerts();
  const unread = list.filter((a) => !seen.has(a.id));
  const shareList = list.filter((a) => a.level !== 'info' || !seen.has(a.id)).slice(0, 15);
  openModal(`<div class="panel-h"><h2>Alerts</h2><div class="actions" style="margin:0">${unread.length ? '<button class="btn small" data-act="alerts-read">Mark all read</button>' : ''}<button class="btn small" data-act="modal-close">Close</button></div></div>
    ${list.length ? `<ul class="alerts">${list.map((a) => alertItem(a)).join('')}</ul>
      <div class="actions"><button class="btn wa" data-act="wa-summary" data-unread="1">${icon('whatsapp')} Send summary to WhatsApp</button></div>`
      : '<p class="muted">Nothing new. You will see new trialists, trials ending, new reports and budget reviews here.</p>'}
    ${notifySetupLine()}`, 'wide');
}
// A bell switch: notifications on or off for this phone
function notifySwitch(on, act, note, disabled = false) {
  return `<div class="notif-row"><span class="notif-ic ${on ? 'on' : ''}">${icon('bell')}</span>
    <div class="grow"><b>Notifications on this phone: ${on ? 'On' : 'Off'}</b><div class="muted small">${note}</div></div>
    <button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="Notifications on this phone" data-act="${act}" ${disabled ? 'disabled' : ''}><span></span></button></div>`;
}
function notifySetupLine() {
  if (pushReady()) {
    if (isIOS() && !isInstalled()) return notifySwitch(false, 'push-on', 'On iPhone, first add the app to your Home Screen (Safari → Share → <i>Add to Home Screen</i>), then open it from there and switch this on.', true);
    if (Notification.permission === 'denied') return notifySwitch(false, 'push-on', `Blocked. To allow them, open ${isIOS() ? 'Settings → Notifications → Sumagna' : 'the phone or browser settings for this app'} and allow notifications.`, true);
    const on = Notification.permission === 'granted' && pushOn;
    return notifySwitch(on, on ? 'push-off' : 'push-on', on ? 'New trialists, reports and budget reviews arrive even when the app is closed.' : 'Switch on to get new trialists, reports and budget reviews, even when the app is closed.');
  }
  if (!('Notification' in window)) return '';
  if (Notification.permission === 'denied') return notifySwitch(false, 'notify-enable', 'Blocked in your browser settings.', true);
  const on = Notification.permission === 'granted';
  return notifySwitch(on, on ? 'notify-info' : 'notify-enable', on ? 'Shown while the app is open. To stop them, block notifications for this site in the browser settings.' : 'Switch on to see alerts while the app is open.');
}
function attentionSection() {
  const list = buildAlerts().filter((a) => a.level !== 'info');
  if (!list.length) return '';
  return `<section class="panel attention"><div class="panel-h"><h3>Needs attention (${list.length})</h3>
      <button class="btn small wa" data-act="wa-summary">${icon('whatsapp')} Send all to WhatsApp</button></div>
    <ul class="alerts">${list.map((a) => alertItem(a)).join('')}</ul></section>`;
}

/* ---------------- push notifications (arrive even when the app is closed) ---------------- */
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const pushReady = () => CLOUD && !!CFG.vapidPublicKey && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushOn = false;
function keyBytes(b64) { const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0)); }
async function saveSubscription(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: Auth.user.id, device: navigator.userAgent.slice(0, 200) }, { onConflict: 'endpoint' });
  if (error) throw error;
}
async function enablePush() {
  if (!pushReady()) return false;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications were not allowed. You can change this in the phone settings.'); return false; }
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(CFG.vapidPublicKey) }));
  await saveSubscription(sub);
  pushOn = true; await IDB.setMeta('pushOn', true);
  return true;
}
// Keep this phone's registration up to date (it can change) and linked to whoever is signed in.
async function refreshPush() {
  if (!pushReady() || !Auth.user || Notification.permission !== 'granted' || !navigator.onLine) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await saveSubscription(sub); pushOn = true; }
  } catch (e) { console.warn('push refresh failed', e); }
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) { if (sb && Auth.user) await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
  } catch (e) { console.warn('push off failed', e); }
  pushOn = false; await IDB.setMeta('pushOn', false);
}

/* ---------------- phone notifications ---------------- */
let lastNotifyCheck = 0;
async function notifyNew() {
  if (Date.now() - lastNotifyCheck < 5000) return;
  lastNotifyCheck = Date.now();
  if (!('Notification' in window) || Notification.permission !== 'granted' || pushOn) return;
  const fresh = unreadAlerts().filter((a) => !notified.has(a.id));
  if (!fresh.length) return;
  fresh.forEach((a) => notified.add(a.id)); saveNotified();
  const reg = await navigator.serviceWorker?.getRegistration?.();
  const show = (title, body, tag) => (reg ? reg.showNotification(title, { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' }) : new Notification(title, { body, tag, icon: 'icons/icon-192.png' }));
  try {
    if (fresh.length <= 3) for (const a of fresh) await show(a.title, a.body, a.id);
    else await show(`${fresh.length} new alerts`, fresh.slice(0, 3).map((a) => a.title).join(' · '), 'many');
  } catch (e) { console.warn('notification failed', e); }
}

Object.assign(ACTIONS, {
  'push-on': async () => {
    try { if (await enablePush()) toast('Notifications are on for this device'); } catch (e) { toast('Could not turn on notifications: ' + (e.message || e)); }
    if ($('#modal .modal')) alertsModal(); render();
  },
  'notify-info': () => toast('To turn these off, block notifications for this site in your browser settings'),
  'push-off': async () => { await disablePush(); toast('Notifications turned off for this device'); if ($('#modal .modal')) alertsModal(); render(); },
  alerts: () => alertsModal(),
  'alerts-read': async () => { buildAlerts().forEach((a) => seen.add(a.id)); await saveSeen(); closeModal(); render(); },
  'alert-open': async (el) => {
    const a = buildAlerts().find((x) => x.id === el.dataset.id); if (!a) return;
    seen.add(a.id); await saveSeen(); closeModal();
    if (a.go?.person) { const p = person(a.go.person); ui.view = isTrialist(p) || p.status === 'not-selected' ? 'scouting' : 'players'; ui.personId = p.id; }
    if (a.go?.month) { ui.view = 'money'; ui.money = 'budget'; ui.month = a.go.month; ui.personId = null; }
    if (a.go?.creport) { ui.view = 'creports'; ui.cr = { type: 'all', status: 'all', q: '', open: a.go.creport }; ui.personId = null; }
    render(); toTop();
  },
  'notify-enable': async () => {
    try { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Phone notifications are on' : 'Notifications were not allowed'); } catch { toast('This browser cannot show notifications'); }
    closeModal(); lastNotifyCheck = 0; await loadAlertState(); buildAlerts().forEach((a) => notified.add(a.id)); saveNotified(); render();
  },
});
