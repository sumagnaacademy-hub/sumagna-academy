'use strict';
/* Sumagna Academy app: shell, sign-in, Home, More (users, club settings), events and start-up. */

const TABS = () => [
  ['home', 'home', 'Home'],
  ['players', 'players', 'Players'],
  ['scouting', 'scouting', 'Scouting'],
  ...(canPeopleEdit() ? [['creports', 'clipboard', 'Reports']] : []),
  ...(canFinanceView() ? [['money', 'money', 'Finances']] : []),
  ['more', 'more', 'More'],
];

function render() {
  const app = $('#app');
  hideTip();
  if (CLOUD && !Auth.user) { app.innerHTML = viewSignIn(); return; }
  if (CLOUD && Auth.lastError && !Auth.profile) { app.innerHTML = viewSetupProblem(); return; }
  if (CLOUD && Auth.stale()) { app.innerHTML = viewReconnect(); return; }
  if (CLOUD && !['admin', 'td', 'coach'].includes(role())) { app.innerHTML = viewWaiting(); return; }
  if (!TABS().some(([v]) => v === ui.view) && !(ui.view === 'memories' && canPeopleEdit())) ui.view = 'home'; // Club memories is a page without its own tab
  const views = { home: viewHome, players: viewPlayers, scouting: viewScouting, creports: viewCreports, memories: viewMemories, money: viewMoney, more: viewMore };
  const s = syncText(), c = club(), unread = unreadAlerts().length;
  const keepY = document.querySelector('.body > main')?.scrollTop || 0;
  app.innerHTML = `<div class="shell">
    <div class="bar-wrap"><header class="top">
      <div class="brand"><img class="hlogo" src="${esc(c.logo || CLUB.logo)}" alt=""><span class="name">${esc(c.name || CLUB.name)}</span></div>
      <div class="top-r"><button class="bell" data-act="alerts" aria-label="Alerts${unread ? `, ${unread} new` : ''}">${icon('bell')}${unread ? `<span class="badge-n">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
        <button id="sync" class="sync ${s.cls}" data-act="sync-now" title="Sync status"><i></i><span>${esc(s.text)}</span></button>
        ${CLOUD ? `<button class="acct" data-act="account" aria-label="Your account and sign out" title="${esc(me().name || '')}">${esc(initials(me().name || Auth.user?.email))}</button>` : ''}</div>
    </header></div>
    <div class="body">
      <nav class="tabs">${TABS().map(([v, ic, label]) => `<button class="${ui.view === v ? 'on' : ''}" data-act="view" data-v="${v}">${icon(ic, 'ic')}<span>${label}</span></button>`).join('')}</nav>
      <main><div class="main-in">${views[ui.view]()}</div></main>
    </div></div>
    ${fab()}`;
  if (keepY) { const mn = document.querySelector('.body > main'); if (mn) mn.scrollTop = keepY; }
  notifyNew();
}
function fab() {
  if (ui.personId) return '';
  if (ui.view === 'money' && canFinanceEdit() && ui.money === 'spent') return '<button class="fab" data-act="tx-new">＋ Add expense</button>';
  return '';
}

/* ---------------- sign-in ---------------- */
function viewSignIn() {
  const mode = ui.authMode; // 'pin' (staff, default) | 'email' (owner) | 'up' (owner's first account)
  const head = `<div class="logo"><img class="biglogo" src="${esc(CLUB.logo)}" alt=""></div><h1>${esc(CLUB.name)}</h1>`;
  if (mode === 'up') {
    return `<div class="center"><div class="box">${head}
      <p class="muted" style="text-align:center">Owner's first-time setup. Staff don't do this: the admin creates their username and PIN.</p>
      <form data-form="sign-up">
        <div class="row2"><label>First name<input name="firstName" required maxlength="40" autocomplete="given-name"></label><label>Last name<input name="lastName" required maxlength="40" autocomplete="family-name"></label></div>
        <label>Email<input name="email" type="email" required autocomplete="email"></label>
        <label>Password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        <button class="btn primary block">Create owner account</button>
      </form>
      <p class="small" style="text-align:center;margin-top:1rem"><button class="link" data-act="auth-mode" data-m="email">Back to sign in</button></p></div></div>`;
  }
  if (mode === 'email') {
    return `<div class="center"><div class="box">${head}
      <form data-form="sign-in">
        <label>Email<input name="who" type="email" required autocomplete="email"></label>
        <label>Password<input name="secret" type="password" required autocomplete="current-password"></label>
        <button class="btn primary block">Sign in</button>
      </form>
      <p class="small" style="text-align:center;margin-top:1rem"><button class="link" data-act="auth-mode" data-m="pin">Sign in with username and PIN</button> · <button class="link" data-act="auth-mode" data-m="up">First-time setup</button></p></div></div>`;
  }
  return `<div class="center"><div class="box">${head}
    <form data-form="sign-in" class="pin-form">
      <label>Username<input name="who" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
      <label>PIN<input name="secret" type="password" inputmode="numeric" pattern="[0-9]*" minlength="6" maxlength="6" required autocomplete="current-password" class="pin-in" aria-label="6-digit PIN"></label>
      <button class="btn primary block">Sign in</button>
    </form>
    <p class="muted small" style="text-align:center;margin-top:1rem">Your username and 6-digit PIN come from the admin. You need internet the first time you sign in on a device; after that the app works offline.</p>
    <p class="small" style="text-align:center"><button class="link" data-act="auth-mode" data-m="email">Owner: sign in with email</button></p>
  </div></div>`;
}
function viewWaiting() {
  const r = role();
  return `<div class="center"><div class="box" style="text-align:center">
    <div class="logo"><img class="biglogo" src="${esc(CLUB.logo)}" alt=""></div>
    <h2>${r === 'disabled' ? 'Your access has been switched off' : 'Waiting for approval'}</h2>
    <p class="muted">${r === 'disabled' ? 'Ask the admin if you think this is a mistake.' : `Signed in as <b>${esc(Auth.user?.email)}</b>. Ask the admin to approve your account and choose your role.`}</p>
    <div class="actions" style="justify-content:center"><button class="btn primary" data-act="check-approval">Check again</button><button class="btn" data-act="sign-out">Sign out</button></div>
  </div></div>`;
}

function viewSetupProblem() {
  const e = Auth.lastError || '';
  const hint = /permission denied/i.test(e)
    ? 'Signed-in users have not been given permission to use the tables. In Supabase, open <b>SQL Editor</b>, paste in all of the latest <b>supabase-setup.sql</b> and press <b>Run</b>. Then tap Try again.'
    : /relation|does not exist|schema cache|PGRST20/i.test(e)
    ? 'The database tables are missing. In Supabase, open <b>SQL Editor</b>, paste in all of <b>supabase-setup.sql</b> and press <b>Run</b>. Then tap Try again.'
    : /JWT|apikey|api key|Invalid API key|401/i.test(e)
      ? 'The key in <b>config.js</b> does not match this Supabase project. Copy the <b>Publishable key</b> and <b>Project URL</b> again (SETUP-SUPABASE.md, step 4).'
      : 'Check that <b>supabase-setup.sql</b> has been run in this Supabase project and that <b>config.js</b> has the right Project URL and key.';
  return `<div class="center"><div class="box" style="text-align:center">
    <div class="logo"><img class="biglogo" src="${esc(CLUB.logo)}" alt=""></div>
    <h2>Signed in, but your account details could not be loaded</h2>
    <p class="muted">${hint}</p>
    <p class="muted small">Message from Supabase: <code>${esc(e)}</code></p>
    <div class="actions" style="justify-content:center"><button class="btn primary" data-act="check-approval">Try again</button><button class="btn" data-act="sign-out">Sign out</button></div>
  </div></div>`;
}
function viewReconnect() {
  return `<div class="center"><div class="box offline-lock" style="text-align:center">
    <div class="logo"><img class="biglogo" src="${esc(CLUB.logo)}" alt=""></div>
    <h2>Please connect to the internet</h2>
    <p class="muted">This phone has not checked in for over ${MAX_OFFLINE_DAYS} days. Connect once so the app can confirm your access; then it works offline again.</p>
    <div class="actions" style="justify-content:center"><button class="btn primary" data-act="check-approval">Try again</button><button class="btn" data-act="sign-out">Sign out</button></div>
  </div></div>`;
}
function accountModal() {
  const name = me().name || '', roleName = ROLE_NAMES[role()] || role();
  openModal(`<div class="prof-head"><span class="av-big av-none" aria-hidden="true">${esc(initials(name || Auth.user?.email))}</span><div><h2>${esc(name)}</h2></div></div>
    ${CLOUD ? `<p><b>Email:</b> ${esc(Auth.user?.email || '—')}</p>` : ''}
    <p><b>Role:</b> ${esc(roleName)}</p>
    ${CLOUD ? `<p><b>Sync:</b> ${esc(syncText().text)}. Last full sync ${esc(timeAgo(Sync.lastSync))}.</p>` : ''}
    <div class="actions"><button class="btn" data-act="sync-now">Sync now</button><span class="grow"></span><button class="btn danger" data-act="sign-out">Log out</button></div>
    <p class="muted small" style="margin-top:1rem">Logging out removes Sumagna data from this device. Log out on any shared or borrowed phone.</p>`);
}

/* ---------------- home ---------------- */
function viewHome() {
  const ps = people(), active = ps.filter((p) => p.status === 'active'), trial = ps.filter(isTrialist);
  const due = trial.filter((p) => trialInfo(p)?.due);
  const m = monthOf(todayISO());
  const reps = R.all('report').sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date));
  const repsMonth = reps.filter((r) => monthOf(r.date) === m).length;
  const bdays = active.filter((p) => p.dob && p.dob.slice(5, 7) === m.slice(5, 7)).sort((a, b) => a.dob.slice(8).localeCompare(b.dob.slice(8)));
  let h = !CLOUD && isAdmin() && !window.PREVIEW ? `<div class="banner info"><span class="grow"><b>Sign-in is switched off.</b> This copy isn't connected to the shared database yet, so there are no accounts and data stays on this device. Follow SETUP-SUPABASE.md and fill in config.js to turn on sign-in for you and your staff.</span></div>` : '';
  h += `<section class="hello"><h2>Hello${CLOUD && Auth.profile?.name ? ', ' + esc(String(Auth.profile.name).trim().split(/\s+/)[0]) : ''}</h2><p class="muted">${esc(ROLE_NAMES[role()] || '')}${!CLOUD ? ' · using this device only' : ''}</p></section>
    <div class="cards">
      ${card('Players', String(active.length), '', '<button class="link" data-act="view" data-v="players">Open ›</button>')}
      ${card('On trial', String(trial.length), '', '<button class="link" data-act="view" data-v="scouting">Open ›</button>')}
      ${card('Decisions due', String(due.length), due.length ? 'warn' : '', 'trials ending soon')}
      ${card('Reports this month', String(repsMonth))}
    </div>`;
  h += attentionSection();
  h += memoriesHomeCard();
  if (canFinanceView() && R.get('settings')) {
    const sp = spent(m), pl = planned(m);
    h += `<section class="panel"><div class="panel-h"><h3>Finances: ${esc(monthName(m))}</h3><button class="link" data-act="view" data-v="money">Open ›</button></div>
      <div class="fin-mini"><div><div class="label">Spent</div><div class="hero-n sm">${money(sp)}</div></div>${pl ? `<div class="grow">${progress(sp, pl)}<div class="muted small">${pct(sp, pl)}% of the ${money(pl)} budget · ${sp > pl ? money(sp - pl) + ' over' : money(pl - sp) + ' left'}</div></div>` : '<div class="muted small">No budget this month yet.</div>'}</div></section>`;
  }
  h += `<section class="panel"><h3>Latest reports</h3>${reps.length ? `<ul class="txlist">${reps.slice(0, 6).map((r) => { const p = person(r.personId); if (!p) return ''; const avg = overall(cornerAverages([r])); return `<li class="tx click" data-act="go-person" data-id="${esc(p.id)}">
      ${avatar(p, 'av-sm')}<div class="tx-main"><div class="tx-cat">${esc(p.name)}</div><div class="tx-sub">${fmtDate(r.date)} · ${esc(r.authorName || '')} · ${r.stage === 'trial' ? 'Trial' : 'Progress'}</div></div>${avg ? `<span class="score-chip">${avg.toFixed(1)}</span>` : ''}</li>`; }).join('')}</ul>` : '<p class="muted">No reports yet. Open a player or trialist and tap “Add report”.</p>'}</section>`;
  if (bdays.length) h += `<section class="panel"><h3>Birthdays in ${esc(monthName(m))}</h3><ul class="watch">${bdays.map((p) => `<li><div class="w-h"><span>${esc(p.name)}</span><span>${fmtDate(p.dob)} · turns ${ageOn(p.dob, m.slice(0, 4) + '-12-31')}</span></div></li>`).join('')}</ul></section>`;
  return h;
}

/* ---------------- more ---------------- */
function viewMore() {
  const c = club(), admin = isAdmin();
  let h = `<section class="panel"><h3>Your account</h3>
    <p>${esc(me().name || '')}${CLOUD ? ` · ${esc(Auth.user?.email || '')}` : ''}<br><span class="muted small">${esc(ROLE_NAMES[role()] || role())}</span></p>
    ${CLOUD ? `<p class="muted small">Sync: ${esc(syncText().text)}. Last full sync ${esc(timeAgo(Sync.lastSync))}.${Sync.error ? ` Last problem: ${esc(Sync.error)}` : ''}</p>
      <div class="actions"><button class="btn" data-act="sync-now">Sync now</button><button class="btn danger" data-act="sign-out">Sign out</button></div>`
      : `<p class="muted small"><b>Sign-in is switched off</b> because this copy isn't connected to the shared database. There are no accounts in this mode, so there's nothing to sign in or out of. To give you and your staff accounts, follow SETUP-SUPABASE.md and fill in config.js.</p>`}</section>`;
  const refused = CLOUD ? Sync.refused() : [];
  if (refused.length) h += `<section class="panel refused"><h3>Changes the database refused (${refused.length})</h3>
      <p class="muted small">These were not shared because your role does not allow them, or the data broke a rule. They are kept only on this phone until you dismiss them.</p>
      <ul class="catlist">${refused.map((r) => `<li><div class="grow"><b>${esc(refusedLabel(r))}</b><div class="tx-sub">${esc(r.refused)}</div></div><button class="btn small" data-act="dismiss-refused" data-id="${esc(r.id)}">Dismiss</button></li>`).join('')}</ul></section>`;
  h += `<section class="panel"><h3>Notifications</h3>${notifySetupLine() || '<p class="muted small">This browser cannot show notifications.</p>'}
    ${!pushReady() && CLOUD && isAdmin() ? '<p class="muted small">Notifications that arrive when the app is closed are not set up yet. See SETUP-PUSH.md.</p>' : ''}</section>`;
  if (admin && CLOUD) h += `<section class="panel"><div class="panel-h"><h3>Staff &amp; roles</h3><div class="actions" style="margin:0"><button class="btn small" data-act="load-users">Refresh</button><button class="btn small primary" data-act="staff-new">+ Add staff member</button></div></div>
      <p class="muted small">Add each coach and club director here with a username and a 6-digit PIN, and give them those two things in person. To stop someone using the app, set their role to <b>No access</b>.</p>
      <div id="users">${usersTable()}</div>
      <div class="table-wrap"><table class="roles-key"><tbody><tr><th></th><th>Players &amp; scouting</th><th>Finances</th><th>Staff</th></tr>
        <tr><td>Admin</td><td>Edit</td><td>Edit</td><td>Manage</td></tr><tr><td>Club director</td><td>Edit &amp; delete</td><td>View</td><td>—</td></tr><tr><td>Coach</td><td>Edit</td><td>—</td><td>—</td></tr></tbody></table></div></section>`;
  if (admin) h += `<section class="panel"><h3>Club</h3>
      <div class="logo-row"><img class="biglogo" src="${esc(c.logo || CLUB.logo)}" alt=""><div><button class="btn" data-act="pick-logo">Change logo</button>${c.logo && c.logo !== CLUB.logo ? '<button class="btn" data-act="reset-logo">Use Sumagna logo</button>' : ''}</div></div>
      <form data-form="club"><div class="row2"><label>Club name<input name="name" required maxlength="60" value="${esc(c.name)}"></label><label>Currency<input name="currency" maxlength="5" value="${esc(c.currency)}"></label></div><button class="btn primary">Save</button></form></section>
    ${canPeopleEdit() ? `<section class="panel"><div class="panel-h"><h3>Club memories</h3><button class="btn small" data-act="memories-open">${icon('camera')} Open</button></div><p class="muted small">Team photos and the club's history, album by album.</p></section>` : ''}
    ${R.get('settings') ? `<section class="panel"><div class="panel-h"><h3>Spending categories</h3><button class="btn small" data-act="go-categories">Manage categories</button></div><p class="muted small">${categories().length} categories. Add, rename or reorder them under Finances → Categories.</p></section>` : ''}
    <section class="panel"><h3>Backup</h3>
      <p class="muted small">${CLOUD ? 'Downloads a complete copy of the shared database (not just this phone).' : 'Everything is kept on this device only, so save a backup regularly.'} Do this once a month and keep the file somewhere private.</p>
      <p class="small warn">The backup contains players' photos, dates of birth, reports and all finances. Only store it where you would keep personal records, and never share it publicly.</p>
      <div class="actions"><button class="btn primary" data-act="backup">Save backup file</button><button class="btn" data-act="restore">Restore from backup</button>${R.get('settings') ? '<button class="btn" data-act="import-budgets">Import budgets file</button>' : ''}</div></section>`;
  h += `<section class="panel"><h3>Install on a device</h3><ul class="small" style="padding-left:1.1rem;margin:0">
      <li><b>iPhone / iPad:</b> open in Safari → Share → <i>Add to Home Screen</i>.</li><li><b>Android:</b> open in Chrome → ⋮ menu → <i>Install app</i>.</li><li><b>Laptop:</b> Chrome or Edge → install icon in the address bar.</li></ul></section>`;
  return h;
}
function refusedLabel(r) {
  const d = r.data || {};
  const what = { person: 'Player / trialist', report: 'Report', expense: 'Expense', plan: 'Budget', category: 'Category', settings: 'Club settings', photo: 'Photo', skilltest: 'Technical test' }[r.kind] || r.kind;
  const name = d.name || d.label || d.note || (d.month ? monthLabel(d.month) : '') || (d.personId ? person(d.personId)?.name : '') || '';
  return `${what}${name ? ': ' + name : ''}${r.deleted ? ' (delete)' : ''}`;
}
function usersTable() {
  if (!ui.users) return '<p class="muted small">Loading…</p>';
  return `<ul class="catlist">${ui.users.map((u) => `<li><div class="grow"><b>${esc(u.name || '')}</b><div class="tx-sub">${u.username ? 'Username: ' + esc(u.username) : esc(u.email || '')}</div></div>
    ${u.username && u.id !== Auth.user?.id ? `<button class="btn small" data-act="staff-pin" data-id="${esc(u.id)}">Reset PIN</button>` : ''}
    <select data-change="set-role" data-id="${esc(u.id)}" ${u.id === Auth.user?.id ? 'disabled' : ''} aria-label="Role for ${esc(u.name || u.email)}">${Object.entries(ROLE_NAMES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></li>`).join('')}</ul>`;
}
function staffModal() {
  openModal(`<h2>Add staff member</h2>
    <form data-form="staff-new">
      <div class="row2"><label>First name<input name="firstName" required maxlength="40" data-input="staff-name"></label><label>Last name<input name="lastName" required maxlength="40" data-input="staff-name"></label></div>
      <div class="row2"><label>Username<input name="username" required minlength="3" maxlength="30" autocapitalize="none" spellcheck="false"></label>
        <label>Role<select name="role" required><option value="coach">Coach</option><option value="td">Club director</option><option value="admin">Admin</option></select></label></div>
      <div class="row2"><label>6-digit PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="6" maxlength="6" required autocomplete="new-password"></label>
        <label>Repeat PIN<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="6" maxlength="6" required autocomplete="new-password"></label></div>
      <p class="muted small">Give the username and PIN to the person yourself (not in a group chat). They can sign in on any device with these.</p>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Create account</button></div>
    </form>`);
}
function pinModal(u) {
  openModal(`<h2>New PIN for ${esc(u.name || u.username)}</h2>
    <form data-form="staff-pin" data-id="${esc(u.id)}">
      <div class="row2"><label>New 6-digit PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="6" maxlength="6" required autocomplete="new-password"></label>
        <label>Repeat PIN<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="6" maxlength="6" required autocomplete="new-password"></label></div>
      <p class="muted small">Their old PIN stops working straight away. Devices they're already signed in on stay signed in.</p>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Set PIN</button></div>
    </form>`);
}
async function staffCall(body) {
  if (!navigator.onLine) throw new Error('Connect to the internet to manage staff accounts.');
  const { data, error } = await sb.functions.invoke('staff', { body });
  if (!error) { if (data?.error) throw new Error(data.error); return data; }
  // Work out what went wrong so the admin knows what to fix in Supabase.
  let status = error.context?.status || 0, detail = '';
  try { const j = await error.context.json(); detail = j.error || j.message || j.msg || j.code || ''; } catch {}
  const name = error.name || '';
  if (detail && status && status < 500 && !/not found|jwt|unauthorized/i.test(detail) && status !== 401) throw new Error(detail);
  if (status === 404 || /not found/i.test(detail)) throw new Error('Supabase has no function called "staff". Create it in Edge Functions (SETUP-SUPABASE.md, step 8) and name it exactly staff.');
  if (status === 401 || /jwt|unauthorized/i.test(detail)) throw new Error('Supabase blocked the request before it reached the staff function. In Edge Functions → staff → Details, turn OFF "Verify JWT" and save (SETUP-SUPABASE.md, step 8).');
  if (/FunctionsFetchError|Relay/i.test(name) || /Failed to send/i.test(error.message || '')) throw new Error('Could not reach the staff function. Check it exists in Supabase → Edge Functions with the name "staff", and that "Verify JWT" is turned OFF for it (SETUP-SUPABASE.md, step 8).');
  throw new Error(detail || error.message || 'The staff function failed. See Supabase → Edge Functions → staff → Logs.');
}

async function loadUsers() {
  if (!CLOUD || !navigator.onLine) { ui.users = ui.users || []; return; }
  const { data, error } = await sb.from('profiles').select('*').order('created_at');
  if (error) { toast('Could not load staff list'); return; }
  ui.users = data;
  const el = $('#users'); if (el) el.innerHTML = usersTable();
}

/* ---------------- actions & forms ---------------- */
Object.assign(ACTIONS, {
  'modal-close': closeModal,
  view: (el) => { ui.view = el.dataset.v; ui.personId = null; ui.ts = null; ui.memory = null; if (ui.cr) { ui.cr.open = null; ui.cr.edit = null; ui.cr.tpl = null; ui.cr.stats = false; } render(); toTop(); if (ui.view === 'more' && isAdmin()) loadUsers(); },
  'go-person': (el) => { const p = person(el.dataset.id); ui.view = isTrialist(p) || p.status === 'not-selected' ? 'scouting' : 'players'; ui.personId = p.id; render(); toTop(); },
  'sync-now': () => { if (!CLOUD) { toast('This device only: connect the shared database to sync.'); return; } Sync.state = 'idle'; Sync.now(); },
  'auth-mode': (el) => { ui.authMode = el.dataset.m; render(); },
  'staff-new': () => staffModal(),
  'staff-pin': (el) => { const u = (ui.users || []).find((x) => x.id === el.dataset.id); if (u) pinModal(u); },
  'check-approval': async () => {
    if (!navigator.onLine) return toast('No internet connection on this device.');
    await Auth.refreshProfile(); render();
    if (Auth.lastError) toast('Still could not load your account. See the message on screen.');
    else if (!['admin', 'td', 'coach'].includes(role())) toast('Not approved yet');
  },
  'sign-out': async () => {
    const n = R.dirtyCount();
    if (n && !confirm(`${n} change${n === 1 ? ' has' : 's have'} not synced yet and will be lost. Sign out anyway?`)) return;
    await disablePush(); await Auth.signOut(); closeModal(); ui.view = 'home'; render();
  },
  'load-users': () => loadUsers(),
  'pick-logo': () => pickFile('image/*', async (file) => { try { const s = club(); s.id = 'settings'; s.logo = await readPhoto(file, 256); await R.save('settings', s); render(); toast('Logo updated'); } catch { toast('That image could not be read.'); } }),
  'reset-logo': async () => { const s = club(); s.logo = CLUB.logo; await R.save('settings', s); render(); },
  'cat-rename': async (el) => { if (!canFinanceEdit()) return; const x = R.get(el.dataset.id); const n = prompt('New name', x.name); if (!n || !n.trim()) return; x.name = n.trim().slice(0, 40); await R.save('category', x); render(); },
  'cat-delete': async (el) => {
    if (!canFinanceEdit()) return;
    const x = R.get(el.dataset.id);
    const used = expenses().filter((t) => t.categoryId === x.id).length + R.all('plan').flatMap((p) => p.items).filter((i) => i.categoryId === x.id).length;
    if (used) { alert(`"${x.name}" is used by ${used} budget item(s) or expense(s). Rename it instead.`); return; }
    if (!confirm(`Delete category "${x.name}"?`)) return;
    await R.remove(x.id); render();
  },
  'go-categories': () => { ui.view = 'money'; ui.money = 'categories'; ui.personId = null; render(); toTop(); },
  account: () => accountModal(),
  'dismiss-refused': async (el) => { await Sync.dismissRefused(el.dataset.id); render(); toast('Dismissed'); },
  backup: async () => {
    let list;
    if (CLOUD) {
      if (!navigator.onLine) { toast('Connect to the internet to back up the shared database.'); return; }
      toast('Downloading everything…');
      try { list = await fetchAllFromServer(); } catch (e) { toast('Backup failed: ' + (e.message || e)); return; }
    } else list = [...recs.values()].filter((r) => !r.deleted).map(({ id, kind, data }) => ({ id, kind, data }));
    const counts = list.reduce((o, r) => ((o[r.kind] = (o[r.kind] || 0) + 1), o), {});
    await shareOrDownload(`sumagna-backup-${todayISO()}.json`, JSON.stringify({ app: 'sumagna-app', exportedAt: nowISO(), source: CLOUD ? 'shared database' : 'this device', counts, records: list }), 'application/json');
    toast(`Backup saved: ${list.length} records`);
  },
  restore: () => pickFile('.json,application/json', async (file) => {
    let d; try { d = JSON.parse(await file.text()); } catch { toast('That file could not be read.'); return; }
    if (d?.app !== 'sumagna-app' || !Array.isArray(d.records)) { toast('This is not a Sumagna backup file.'); return; }
    const kinds = ['settings', 'category', 'plan', 'expense', 'person', 'photo', 'report', 'skilltest'];
    const rows = d.records.filter((r) => r && typeof r.id === 'string' && kinds.includes(r.kind));
    const msg = CLOUD
      ? `Restore ${rows.length} records from ${fmtDateTime(d.exportedAt)} into the SHARED database? Records in the backup replace the current versions for everyone. Records added since the backup are kept.`
      : `Replace everything on this device with the ${rows.length} records from ${fmtDateTime(d.exportedAt)}?`;
    if (!confirm(msg)) return;
    if (!CLOUD) { await IDB.clear(); recs.clear(); }
    const list = rows.map((r) => ({ id: r.id, kind: r.kind, data: { ...clean(r.kind, r.data), id: r.id }, deleted: false, updatedAt: nowISO(), dirty: 1 }));
    list.forEach((r) => recs.set(r.id, r));
    await IDB.putMany(list); render(); Sync.now();
    toast(CLOUD ? `Restoring ${list.length} records; they upload as the sync runs` : 'Backup restored');
  }),
});
Object.assign(FORMS, {
  async 'sign-in'(f, fd) {
    if (Date.now() < (ui.loginWait || 0)) return toast(`Too many tries. Wait ${Math.ceil((ui.loginWait - Date.now()) / 1000)} seconds.`);
    const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Signing in…';
    const pinMode = !!f.querySelector('.pin-in');
    const email = loginEmail(fd.get('who'));
    if (!email) { btn.disabled = false; btn.textContent = 'Sign in'; return toast('Staff sign-in is not set up yet. Ask the admin.'); }
    try { await Auth.signIn(email, fd.get('secret')); ui.loginFails = 0; render(); }
    catch (e) {
      ui.loginFails = (ui.loginFails || 0) + 1;
      if (ui.loginFails >= 5) { ui.loginWait = Date.now() + 60000; ui.loginFails = 0; }
      const msg = /invalid login|credentials/i.test(e.message || '') ? (pinMode ? 'Wrong username or PIN.' : 'Wrong email or password.') : (e.message || 'Could not sign in');
      toast(navigator.onLine ? msg : 'You need internet to sign in on this device for the first time.');
      btn.disabled = false; btn.textContent = 'Sign in'; const s = f.querySelector('[name=secret]'); s.value = ''; s.focus();
    }
  },
  async 'sign-up'(f, fd) {
    const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Creating…';
    const first = (fd.get('firstName') || '').trim(), last = (fd.get('lastName') || '').trim();
    if (!first || !last) { btn.disabled = false; btn.textContent = 'Create account'; return toast('Enter your first and last name'); }
    try { await Auth.signUp(`${first} ${last}`, fd.get('email').trim(), fd.get('password'), first, last); render(); }
    catch (e) { toast(e.message || 'Could not create the account'); btn.disabled = false; btn.textContent = 'Create account'; }
  },
  async 'staff-new'(f, fd) {
    const pin = fd.get('pin');
    if (pin !== fd.get('pin2')) return toast('The two PINs are different');
    const bad = pinProblem(pin); if (bad) return toast(bad);
    const btn = f.querySelector('button.primary'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      if (!staffEmail('x')) throw new Error('First set staffEmailBase in config.js to an email address you own (SETUP-SUPABASE.md, step 4).');
      const r = await staffCall({ action: 'create', firstName: fd.get('firstName').trim(), lastName: fd.get('lastName').trim(), username: cleanUsername(fd.get('username')), role: fd.get('role'), pin, email: staffEmail(fd.get('username')) });
      closeModal(); await loadUsers();
      openModal(`<h2>Account created</h2><p><b>${esc(r.name)}</b> can now sign in as <b>${esc(ROLE_NAMES[r.role])}</b> with:</p>
        <div class="cred"><div><span class="muted small">Username</span><b>${esc(r.username)}</b></div><div><span class="muted small">PIN</span><b>the PIN you just chose</b></div></div>
        <p class="muted small">Tell them in person. They can sign in on any phone or laptop with the app.</p>
        <div class="actions"><span class="grow"></span><button class="btn primary" data-act="modal-close">Done</button></div>`);
    } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'Create account'; }
  },
  async 'staff-pin'(f, fd) {
    const pin = fd.get('pin');
    if (pin !== fd.get('pin2')) return toast('The two PINs are different');
    const bad = pinProblem(pin); if (bad) return toast(bad);
    try { await staffCall({ action: 'reset-pin', userId: f.dataset.id, pin }); closeModal(); toast('PIN changed'); } catch (e) { toast(e.message); }
  },
  async club(f, fd) { const s = club(); s.id = 'settings'; s.name = fd.get('name').trim() || s.name; s.currency = fd.get('currency').trim(); await R.save('settings', s); render(); toast('Saved'); },
  async 'cat-add'(f, fd) {
    if (!canFinanceEdit()) return;
    const name = fd.get('name').trim(); if (!name) return;
    if (categories().some((c) => c.name.toLowerCase() === name.toLowerCase())) return toast('That category already exists');
    await addCategory(name); render(); toast('Category added');
  },
});
Object.assign(INPUTS, {
  'staff-name': (el) => {
    const f = el.form, u = f.elements.username;
    if (!u.dataset.touched) u.value = cleanUsername(`${f.elements.firstName.value}.${f.elements.lastName.value}`);
    return false;
  },
});
document.addEventListener('input', (e) => { if (e.target.name === 'username' && e.target.form?.dataset.form === 'staff-new') e.target.dataset.touched = '1'; }, true);
Object.assign(CHANGES, {
  'set-role': async (el) => {
    const { error } = await sb.from('profiles').update({ role: el.value }).eq('id', el.dataset.id);
    if (error) { toast('Could not change the role: ' + error.message); await loadUsers(); return; }
    toast('Role updated'); await loadUsers();
  },
});

async function fetchAllFromServer() {
  const out = []; let ts = '1970-01-01T00:00:00Z', id = null;
  for (;;) {
    let q = sb.from('records').select('id,kind,data,deleted,updated_at').order('updated_at', { ascending: true }).order('id', { ascending: true }).limit(1000);
    q = id === null ? q.gt('updated_at', ts) : q.or(`updated_at.gt."${ts}",and(updated_at.eq."${ts}",id.gt."${id}")`);
    const { data, error } = await q;
    if (error) throw error;
    data.filter((r) => !r.deleted).forEach((r) => out.push({ id: r.id, kind: r.kind, data: r.data }));
    if (data.length < 1000) break;
    ts = data[data.length - 1].updated_at; id = data[data.length - 1].id;
  }
  return out;
}

/* ---------------- events ---------------- */
document.addEventListener('click', (e) => {
  const tipT = e.target.closest('[data-tip]');
  if (tipT && !e.target.closest('[data-act]') && !e.target.closest('label')) showTip(tipT, e.clientX, e.clientY); else hideTip();
  const el = e.target.closest('[data-act]');
  if (!el || !ACTIONS[el.dataset.act]) return;
  if (el.tagName !== 'INPUT') e.preventDefault();
  Promise.resolve(ACTIONS[el.dataset.act](el, e)).catch((err) => { console.error(err); toast('Something went wrong'); });
});
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const t = e.target.closest('[data-tip]'); if (t) showTip(t, e.clientX, e.clientY); else hideTip(); });
document.addEventListener('scroll', hideTip, { passive: true, capture: true });
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  Promise.resolve(FORMS[f.dataset.form](f, new FormData(f))).catch((err) => { console.error(err); toast('Something went wrong: ' + (err.message || err)); });
});
document.addEventListener('change', (e) => { const el = e.target.closest('[data-change]'); if (el && CHANGES[el.dataset.change]) CHANGES[el.dataset.change](el); });
let inputTimer = null;
document.addEventListener('input', (e) => {
  const di = e.target.closest('[data-input]');
  if (di && INPUTS[di.dataset.input]) {
    if (INPUTS[di.dataset.input](di) === false) return; // handled in place, no redraw needed
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => {
      const key = di.dataset.input, view = di.dataset.view || '';
      const pos = di.selectionStart;
      render();
      const again = document.querySelector(`[data-input="${key}"]${view ? `[data-view="${view}"]` : ''}`);
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
    }, 200);
    return;
  }
  const el = e.target.closest('[data-search]'); if (!el) return;
  const q = el.value.trim().toLowerCase();
  document.querySelectorAll(el.dataset.search).forEach((row) => { row.style.display = !q || row.dataset.text.includes(q) ? '' : 'none'; });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); hideTip(); } });
$('#file-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f && fileHandler) Promise.resolve(fileHandler(f)).catch((err) => { console.error(err); toast('Could not open that file'); }); });

/* ---------------- links from notifications: #person-<id>, #budget-YYYY-MM, #scouting ---------------- */
function followHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h) return;
  let m;
  if ((m = h.match(/^person-(.+)$/))) { const p = person(m[1]); if (p) { ui.view = isTrialist(p) || p.status === 'not-selected' ? 'scouting' : 'players'; ui.personId = p.id; } }
  else if ((m = h.match(/^budget-(\d{4}-\d{2})$/)) && canFinanceView()) { ui.view = 'money'; ui.money = 'budget'; ui.month = m[1]; ui.personId = null; }
  else if (h === 'scouting') { ui.view = 'scouting'; ui.personId = null; }
  else if ((m = h.match(/^creport-(.+)$/)) && canPeopleEdit()) { ui.view = 'creports'; ui.cr = { type: 'all', status: 'all', q: '', open: m[1] }; ui.personId = null; }
  history.replaceState(null, '', location.pathname + location.search);
  closeModal(); render(); toTop();
}
window.addEventListener('hashchange', followHash);
navigator.serviceWorker?.addEventListener?.('message', (e) => { if (e.data?.type === 'open' && e.data.url) { location.hash = e.data.url.split('#')[1] || ''; } });

/* ---------------- start ---------------- */
async function boot() {
  try { await IDB.open(); } catch (e) { console.warn('IndexedDB unavailable', e); IDB.db = null; }
  await loadLocal();
  await loadAlertState();
  try { await Auth.init(); } catch (e) { console.warn('auth init failed', e); }
  if (!CLOUD && !ui.role) ui.role = 'admin';
  render();
  await Gallery.count().catch(() => {});
  await Sync.now();
  followHash();
  refreshPush();
  try { navigator.storage?.persist?.(); } catch {}
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && !window.PREVIEW) navigator.serviceWorker.register('sw.js').catch(() => {});
}
/* A shared link opened in a phone's browser instead of the installed app: offer the app first.
   (iPhones always open links in Safari, which has its own separate sign-in.) */
function openInAppNotice() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  if (standalone || !phone || window.PREVIEW || !/^#(person|budget|creport|scouting)/.test(location.hash)) return;
  try { if (sessionStorage.getItem('sumagna-browser-ok')) return; } catch {}
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const box = document.createElement('div');
  box.className = 'open-app'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'open-app-h');
  box.innerHTML = `<div class="open-app-card">
    <img src="icons/icon-192.png" alt="" width="64" height="64">
    <h2 id="open-app-h">Open this in the Sumagna app</h2>
    <p>This link was shared from the Sumagna Academy app.</p>
    <ol>${ios ? '<li>Go to your <b>home screen</b> and open <b>Sumagna</b>.</li><li>Tap the <b>bell</b> at the top. What was shared is there, or follow the “In the app” line in the message.</li>'
      : '<li>Open <b>Sumagna</b> from your home screen or app list.</li><li>Tap the <b>bell</b> at the top, or follow the “In the app” line in the message.</li><li>Next time, tap the link and choose <b>Open in app</b> if your phone asks.</li>'}</ol>
    <p class="muted small">Don't have the app on this phone yet? Continue below and sign in, then ${ios ? 'tap Share → <b>Add to Home Screen</b>' : 'tap ⋮ → <b>Install app</b>'}.</p>
    <button class="btn" id="open-app-here">Continue in the browser</button></div>`;
  document.body.appendChild(box);
  box.querySelector('#open-app-here').addEventListener('click', () => { try { sessionStorage.setItem('sumagna-browser-ok', '1'); } catch {} box.remove(); });
  box.querySelector('#open-app-here').focus();
}

if (!window.PREVIEW) { boot(); openInAppNotice(); }

/* ---------------- going back: swipe from the left edge, or the phone's back gesture/button ----------------
   One step back at a time: close a list or calendar, then a window, then the page you opened. */
let editDirty = false;
document.addEventListener('input', (e) => { if (e.target.closest('#modal form, form[data-form="creport"], form[data-form="tpl-save"]')) editDirty = true; }, true);
function appBack() {
  if (document.getElementById('calendar')) { closeCalendar(); return true; }
  if (document.getElementById('picker')) { closePicker(); return true; }
  if ($('#modal .modal')) {
    if ($('#modal form') && editDirty && !confirm('Close without saving?')) return true;
    editDirty = false; closeModal(); return true;
  }
  const leave = (fn) => { if (editDirty && !confirm('Leave without saving?')) return true; editDirty = false; fn(); render(); toTop(); return true; };
  if (ui.view === 'creports' && ui.cr) {
    if (ui.cr.edit) return leave(() => { ui.cr.edit = null; ui.guests = []; });
    if (ui.cr.tpl) return leave(() => { ui.cr.tpl = null; ui.cr.tplDraft = null; ui.cr.tplDirty = false; });
    if (ui.cr.open) return leave(() => { ui.cr.open = null; });
    if (ui.cr.stats) return leave(() => { ui.cr.stats = false; });
  }
  if (ui.ts) return leave(() => { ui.ts = null; });
  if (ui.personId) return leave(() => { ui.personId = null; });
  if (ui.view === 'memories') return leave(() => { if (ui.memory) ui.memory = null; else ui.view = ui.memBack && ui.memBack !== 'memories' ? ui.memBack : 'home'; });
  if (ui.view !== 'home') return leave(() => { ui.view = 'home'; });
  return false; // already on Home: nothing to go back to
}
// new page or window opened: nothing typed yet
document.addEventListener('click', (e) => { if (e.target.closest('[data-act]') && !e.target.closest('form')) editDirty = false; }, true);
document.addEventListener('submit', () => { editDirty = false; }, true);

// the phone's back gesture/button: keep one extra history step so "back" stays inside the app
let lastSwipeBack = 0;
if (!window.PREVIEW) {
  try { history.replaceState({ app: 'root' }, ''); history.pushState({ app: 'in' }, ''); } catch {}
  window.addEventListener('popstate', () => {
    if (Date.now() - lastSwipeBack < 700) { history.pushState({ app: 'in' }, ''); return; } // the swipe below already went back
    if (appBack()) history.pushState({ app: 'in' }, '');
    else history.back(); // on Home: let the phone leave the app
  });
}

// swipe right from the left edge of the screen (like iPhone apps)
(() => {
  const EDGE = 28, GO = 70;
  let s = null, arrow = null;
  const reset = () => { s = null; if (arrow) { arrow.remove(); arrow = null; } };
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1 || t.clientX > EDGE || document.querySelector('.open-app')) return;
    s = { x: t.clientX, y: t.clientY, dx: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!s) return;
    const t = e.touches[0], dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
    if (dy > 40 && dy > dx) return reset(); // scrolling up or down, not a back swipe
    s.dx = dx;
    if (dx > 10) {
      if (!arrow) { arrow = document.createElement('div'); arrow.className = 'swipe-back'; arrow.innerHTML = icon('back'); document.body.appendChild(arrow); }
      arrow.style.top = `${t.clientY}px`;
      arrow.style.transform = `translate(${Math.min(dx, GO + 20) - 44}px, -50%)`;
      arrow.classList.toggle('ready', dx >= GO);
    }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (s && s.dx >= GO) { lastSwipeBack = Date.now(); appBack(); }
    reset();
  });
  document.addEventListener('touchcancel', reset);
})();
