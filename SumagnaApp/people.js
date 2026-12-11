'use strict';
/* Sumagna Academy app: Players and Scouting (trialists, Four Corner reports). All staff can add and edit. */

const CORNERS = [
  ['tech', 'Technical / Tactical', 'Ball control, passing, decisions, positioning'],
  ['phys', 'Physical', 'Speed, strength, stamina, agility'],
  ['psych', 'Psychological', 'Confidence, focus, attitude, resilience'],
  ['social', 'Social', 'Teamwork, communication, discipline, respect'],
];
const SCORE_LABELS = ['', 'Poor', 'Below standard', 'At standard', 'Good', 'Excellent'];
const REGIONS = ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North East', 'Northern', 'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'];
const POSITIONS = ['Goalkeeper', 'Centre-back', 'Full-back', 'Defensive midfielder', 'Central midfielder', 'Attacking midfielder', 'Winger', 'Striker'];
const STATUS = {
  active: ['Player', 'paid'], left: ['Left the academy', ''],
  trial: ['On trial', 'partial'], extended: ['Trial extended', 'partial'], 'not-selected': ['Not selected', 'unpaid'],
};
const RECS = { sign: 'Sign', extend: 'Extend trial', no: 'Not selected', unsure: 'Not sure yet' };

/* ---------------- data ---------------- */
const people = () => R.all('person');
const person = (id) => R.get(id);
const photoOf = (id) => R.get('photo-' + id)?.data || null;
const reportsFor = (id) => R.all('report').filter((r) => r.personId === id).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const isTrialist = (p) => ['trial', 'extended'].includes(p.status);
function cornerAverages(reports) {
  const out = {};
  for (const [k] of CORNERS) { const v = reports.map((r) => score(r.scores?.[k])).filter((x) => x > 0); out[k] = v.length ? Math.round((sum(v, (x) => x) / v.length) * 10) / 10 : null; }
  return out;
}
const overall = (avgs) => { const v = Object.values(avgs).filter((x) => x); return v.length ? Math.round((sum(v, (x) => x) / v.length) * 10) / 10 : null; };
function trialInfo(p) {
  if (!p.trialStart) return null;
  const t = todayISO(), end = p.trialEnd;
  const total = end ? daysBetween(p.trialStart, end) + 1 : null;
  if (!isTrialist(p)) return { text: `Trial ${fmtDate(p.trialStart)}${end ? ' – ' + fmtDate(end, true) : ''}`, cls: '' };
  if (t < p.trialStart) return { text: `Starts ${fmtDate(p.trialStart)}`, cls: '' };
  if (!end) return { text: `On trial since ${fmtDate(p.trialStart)}`, cls: '' };
  const left = daysBetween(t, end);
  if (left < 0) return { text: `Trial ended ${-left} day${left === -1 ? '' : 's'} ago · decision needed`, cls: 'neg', due: true };
  return { text: `Day ${daysBetween(p.trialStart, t) + 1} of ${total} · ${left === 0 ? 'last day' : left + ' day' + (left === 1 ? '' : 's') + ' left'}`, cls: left <= 2 ? 'warn' : '', due: left <= 2 };
}

/* ---------------- pieces ---------------- */
function avatar(p, cls = 'av') {
  const ph = photoOf(p.id);
  return ph ? `<img class="${cls}" src="${esc(ph)}" alt="">` : `<span class="${cls} av-none" aria-hidden="true">${esc(initials(p.name))}</span>`;
}
function bioLine(p) {
  const age = ageOn(p.dob);
  return [age !== null ? `${age} yrs` : '', p.position, p.foot ? p.foot + ' foot' : '', p.region].filter(Boolean).map(esc).join(' · ');
}
function personCard(p) {
  const n = reportsFor(p.id).length, avg = overall(cornerAverages(reportsFor(p.id)));
  const ti = trialInfo(p);
  return `<li class="pcard click" data-act="open-person" data-id="${esc(p.id)}" data-text="${esc([p.name, p.position, p.region, p.city].join(' ').toLowerCase())}">
    ${avatar(p)}
    <div class="pc-main"><div class="pc-name">${esc(p.name)}</div><div class="tx-sub">${bioLine(p) || '&nbsp;'}</div>
      ${ti && isTrialist(p) ? `<div class="small ${ti.cls}">${esc(ti.text)}</div>` : ''}</div>
    <div class="pc-side">${avg ? `<span class="score-chip" data-tip="Average Four Corner score from ${n} report${n === 1 ? '' : 's'}">${avg.toFixed(1)}</span>` : ''}<span class="muted small">${n} report${n === 1 ? '' : 's'}</span></div></li>`;
}
const score = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0; };
function scoreDots(v) {
  const n = score(v);
  if (!n) return '<span class="muted small">not scored</span>';
  return `<span class="dots" aria-label="${n} out of 5" data-tip="${SCORE_LABELS[n]}">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<b>${n}</b></span>`;
}
function cornersGrid(avgs, n) {
  return `<div class="corners">${CORNERS.map(([k, label], i) => `<div class="corner c${i + 1}">
      <div class="corner-l">${esc(label)}</div>
      <div class="corner-v">${avgs[k] ? avgs[k].toFixed(1) : '–'}<small>/5</small></div>
      <div class="corner-bar"><span style="width:${avgs[k] ? (avgs[k] / 5) * 100 : 0}%"></span></div></div>`).join('')}</div>
    <p class="muted small">Average from ${n} report${n === 1 ? '' : 's'}.</p>`;
}
function reportCard(r, p) {
  const canEditThis = canPeopleEdit() && (r.authorId === me().id || canPeopleDelete());
  return `<article class="report-card">
    <div class="rc-h"><div><b>${fmtDate(r.date, true)}</b> · ${esc(r.authorName || 'Unknown')}${r.authorRole ? ` <span class="muted small">(${esc(ROLE_NAMES[r.authorRole] || r.authorRole)})</span>` : ''}</div>
      <div>${r.stage === 'trial' ? '<span class="pill partial">Trial report</span>' : '<span class="pill">Progress report</span>'} ${canEditThis ? `<button class="btn small" data-act="report-edit" data-id="${esc(r.id)}">Edit</button>` : ''}</div></div>
    <div class="rc-corners">${CORNERS.map(([k, label]) => `<div class="rc-corner"><div class="rc-k"><span>${esc(label)}</span>${scoreDots(r.scores?.[k])}</div>${r.comments?.[k] ? `<p>${esc(r.comments[k])}</p>` : ''}</div>`).join('')}</div>
    <div class="rc-sum"><div class="label">Summary</div><p>${esc(r.summary)}</p>${r.recommendation ? `<p class="small"><b>Recommendation:</b> ${esc(RECS[r.recommendation] || r.recommendation)}</p>` : ''}</div>
  </article>`;
}

/* ---------------- search & filters ---------------- */
const blankFilters = () => ({ q: '', year: '', position: '', foot: '', region: '', city: '', ageMin: '', ageMax: '', hMin: '', hMax: '', wMin: '', wMax: '', sort: 'name' });
ui.pf = { players: blankFilters(), scouting: blankFilters() };
ui.pfOpen = false;
const FILTER_LABELS = { year: 'Born', position: 'Position', foot: 'Foot', region: 'Region', city: 'City', ageMin: 'Age from', ageMax: 'Age to', hMin: 'Height from', hMax: 'Height to', wMin: 'Weight from', wMax: 'Weight to' };
const SORTS = { name: 'First name A–Z', last: 'Last name A–Z', youngest: 'Youngest first', oldest: 'Oldest first', tallest: 'Tallest first', heaviest: 'Heaviest first', score: 'Best average score', newest: 'Recently added' };
function applyFilters(list, f) {
  const q = f.q.trim().toLowerCase();
  const n = (v) => (v === '' ? null : Number(v));
  const out = list.filter((p) => {
    const age = ageOn(p.dob);
    if (q && ![p.name, p.position, p.region, p.city, p.foot, p.notes, p.dob?.slice(0, 4)].join(' ').toLowerCase().includes(q)) return false;
    if (f.year && p.dob?.slice(0, 4) !== f.year) return false;
    if (f.position && p.position !== f.position) return false;
    if (f.foot && p.foot !== f.foot) return false;
    if (f.region && p.region !== f.region) return false;
    if (f.city && p.city !== f.city) return false;
    if (n(f.ageMin) !== null && (age === null || age < n(f.ageMin))) return false;
    if (n(f.ageMax) !== null && (age === null || age > n(f.ageMax))) return false;
    if (n(f.hMin) !== null && (!p.height || p.height < n(f.hMin))) return false;
    if (n(f.hMax) !== null && (!p.height || p.height > n(f.hMax))) return false;
    if (n(f.wMin) !== null && (!p.weight || p.weight < n(f.wMin))) return false;
    if (n(f.wMax) !== null && (!p.weight || p.weight > n(f.wMax))) return false;
    return true;
  });
  const by = {
    name: (a, b) => a.name.localeCompare(b.name),
    last: (a, b) => lastNameOf(a).localeCompare(lastNameOf(b)) || a.name.localeCompare(b.name),
    youngest: (a, b) => (b.dob || '').localeCompare(a.dob || ''),
    oldest: (a, b) => (a.dob || '9').localeCompare(b.dob || '9'),
    tallest: (a, b) => (+b.height || 0) - (+a.height || 0),
    heaviest: (a, b) => (+b.weight || 0) - (+a.weight || 0),
    score: (a, b) => (overall(cornerAverages(reportsFor(b.id))) || 0) - (overall(cornerAverages(reportsFor(a.id))) || 0),
    newest: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
  }[f.sort] || ((a, b) => a.name.localeCompare(b.name));
  return out.sort(by);
}
function filterBar(view, base, shown) {
  const f = ui.pf[view];
  const opts = (key, fn) => [...new Set(base.map(fn).filter(Boolean))].sort((a, b) => (key === 'year' ? b.localeCompare(a) : a.localeCompare(b)));
  const sel = (key, label, values) => `<label>${label}<select data-change="pf" data-view="${view}" data-k="${key}"><option value="">Any</option>${values.map((v) => `<option ${f[key] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  const range = (a, b, label, unit) => `<div class="range"><div class="label-like">${label}</div><div class="range-in">
      <input type="number" inputmode="numeric" value="${esc(f[a])}" data-change="pf" data-view="${view}" data-k="${a}" aria-label="${label} from">
      <span>–</span><input type="number" inputmode="numeric" value="${esc(f[b])}" data-change="pf" data-view="${view}" data-k="${b}" aria-label="${label} to">${unit ? `<span class="muted small">${unit}</span>` : ''}</div></div>`;
  const active = Object.keys(FILTER_LABELS).filter((k) => f[k] !== '');
  return `<form class="finder" data-form="pf-search" data-view="${view}">
    <div class="finder-row">
      <label class="searchbox grow">${icon('scouting')}<input type="search" placeholder="Search name, city, region, position…" value="${esc(f.q)}" data-input="pq" data-view="${view}" aria-label="Search"></label>
      <button class="btn primary">Search</button>
      <button type="button" class="btn ${ui.pfOpen || active.length ? 'on-filter' : ''}" data-act="pf-toggle" aria-expanded="${ui.pfOpen}">Filters${active.length ? ` (${active.length})` : ''}</button>
      <select data-change="pf" data-view="${view}" data-k="sort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    ${ui.pfOpen ? `<div class="filters">
      ${sel('year', 'Year of birth', opts('year', (p) => p.dob?.slice(0, 4)))}
      ${sel('position', 'Position', opts('position', (p) => p.position))}
      ${sel('foot', 'Preferred foot', ['Right', 'Left', 'Both'])}
      ${sel('region', 'Region', opts('region', (p) => p.region))}
      ${sel('city', 'City / town', opts('city', (p) => p.city))}
      ${range('ageMin', 'ageMax', 'Age', 'years')}
      ${range('hMin', 'hMax', 'Height', 'cm')}
      ${range('wMin', 'wMax', 'Weight', 'kg')}
      <div class="filters-foot"><button type="button" class="btn small" data-act="pf-clear" data-view="${view}">Clear all</button></div>
    </div>` : ''}
    ${active.length ? `<div class="fchips">${active.map((k) => `<button type="button" class="fchip" data-act="pf-remove" data-view="${view}" data-k="${k}">${FILTER_LABELS[k]}: ${esc(f[k])} <span aria-hidden="true">×</span><span class="sr">remove</span></button>`).join('')}</div>` : ''}
    <p class="muted small" style="margin:.5rem 0 0">Showing ${shown} of ${base.length}</p>
  </form>`;
}

// The trial dates, shown on every profile that has a trial (also after signing or not being selected).
function trialPeriodBox(p) {
  if (!p.trialStart) return '';
  const end = p.trialEnd, t = todayISO();
  const days = end ? daysBetween(p.trialStart, end) + 1 : null;
  const live = isTrialist(p);
  let progressHtml = '';
  if (live && end && t >= p.trialStart) {
    const done = Math.min(days, daysBetween(p.trialStart, t) + 1);
    progressHtml = `<div class="tp-bar" role="img" aria-label="Day ${done} of ${days}"><span style="width:${Math.min(100, (done / days) * 100)}%"></span></div>`;
  }
  const outcome = p.decision?.result === 'signed' ? `Signed on ${fmtDate(p.decision.date, true)}${p.decision.by ? ' by ' + p.decision.by : ''}`
    : p.decision?.result === 'not-selected' ? `Not selected on ${fmtDate(p.decision.date, true)}${p.decision.by ? ' by ' + p.decision.by : ''}` : '';
  const ti = trialInfo(p);
  return `<div class="trial-period ${live ? 'live' : ''}">
    <div class="tp-h">${icon('clock')}<span>Trial period</span>${p.extensions ? `<span class="pill partial">Extended${p.extensions > 1 ? ' ×' + p.extensions : ''}</span>` : ''}</div>
    <div class="tp-dates"><div><div class="label">Started</div><b>${fmtDate(p.trialStart, true)}</b></div><div class="tp-arrow" aria-hidden="true">→</div>
      <div><div class="label">${live ? 'Ends' : 'Ended'}</div><b>${end ? fmtDate(end, true) : 'No end date'}</b></div>
      ${days ? `<div><div class="label">Length</div><b>${days} day${days === 1 ? '' : 's'}</b></div>` : ''}</div>
    ${progressHtml}
    ${live && ti ? `<p class="small ${ti.cls}">${esc(ti.text)}</p>` : ''}
    ${p.trialOriginalEnd && p.trialOriginalEnd !== end ? `<p class="muted small">Originally due to end ${fmtDate(p.trialOriginalEnd, true)}.</p>` : ''}
    ${outcome ? `<p class="small"><b>${esc(outcome)}</b></p>` : ''}
  </div>`;
}

/* ---------------- views ---------------- */
function viewPlayers() {
  if (ui.personId) return viewPerson(ui.personId);
  if (ui.ts) return viewTestSession();
  const all = people().filter((p) => ['active', 'left'].includes(p.status));
  const base = all.filter((p) => p.status === ui.peopleFilter);
  const list = applyFilters(base, ui.pf.players);
  const count = (s) => all.filter((p) => p.status === s).length;
  return `<div class="toolbar"><div class="chips">
      <button class="chip ${ui.peopleFilter === 'active' ? 'on' : ''}" data-act="people-filter" data-f="active">Players (${count('active')})</button>
      <button class="chip ${ui.peopleFilter === 'left' ? 'on' : ''}" data-act="people-filter" data-f="left">Left (${count('left')})</button></div>
      ${canPeopleEdit() ? `${all.some((p) => p.status === 'active') ? `<button class="btn" data-act="ts-open">${icon('ball')} Technical test</button>` : ''}<button class="btn primary" data-act="person-new" data-kind="player">+ Add player</button>` : ''}</div>
    ${base.length ? filterBar('players', base, list.length) : ''}
    ${list.length ? `<ul class="plist2">${list.map(personCard).join('')}</ul>` : `<p class="empty">${base.length ? 'No one matches this search. Try fewer filters.' : ui.peopleFilter === 'active' ? 'No players yet. Add your players, or sign trialists from Scouting.' : 'Nobody has left.'}</p>`}`;
}

function viewScouting() {
  if (ui.personId) return viewPerson(ui.personId);
  const groups = {
    trial: people().filter(isTrialist),
    'not-selected': people().filter((p) => p.status === 'not-selected'),
    signed: people().filter((p) => p.trialStart && ['active', 'left'].includes(p.status)),
  };
  const base = groups[ui.scoutFilter] || [];
  const list = applyFilters(base, ui.pf.scouting);
  const due = groups.trial.filter((p) => trialInfo(p)?.due);
  return `${due.length ? `<div class="banner">${icon('clock')}<span class="grow"><b>${due.length}</b> trial${due.length === 1 ? '' : 's'} ending soon or waiting for a decision: ${due.map((p) => esc(p.name)).join(', ')}.</span></div>` : ''}
    <div class="toolbar"><div class="chips">
      <button class="chip ${ui.scoutFilter === 'trial' ? 'on' : ''}" data-act="scout-filter" data-f="trial">On trial (${groups.trial.length})</button>
      <button class="chip ${ui.scoutFilter === 'signed' ? 'on' : ''}" data-act="scout-filter" data-f="signed">Signed (${groups.signed.length})</button>
      <button class="chip ${ui.scoutFilter === 'not-selected' ? 'on' : ''}" data-act="scout-filter" data-f="not-selected">Not selected (${groups['not-selected'].length})</button></div>
      ${canPeopleEdit() ? '<button class="btn primary" data-act="person-new" data-kind="trialist">+ New trialist</button>' : ''}</div>
    ${base.length ? filterBar('scouting', base, list.length) : ''}
    ${list.length ? `<ul class="plist2">${list.map(personCard).join('')}</ul>` : `<p class="empty">${base.length ? 'No one matches this search. Try fewer filters.' : ui.scoutFilter === 'trial' ? 'Nobody on trial right now. Add a trialist to start their trial and reports.' : 'Nobody here yet.'}</p>`}`;
}

function viewPerson(id) {
  const p = person(id);
  if (!p) { ui.personId = null; return ui.view === 'players' ? viewPlayers() : viewScouting(); }
  const reps = reportsFor(id), avgs = cornerAverages(reps), ti = trialInfo(p), edit = canPeopleEdit();
  setTimeout(() => loadPdfLib().catch(() => {}), 300); // get the PDF maker ready so Export opens straight away
  const [stLabel, stCls] = STATUS[p.status] || [p.status, ''];
  const age = ageOn(p.dob);
  const bio = [
    ['Date of birth', p.dob ? fmtDate(p.dob, true) : '—'], ['Age', age !== null ? age + ' years' : '—'],
    ['Preferred foot', p.foot || '—'], ['Position', p.position || '—'],
    ['Height', p.height ? p.height + ' cm' : '—'], ['Weight', p.weight ? p.weight + ' kg' : '—'],
    ['Region', p.region || '—'], ['City / town', p.city || '—'],
  ];
  const lastRec = reps.find((r) => r.recommendation)?.recommendation;
  const trialBox = trialPeriodBox(p);
  return `<button class="link back no-print" data-act="close-person">‹ Back to ${ui.view === 'players' ? 'players' : 'scouting'}</button>
    <section class="panel profile">
      <div class="prof-top">
        <div class="prof-photo">${avatar(p, 'av-big')}${edit ? `<button class="btn small" data-act="photo-pick" data-id="${esc(p.id)}">${photoOf(p.id) ? 'Change photo' : 'Add photo'}</button>` : ''}</div>
        <div class="prof-id"><h2>${esc(p.name)}</h2><span class="pill ${stCls}">${esc(stLabel)}</span>

          ${p.joinedOn ? `<p class="muted small">Joined ${fmtDate(p.joinedOn, true)}</p>` : ''}
          <div class="actions no-print profile-actions">${edit ? `<button class="btn small" data-act="person-edit" data-id="${esc(p.id)}">Edit details</button><label class="btn small file-btn">${icon('camera')} Add pictures<input type="file" accept="image/*" multiple data-change="gallery-add" data-id="${esc(p.id)}" hidden></label>` : ''}<button class="btn small" data-act="person-pdf" data-id="${esc(p.id)}">${icon('download')} Export PDF</button><button class="btn small wa" data-act="person-share" data-id="${esc(p.id)}">${icon('whatsapp')} Share</button></div></div>
      </div>
      ${trialBox}
      <dl class="bio">${bio.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${p.notes ? `<p class="small"><b>Notes:</b> ${esc(p.notes)}</p>` : ''}
    </section>
    ${isTrialist(p) && edit ? `<section class="panel decision"><h3>Trial decision</h3>
      ${lastRec ? `<p class="small">Latest recommendation: <b>${esc(RECS[lastRec])}</b></p>` : '<p class="muted small">No recommendation in the reports yet.</p>'}
      <div class="actions"><button class="btn primary" data-act="decide" data-d="sign" data-id="${esc(p.id)}">${icon('check')} Sign as player</button>
        <button class="btn" data-act="decide" data-d="extend" data-id="${esc(p.id)}">Extend trial</button>
        <button class="btn danger" data-act="decide" data-d="no" data-id="${esc(p.id)}">Not selected</button></div></section>` : ''}
    ${(() => { const f = canPeopleEdit() ? devFocusFor(p.id) : null; return f ? `<section class="panel dev-focus"><div class="panel-h"><h3>Working on</h3><button class="btn small" data-act="go-creport" data-id="${esc(f.r.id)}">Programme</button></div>
      <div class="dev-grid"><div><div class="muted small">Strength</div><b>${esc(f.strength || '—')}</b></div><div><div class="muted small">Weakness to work on</div><b>${esc(f.weakness || '—')}</b></div></div>
      <p class="muted small" style="margin:.4rem 0 0">From the training programme for the week of ${fmtDate(f.r.date, true)}${f.r.authorName ? ', by ' + esc(f.r.authorName) : ''}.</p></section>` : ''; })()}
    ${canPeopleEdit() ? playerStats(p.id) : ''}
    ${gallerySection(p, edit)}
    ${memoriesForPerson(p)}
    ${testsSection(p, edit)}
    <section class="panel"><div class="panel-h"><h3>Four Corner profile</h3></div>${reps.length ? cornersGrid(avgs, reps.length) : '<p class="muted">No reports yet.</p>'}</section>
    <section class="panel"><div class="panel-h"><h3>Reports (${reps.length})</h3>${edit ? `<button class="btn small primary" data-act="report-new" data-id="${esc(p.id)}">+ Add report</button>` : ''}</div>
      ${reps.length ? reps.map((r) => reportCard(r, p)).join('') : `<p class="muted">${edit ? 'Add the first report: score each corner and write a summary.' : 'No reports yet.'}</p>`}</section>
    ${canPeopleDelete() ? `<p class="no-print" style="text-align:center"><button class="btn small danger" data-act="person-delete" data-id="${esc(p.id)}">Delete ${esc(p.name)}</button></p>` : ''}`;
}

/* ---------------- modals ---------------- */
// Older records only have one "name": treat the last word as the last name.
function splitName(p) {
  if (p.firstName || p.lastName) return { first: p.firstName || '', last: p.lastName || '' };
  const parts = String(p.name || '').trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] } : { first: parts[0] || '', last: '' };
}
const lastNameOf = (p) => splitName(p).last || p.name;
function personModal(p, kind) {
  const isNew = !p;
  const trialist = isNew ? kind === 'trialist' : !!p.trialStart;
  p = p || { name: '', dob: '', foot: '', height: '', weight: '', region: '', city: '', position: '', notes: '', status: kind === 'trialist' ? 'trial' : 'active', trialStart: kind === 'trialist' ? todayISO() : '', trialEnd: kind === 'trialist' ? addDays(todayISO(), 13) : '' };
  openModal(`<h2>${isNew ? (trialist ? 'New trialist' : 'Add player') : 'Edit details'}</h2>
    <form data-form="person" data-id="${isNew ? '' : esc(p.id)}">
      ${isNew ? `<div class="photo-pick"><span class="av-big av-none" id="pp-prev">${icon('camera', 'ico lg')}</span><button type="button" class="btn small" data-act="photo-pick-new">Add photo</button><input type="hidden" name="photo"></div>` : ''}
      <div class="row2"><label>First name(s)<input name="firstName" required maxlength="60" autocomplete="off" value="${esc(splitName(p).first)}"></label>
        <label>Last name<input name="lastName" required maxlength="60" autocomplete="off" value="${esc(splitName(p).last)}"></label></div>
      <div class="row2"><label>Date of birth<input name="dob" type="date" value="${esc(p.dob)}" max="${todayISO()}"></label>
        <label>Position<input name="position" list="positions" maxlength="40" value="${esc(p.position)}"></label></div>
      <datalist id="positions">${POSITIONS.map((x) => `<option value="${x}">`).join('')}</datalist>
      <div class="label-like">Preferred foot</div>
      <div class="seg three">${['Right', 'Left', 'Both'].map((f) => `<label><input type="radio" name="foot" value="${f}" ${p.foot === f ? 'checked' : ''}><span>${f}</span></label>`).join('')}</div>
      <div class="row2"><label>Height (cm)<input name="height" type="number" inputmode="decimal" min="80" max="230" step="0.5" value="${esc(p.height)}"></label>
        <label>Weight (kg)<input name="weight" type="number" inputmode="decimal" min="15" max="150" step="0.1" value="${esc(p.weight)}"></label></div>
      <div class="row2"><label>Region<input name="region" list="regions" maxlength="40" value="${esc(p.region)}"></label>
        <label>City / town<input name="city" maxlength="60" value="${esc(p.city)}"></label></div>
      <datalist id="regions">${REGIONS.map((x) => `<option value="${x}">`).join('')}</datalist>
      ${trialist ? `<div class="row2"><label>Trial starts<input name="trialStart" type="date" required value="${esc(p.trialStart)}"></label>
        <label>Trial ends<input name="trialEnd" type="date" value="${esc(p.trialEnd || '')}"></label></div>` : ''}
      ${!isNew && ['active', 'left'].includes(p.status) ? `<label>Status<select name="status"><option value="active" ${p.status === 'active' ? 'selected' : ''}>Player (active)</option><option value="left" ${p.status === 'left' ? 'selected' : ''}>Left the academy</option></select></label>` : ''}
      <label>Notes <span class="opt">(optional)</span><textarea name="notes" rows="2" maxlength="600">${esc(p.notes)}</textarea></label>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div>
    </form>`);
}

function reportModal(personId, r) {
  const p = person(personId);
  const isNew = !r;
  r = r || { date: todayISO(), scores: {}, comments: {}, summary: '', recommendation: '', stage: isTrialist(p) ? 'trial' : 'progress' };
  openModal(`<h2>${isNew ? 'New report' : 'Edit report'}: ${esc(p.name)}</h2>
    <form data-form="report" data-pid="${esc(personId)}" data-id="${isNew ? '' : esc(r.id)}">
      <div class="row2"><label>Date<input name="date" type="date" required value="${esc(r.date)}" max="${todayISO()}"></label>
        <label>Type<select name="stage"><option value="trial" ${r.stage === 'trial' ? 'selected' : ''}>Trial report</option><option value="progress" ${r.stage === 'progress' ? 'selected' : ''}>Progress report</option></select></label></div>
      ${CORNERS.map(([k, label, hint], i) => `<fieldset class="corner-f c${i + 1}"><legend>${esc(label)}</legend><p class="muted small">${esc(hint)}</p>
        <div class="scores" role="radiogroup" aria-label="${esc(label)} score">${[1, 2, 3, 4, 5].map((v) => `<label data-tip="${SCORE_LABELS[v]}"><input type="radio" name="s-${k}" value="${v}" ${score(r.scores?.[k]) === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
        <textarea name="c-${k}" rows="2" maxlength="800">${esc(r.comments?.[k] || '')}</textarea></fieldset>`).join('')}
      <p class="muted small">Scores: 1 Poor · 2 Below standard · 3 At standard · 4 Good · 5 Excellent</p>
      <label>Summary<textarea name="summary" rows="4" required maxlength="2000">${esc(r.summary)}</textarea></label>
      <label>Recommendation <span class="opt">(optional)</span><select name="recommendation"><option value="">—</option>${Object.entries(RECS).map(([k, v]) => `<option value="${k}" ${r.recommendation === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="actions">${!isNew ? `<button type="button" class="btn danger" data-act="report-delete" data-id="${esc(r.id)}">Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save report</button></div>
    </form>`, 'wide');
}

/* ---------------- actions & forms ---------------- */
Object.assign(CHANGES, { pf: (el) => { ui.pf[el.dataset.view][el.dataset.k] = el.value; render(); } });
Object.assign(INPUTS, { pq: (el) => { ui.pf[el.dataset.view].q = el.value; } });
Object.assign(ACTIONS, {
  'pf-toggle': () => { ui.pfOpen = !ui.pfOpen; render(); },
  'pf-clear': (el) => { const q = ui.pf[el.dataset.view].q, s = ui.pf[el.dataset.view].sort; ui.pf[el.dataset.view] = { ...blankFilters(), q, sort: s }; render(); },
  'pf-remove': (el) => { ui.pf[el.dataset.view][el.dataset.k] = ''; render(); },
  'people-filter': (el) => { ui.peopleFilter = el.dataset.f; ui.album = null; render(); },
  'scout-filter': (el) => { ui.scoutFilter = el.dataset.f; render(); },
  'open-person': (el) => { ui.personId = el.dataset.id; render(); toTop(); },
  'close-person': () => { ui.personId = null; render(); },
  'person-new': (el) => personModal(null, el.dataset.kind),
  'person-edit': (el) => personModal(person(el.dataset.id)),
  'photo-pick': (el) => pickFile('image/*', async (file) => {
    try { await R.save('photo', { id: 'photo-' + el.dataset.id, data: await readPhoto(file) }); render(); toast('Photo saved'); } catch { toast('That image could not be read.'); }
  }),
  'photo-pick-new': () => pickFile('image/*', async (file) => {
    try { const d = await readPhoto(file); const f = $('#modal form'); f.elements.photo.value = d; $('#pp-prev').outerHTML = `<img class="av-big" id="pp-prev" src="${d}" alt="">`; } catch { toast('That image could not be read.'); }
  }),
  'person-delete': async (el) => {
    const p = person(el.dataset.id);
    if (!confirm(`Delete ${p.name} and all their reports, test results and pictures? This cannot be undone.`)) return;
    for (const r of reportsFor(p.id)) await R.remove(r.id);
    for (const t of testsFor(p.id)) await R.remove(t.id);
    for (const g of galleryOf(p.id)) { await R.remove(g.id); await Gallery.removeFile(g.path); }
    await R.remove('photo-' + p.id); await R.remove(p.id);
    ui.personId = null; render(); toast('Deleted');
  },
  'report-new': (el) => reportModal(el.dataset.id),
  'report-edit': (el) => { const r = R.get(el.dataset.id); reportModal(r.personId, r); },
  'report-delete': async (el) => { if (!confirm('Delete this report?')) return; await R.remove(el.dataset.id); closeModal(); render(); toast('Report deleted'); },
  decide: async (el) => {
    const p = person(el.dataset.id), d = el.dataset.d;
    if (d === 'extend') {
      openModal(`<h2>Extend ${esc(p.name)}'s trial</h2><form data-form="extend" data-id="${esc(p.id)}">
        <label>New end date<input name="trialEnd" type="date" required min="${todayISO()}" value="${addDays(p.trialEnd && p.trialEnd > todayISO() ? p.trialEnd : todayISO(), 14)}"></label>
        <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Extend</button></div></form>`);
      return;
    }
    if (d === 'sign') {
      if (!confirm(`Sign ${p.name} as a Sumagna Academy player? Their details and reports move to Players.`)) return;
      Object.assign(p, { status: 'active', joinedOn: todayISO(), trialEnd: p.trialEnd && p.trialEnd < todayISO() ? p.trialEnd : todayISO(), decision: { result: 'signed', date: todayISO(), by: me().name } });
      await R.save('person', p); render(); toast(`${p.name} is now a Sumagna player`);
    }
    if (d === 'no') {
      if (!confirm(`Mark ${p.name} as not selected? Their reports are kept under Scouting.`)) return;
      Object.assign(p, { status: 'not-selected', trialEnd: p.trialEnd && p.trialEnd < todayISO() ? p.trialEnd : todayISO(), decision: { result: 'not-selected', date: todayISO(), by: me().name } });
      await R.save('person', p); render(); toast('Saved');
    }
  },
});
Object.assign(FORMS, {
  'pf-search'(f) { ui.pf[f.dataset.view].q = f.querySelector('[data-input=pq]').value; render(); },
  async person(f, fd) {
    const id = f.dataset.id, existing = id ? person(id) : null;
    const num = (k) => { const v = parseFloat(fd.get(k)); return v > 0 ? v : ''; };
    const firstName = (fd.get('firstName') || '').trim().replace(/\s+/g, ' '), lastName = (fd.get('lastName') || '').trim().replace(/\s+/g, ' ');
    if (!firstName || !lastName) return toast('Enter both the first and last name');
    const rec = {
      firstName, lastName, name: `${firstName} ${lastName}`, dob: fd.get('dob') || '', position: (fd.get('position') || '').trim(), foot: fd.get('foot') || '',
      height: num('height'), weight: num('weight'), region: (fd.get('region') || '').trim(), city: (fd.get('city') || '').trim(), notes: (fd.get('notes') || '').trim(),
    };
    if (fd.has('trialStart')) {
      rec.trialStart = fd.get('trialStart'); rec.trialEnd = fd.get('trialEnd') || '';
      if (rec.trialEnd && rec.trialEnd < rec.trialStart) return toast('The trial cannot end before it starts');
    }
    if (fd.has('status')) rec.status = fd.get('status');
    let p;
    if (existing) p = Object.assign(existing, rec);
    else {
      const trialist = fd.has('trialStart');
      p = { id: uid(), createdAt: nowISO(), createdBy: me().name, createdById: me().id, status: trialist ? 'trial' : 'active', joinedOn: trialist ? '' : todayISO(), ...rec };
    }
    await R.save('person', p);
    const photo = fd.get('photo');
    if (photo) await R.save('photo', { id: 'photo-' + p.id, data: photo });
    closeModal();
    if (!existing) { ui.personId = p.id; ui.view = p.status === 'trial' ? 'scouting' : 'players'; }
    render(); toast('Saved');
  },
  async report(f, fd) {
    const scores = {}, comments = {};
    for (const [k] of CORNERS) { const s = +fd.get('s-' + k); if (s) scores[k] = s; const c = (fd.get('c-' + k) || '').trim(); if (c) comments[k] = c; }
    const summary = (fd.get('summary') || '').trim();
    if (!summary) return toast('Write a summary');
    const id = f.dataset.id, existing = id ? R.get(id) : null;
    const rec = { date: fd.get('date'), stage: fd.get('stage'), scores, comments, summary, recommendation: fd.get('recommendation') || '' };
    await R.save('report', existing ? Object.assign(existing, rec, { editedAt: nowISO(), editedBy: me().name })
      : { personId: f.dataset.pid, createdAt: nowISO(), authorId: me().id, authorName: me().name, authorRole: role(), ...rec });
    closeModal(); render(); toast('Report saved');
  },
  async extend(f, fd) {
    const p = person(f.dataset.id);
    if (!p.trialOriginalEnd) p.trialOriginalEnd = p.trialEnd || '';
    Object.assign(p, { status: 'extended', trialEnd: fd.get('trialEnd'), extensions: (p.extensions || 0) + 1 });
    await R.save('person', p); closeModal(); render(); toast(`Trial extended to ${fmtDate(p.trialEnd, true)}`);
  },
});

/* ---------------- technical tests (juggling) ---------------- */
const testsFor = (id) => R.all('skilltest').filter((t) => t.personId === id).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const passCount = (t) => SKILLS.filter(([k]) => t.results?.[k]?.r === 'pass').length;
const testedCount = (t) => SKILLS.filter(([k]) => t.results?.[k]).length;
function resultTag(res, short = false) {
  if (!res) return '<span class="muted">—</span>';
  if (res.r === 'pass') return `<span class="tr pass">${icon('check')}${short ? '' : ' Pass'}</span>`;
  return `<span class="tr fail">${icon('x')}${short ? '' : ' Fail'}${res.n !== undefined ? ` <b>${res.n}</b>` : ''}</span>`;
}
// One skill: Pass / Fail buttons, and a "reached" box that shows when Fail is picked. Tap a picked button again to clear it.
function skillField(prefix, k, label, res) {
  return `<div class="sk"><div class="sk-l">${esc(label)}</div>
    <div class="sk-b"><label><input type="radio" name="r-${prefix}-${k}" value="pass" ${res?.r === 'pass' ? 'checked' : ''}><span>Pass</span></label><label><input type="radio" name="r-${prefix}-${k}" value="fail" ${res?.r === 'fail' ? 'checked' : ''}><span>Fail</span></label></div>
    <input class="sk-n" name="n-${prefix}-${k}" type="number" inputmode="numeric" min="0" max="10000" step="1" aria-label="${esc(label)}: number reached" value="${res?.n ?? ''}"></div>`;
}
function readSkills(fd, prefix) {
  const results = {};
  for (const [k] of SKILLS) {
    const r = fd.get(`r-${prefix}-${k}`);
    if (!r) continue;
    results[k] = { r };
    const n = (fd.get(`n-${prefix}-${k}`) || '').trim();
    if (r === 'fail' && n !== '') results[k].n = Math.max(0, Math.round(+n) || 0);
  }
  return results;
}
// one row of the tests table (also used in the "all tests" window)
const testRow = (t, edit) => `<tr ${edit ? `class="click" data-act="test-edit" data-id="${esc(t.id)}"` : ''}><td class="nowrap">${fmtDate(t.date, true)}</td>${SKILLS.map(([k]) => `<td>${resultTag(t.results[k], true)}</td>`).join('')}<td class="r"><b>${passCount(t)}</b>/${testedCount(t)}</td></tr>${t.note ? `<tr class="tnote"><td colspan="${SKILLS.length + 2}">${esc(t.note)}</td></tr>` : ''}`;
const testTable = (rows, edit) => `<div class="table-wrap"><table class="ttable"><thead><tr><th>Date</th>${SKILLS.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th class="r">Passed</th></tr></thead><tbody>${rows.map((t) => testRow(t, edit)).join('')}</tbody></table></div>`;
// progress for one skill across all tests: when first passed, or best number so far
function skillProgress(tests, k) {
  const chrono = [...tests].reverse();
  const firstPass = chrono.find((t) => t.results[k]?.r === 'pass');
  const best = Math.max(-1, ...tests.map((t) => (t.results[k]?.r === 'fail' && t.results[k].n !== undefined ? t.results[k].n : -1)));
  return firstPass ? `Passed since ${fmtDate(firstPass.date, true)}` : best >= 0 ? `Best so far ${best}` : tests.some((t) => t.results[k]) ? 'Not passed yet' : 'Not tested';
}
const RECENT_TESTS = 5, CHART_TESTS = 12;
// Profile section: kept short however many tests there are (latest result, last 12 in a chart, last 5 in the table; the rest one tap away)
function testsSection(p, edit) {
  const tests = testsFor(p.id);
  const head = `<div class="panel-h"><h3>Technical tests</h3>${edit ? `<button class="btn small primary" data-act="test-new" data-id="${esc(p.id)}">+ Add result</button>` : ''}</div>`;
  if (!tests.length) return `<section class="panel">${head}<p class="muted">${edit ? 'No technical tests yet. Add a result here, or record the whole squad at once from Players → Technical test.' : 'No technical tests yet.'}</p></section>`;
  const latest = tests[0];
  const tiles = SKILLS.map(([k, label]) => { const res = latest.results[k]; return `<div class="skt ${res ? res.r : ''}"><div class="skt-l">${esc(label)}</div><div class="skt-v">${resultTag(res)}</div><div class="skt-s">${esc(skillProgress(tests, k))}</div></div>`; }).join('');
  const passedEver = SKILLS.filter(([k]) => tests.some((t) => t.results[k]?.r === 'pass')).length;
  const shown = tests.slice(0, CHART_TESTS).reverse();
  const trend = shown.map((t, i) => `<div class="tt-col" data-tip="${esc(fmtDate(t.date, true))}: passed ${passCount(t)} of ${testedCount(t)}"><div class="tt-bar"><span style="height:${(passCount(t) / SKILLS.length) * 100}%"></span></div><div class="tt-n">${passCount(t)}</div></div>`).join('');
  const trendDates = shown.length > 1 ? `<div class="tt-dates"><span>${esc(fmtDate(shown[0].date, true))}</span><span>${esc(fmtDate(shown[shown.length - 1].date, true))}</span></div>` : '';
  return `<section class="panel">${head}
    <p class="small">Latest test ${fmtDate(latest.date, true)}: <b>passed ${passCount(latest)} of ${testedCount(latest)}</b> · ${tests.length} test${tests.length === 1 ? '' : 's'} since ${fmtDate(tests[tests.length - 1].date, true)} · passed at least once: ${passedEver} of ${SKILLS.length} skills</p>
    <div class="skts">${tiles}</div>
    ${tests.length > 1 ? `<div class="tt" aria-label="Skills passed per test">${trend}</div>${trendDates}<p class="muted small" style="margin-top:.25rem">Skills passed (out of ${SKILLS.length}) at ${tests.length > CHART_TESTS ? `the last ${CHART_TESTS} tests` : 'each test'}.</p>` : ''}
    <h4 class="tt-h">${tests.length > RECENT_TESTS ? `Latest ${RECENT_TESTS} tests` : `All tests (${tests.length})`}</h4>
    ${testTable(tests.slice(0, RECENT_TESTS), edit)}
    <div class="actions" style="margin-top:.5rem">${tests.length > RECENT_TESTS ? `<button class="btn small" data-act="tests-all" data-id="${esc(p.id)}">See all ${tests.length} tests</button>` : ''}<span class="muted small grow">${icon('check')} Pass · ${icon('x')} Fail, with the number reached${edit ? ' · tap a row to change it' : ''}</span></div></section>`;
}
// every test, one year at a time
function testsAllModal(pid, year) {
  const p = person(pid), tests = testsFor(pid);
  const years = [...new Set(tests.map((t) => t.date.slice(0, 4)))];
  year = years.includes(year) ? year : years[0];
  const rows = tests.filter((t) => t.date.startsWith(year));
  const pass = SKILLS.map(([k, l]) => { const yr = rows.filter((t) => t.results[k]); const n = yr.filter((t) => t.results[k].r === 'pass').length; return `<div class="skt"><div class="skt-l">${esc(l)}</div><div class="skt-v"><b>${yr.length ? `${n}/${yr.length}` : '—'}</b></div><div class="skt-s">passed in ${esc(year)}</div></div>`; }).join('');
  openModal(`<h2>Technical tests</h2><p class="muted small">${esc(p?.name || '')} · ${tests.length} tests in total</p>
    ${years.length > 1 ? `<div class="subtabs">${years.map((y) => `<button class="${y === year ? 'on' : ''}" data-act="tests-year" data-id="${esc(pid)}" data-y="${esc(y)}">${esc(y)}</button>`).join('')}</div>` : ''}
    <div class="skts">${pass}</div>
    ${testTable(rows, canPeopleEdit())}
    <div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button></div>`, 'wide');
}
function testModal(personId, t) {
  const p = person(personId), isNew = !t;
  openModal(`<h2>${isNew ? 'Technical test' : 'Edit technical test'}</h2><p class="muted small">${esc(p?.name || '')}</p>
    <form data-form="test" data-pid="${esc(personId)}" data-id="${isNew ? '' : esc(t.id)}">
      <label>Date<input name="date" type="date" required value="${esc(t?.date || todayISO())}"></label>
      <div class="skgrid">${SKILLS.map(([k, l]) => skillField('one', k, l, t?.results[k])).join('')}</div>
      <label>Note <span class="opt">(optional)</span><textarea name="note" rows="2" maxlength="500">${esc(t?.note || '')}</textarea></label>
      <div class="actions">${!isNew ? `<button type="button" class="btn danger" data-act="test-delete" data-id="${esc(t.id)}">Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div></form>`, 'wide');
}
// Whole squad at once, like the notebook page
function viewTestSession() {
  const s = ui.ts;
  const list = people().filter((p) => p.status === 'active' || (s.trialists && isTrialist(p))).sort((a, b) => a.name.localeCompare(b.name));
  const onDate = (pid) => R.all('skilltest').find((t) => t.personId === pid && t.date === s.date);
  const done = list.filter((p) => onDate(p.id)).length;
  return `<button class="link back" data-act="ts-close">‹ Back to players</button>
    <section class="panel"><h2 style="margin-bottom:.25rem">Technical test</h2>
      <p class="muted small">Juggling: both feet, thigh, instep, outstep, shoulder and head, one after the other, without dropping the ball. Tap <b>Pass</b> or <b>Fail</b> for each skill; for a Fail, type the number they reached. Leave a skill empty if it wasn't tested. Choose the date first.</p>
      <div class="ts-top"><label>Date of the test<input type="date" value="${esc(s.date)}" data-change="ts-date"></label>
        <label class="check"><input type="checkbox" data-change="ts-trialists" ${s.trialists ? 'checked' : ''}> Include trialists</label></div>
      ${done ? `<p class="small banner info" style="margin:.75rem 0 0">${done} player${done === 1 ? ' already has' : 's already have'} results on ${fmtDate(s.date, true)}. They are filled in below; saving updates them.</p>` : ''}</section>
    ${list.length ? `<form data-form="test-session">
      ${list.map((p) => { const t = onDate(p.id); return `<section class="panel ts-p"><div class="ts-h">${avatar(p, 'av-sm')}<b class="grow">${esc(p.name)}</b>${isTrialist(p) ? '<span class="pill">Trialist</span>' : ''}<button type="button" class="btn small" data-act="ts-allpass" data-id="${esc(p.id)}">All pass</button></div>
        <div class="skgrid">${SKILLS.map(([k, l]) => skillField(p.id, k, l, t?.results[k])).join('')}</div></section>`; }).join('')}
      <div class="ts-save"><span class="muted small grow">Only players with at least one result are saved.</span><button type="button" class="btn" data-act="ts-close">Cancel</button><button class="btn primary">Save results</button></div></form>`
    : '<p class="empty">No players yet. Add players first.</p>'}`;
}
// tap a chosen Pass/Fail again to clear it
document.addEventListener('pointerdown', (e) => { const lab = e.target.closest('.sk-b label'); if (lab) lab.dataset.was = lab.querySelector('input').checked ? '1' : ''; }, true);
document.addEventListener('click', (e) => {
  const inp = e.target.closest('.sk-b input');
  if (inp && inp.closest('label').dataset.was === '1') { inp.checked = false; inp.closest('label').dataset.was = ''; }
}, true);
Object.assign(ACTIONS, {
  'test-new': (el) => testModal(el.dataset.id),
  'tests-all': (el) => testsAllModal(el.dataset.id),
  'tests-year': (el) => testsAllModal(el.dataset.id, el.dataset.y),
  'test-edit': (el) => { const t = R.get(el.dataset.id); if (t) testModal(t.personId, t); },
  'test-delete': async (el) => { if (!confirm('Delete this test result?')) return; await R.remove(el.dataset.id); closeModal(); render(); toast('Deleted'); },
  'ts-open': () => { ui.ts = { date: todayISO(), trialists: false }; render(); toTop(); },
  'ts-close': () => { ui.ts = null; render(); toTop(); },
  'ts-allpass': (el) => { document.querySelectorAll(`input[name^="r-${CSS.escape(el.dataset.id)}-"][value="pass"]`).forEach((i) => { i.checked = true; }); },
});
Object.assign(CHANGES, {
  'ts-date': (el) => { if (isDate(el.value)) { ui.ts.date = el.value; render(); } },
  'ts-trialists': (el) => { ui.ts.trialists = el.checked; render(); },
});
Object.assign(FORMS, {
  async test(f, fd) {
    if (!canPeopleEdit()) return;
    const results = readSkills(fd, 'one');
    if (!Object.keys(results).length) return toast('Mark at least one skill as Pass or Fail');
    const date = fd.get('date'); if (!isDate(date)) return toast('Choose a date');
    const existing = f.dataset.id ? R.get(f.dataset.id) : null;
    const note = (fd.get('note') || '').trim();
    await R.save('skilltest', existing ? Object.assign(existing, { date, results, note })
      : { personId: f.dataset.pid, date, results, note, createdAt: nowISO(), byId: me().id || '', byName: me().name || '' });
    closeModal(); render(); toast('Test saved');
  },
  async 'test-session'(f, fd) {
    if (!canPeopleEdit()) return;
    const date = ui.ts.date, all = R.all('skilltest'), out = [];
    const ids = [...new Set([...f.querySelectorAll('.sk-b input')].map((i) => i.name.slice(2, i.name.lastIndexOf('-'))))];
    for (const pid of ids) {
      const results = readSkills(fd, pid);
      const existing = all.find((t) => t.personId === pid && t.date === date);
      if (!Object.keys(results).length) { if (existing) await R.remove(existing.id); continue; }
      out.push(existing ? Object.assign(existing, { results }) : { id: uid(), personId: pid, date, results, note: '', createdAt: nowISO(), byId: me().id || '', byName: me().name || '' });
    }
    if (!out.length) return toast('Nothing marked yet');
    await R.saveMany('skilltest', out);
    ui.ts = null; render(); toTop(); toast(`Saved results for ${out.length} player${out.length === 1 ? '' : 's'}`);
  },
});

/* ---------------- export a profile as a PDF ---------------- */
let pdfLib = null, pdfLogoSrc = '', pdfLogoRound = '';
// The club logo as a smooth round picture for PDFs (a square picture on a circle showed rough corners)
function roundLogo(src) {
  return new Promise((res) => {
    if (!src) return res('');
    const img = new Image();
    img.onload = () => {
      const S = 600, c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); x.closePath(); x.fillStyle = '#fff'; x.fill(); x.save(); x.clip();
      const k = 0.86 * S, r = img.width / img.height, w = r >= 1 ? k : k * r, h = r >= 1 ? k / r : k;
      x.drawImage(img, (S - w) / 2, (S - h) / 2, w, h); x.restore();
      res(c.toDataURL('image/png'));
    };
    img.onerror = () => res('');
    img.src = src;
  });
}
async function pdfLogo() {
  const src = R.get('settings')?.logo || CLUB.logo || '';
  if (src !== pdfLogoSrc) { pdfLogoSrc = src; pdfLogoRound = await roundLogo(src); }
  return pdfLogoRound;
}
function drawPdfLogo(doc, x, y, d) {
  if (pdfLogoRound) { try { doc.addImage(pdfLogoRound, 'PNG', x, y, d, d, 'club-logo', 'SLOW'); return; } catch (e) { /* fall through */ } }
  doc.setFillColor(255, 255, 255); doc.circle(x + d / 2, y + d / 2, d / 2, 'F');
}
function loadPdfLib() {
  pdfLogo().catch(() => {});
  return pdfLib ||= new Promise((res, rej) => {
    if (window.jspdf) return res(window.jspdf);
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => (window.jspdf ? res(window.jspdf) : rej(new Error('PDF maker missing')));
    s.onerror = () => { pdfLib = null; rej(new Error('Could not load the PDF maker')); };
    document.head.appendChild(s);
  });
}
// plain text for the PDF's built-in font (no curly quotes, dashes or symbols it can't draw)
const pdfText = (v) => String(v ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
const imgType = (d) => (/^data:image\/png/i.test(d) ? 'PNG' : /^data:image\/jpe?g/i.test(d) ? 'JPEG' : null);
function buildProfilePdf(p) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, M = 14, CW = W - 2 * M, BLUE = [16, 51, 166], INK = [20, 24, 40], MUTED = [100, 106, 125], LINE = [218, 222, 232], GREEN = [18, 128, 74], RED = [192, 57, 43];
  const club = R.get('settings')?.name || CLUB.name, logo = R.get('settings')?.logo || CLUB.logo;
  let y = 0;
  const T = (txt, x, yy, o = {}) => { doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size || 10); doc.setTextColor(...(o.color || INK)); doc.text(pdfText(txt), x, yy, o.align ? { align: o.align } : undefined); };
  const wrap = (txt, w, size = 10) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(size); return doc.splitTextToSize(pdfText(txt), w); };
  const room = (h) => { if (y + h > H - 16) { doc.addPage(); y = 16; return true; } return false; };
  const heading = (txt) => { room(16); y += 4; T(txt, M, y, { bold: true, size: 13, color: BLUE }); y += 2.5; doc.setDrawColor(...BLUE); doc.setLineWidth(0.5); doc.line(M, y, M + CW, y); y += 6; };
  const para = (txt, size = 10, color = INK) => { for (const line of wrap(txt, CW, size)) { room(5); T(line, M, y, { size, color }); y += size * 0.45; } y += 1.5; };

  // header band
  doc.setFillColor(...BLUE); doc.rect(0, 0, W, 30, 'F');
  if (imgType(logo)) drawPdfLogo(doc, M, 5, 20);
  T(club, M + 25, 14, { bold: true, size: 16, color: [255, 255, 255] });
  T(isTrialist(p) ? 'Trialist profile' : 'Player profile', M + 25, 21, { size: 10, color: [220, 228, 255] });
  T('Exported ' + fmtDate(todayISO(), true), W - M, 21, { size: 9, color: [220, 228, 255], align: 'right' });
  y = 40;

  // photo, name and details
  const ph = photoOf(p.id);
  let x0 = M;
  if (ph && imgType(ph)) { try { doc.addImage(ph, imgType(ph), M, y, 34, 34); doc.setDrawColor(...LINE); doc.rect(M, y, 34, 34); x0 = M + 40; } catch (e) { /* no photo */ } }
  T(p.name, x0, y + 6, { bold: true, size: 18 });
  const [stLabel] = STATUS[p.status] || [p.status];
  T(stLabel + (p.joinedOn ? '  ·  joined ' + fmtDate(p.joinedOn, true) : ''), x0, y + 12, { size: 10, color: MUTED });
  const age = ageOn(p.dob);
  const bio = [['Date of birth', p.dob ? fmtDate(p.dob, true) : '-'], ['Age', age !== null ? age + ' years' : '-'], ['Position', p.position || '-'], ['Preferred foot', p.foot || '-'],
    ['Height', p.height ? p.height + ' cm' : '-'], ['Weight', p.weight ? p.weight + ' kg' : '-'], ['Region', p.region || '-'], ['City / town', p.city || '-']];
  const colW = (W - M - x0) / 2;
  bio.forEach(([k, v], i) => { const bx = x0 + (i % 2) * colW, by = y + 19 + Math.floor(i / 2) * 9; T(k, bx, by, { size: 8, color: MUTED }); T(v, bx, by + 4, { size: 10, bold: true }); });
  y += Math.max(ph ? 38 : 0, 19 + 4 * 9) + 2;
  if (p.trialStart) {
    const ti = trialInfo(p);
    para(`Trial period: ${fmtDate(p.trialStart, true)}${p.trialEnd ? ' to ' + fmtDate(p.trialEnd, true) : ''}${p.extensions ? `  (extended ${p.extensions} time${p.extensions === 1 ? '' : 's'}${p.trialOriginalEnd ? ', first planned to end ' + fmtDate(p.trialOriginalEnd, true) : ''})` : ''}${ti && isTrialist(p) ? '  ·  ' + ti.text : ''}`);
  }
  if (p.decision?.result) para(`Trial decision: ${p.decision.result}${p.decision.date ? ' on ' + fmtDate(p.decision.date, true) : ''}${p.decision.by ? ' by ' + p.decision.by : ''}`);
  if (p.notes) para('Notes: ' + p.notes);

  // technical tests
  const tests = testsFor(p.id);
  heading('Technical tests (juggling)');
  if (!tests.length) para('No technical tests recorded.', 10, MUTED);
  else {
    const latest = tests[0];
    para(`Latest test ${fmtDate(latest.date, true)}: passed ${passCount(latest)} of ${testedCount(latest)}.  ${tests.length} test${tests.length === 1 ? '' : 's'} since ${fmtDate(tests[tests.length - 1].date, true)}.`);
    room(22);
    const bw = (CW - 5 * 3) / 6;
    SKILLS.forEach(([k, l], i) => {
      const bx = M + i * (bw + 3), res = latest.results[k];
      doc.setFillColor(244, 246, 251); doc.roundedRect(bx, y, bw, 19, 2, 2, 'F');
      doc.setFillColor(...(res ? (res.r === 'pass' ? GREEN : RED) : LINE)); doc.rect(bx, y, bw, 1.2, 'F');
      T(l, bx + 2, y + 5.5, { size: 8, color: MUTED, bold: true });
      T(res ? (res.r === 'pass' ? 'Pass' : 'Fail' + (res.n !== undefined ? ' ' + res.n : '')) : '-', bx + 2, y + 11, { size: 11, bold: true, color: res ? (res.r === 'pass' ? GREEN : RED) : MUTED });
      wrap(skillProgress(tests, k), bw - 3, 6.5).slice(0, 2).forEach((ln, j) => T(ln, bx + 2, y + 14.5 + j * 2.8, { size: 6.5, color: MUTED }));
    });
    y += 25;
    // summary for each year
    const years = [...new Set(tests.map((t) => t.date.slice(0, 4)))];
    const ycols = [['Year', 22], ['Tests', 18], ...SKILLS.map(([, l]) => [l, (CW - 40) / 6])];
    const yhead = () => { doc.setFillColor(...BLUE); doc.rect(M, y - 4.5, CW, 7, 'F'); let cx = M; ycols.forEach(([l, w], i) => { T(l, i === 0 ? cx + 2 : cx + w / 2, y, { size: 8, bold: true, color: [255, 255, 255], align: i === 0 ? undefined : 'center' }); cx += w; }); y += 7; };
    room(16); T('Passes by year (passed / tested)', M, y, { bold: true, size: 10 }); y += 6; yhead();
    years.forEach((yr, r) => {
      if (room(7)) yhead();
      const rows = tests.filter((t) => t.date.startsWith(yr));
      if (r % 2) { doc.setFillColor(246, 247, 251); doc.rect(M, y - 4.5, CW, 6.5, 'F'); }
      let cx = M; T(yr, cx + 2, y, { size: 8.5, bold: true }); cx += 22; T(String(rows.length), cx + 9, y, { size: 8.5, align: 'center' }); cx += 18;
      SKILLS.forEach(([k], i) => { const tested = rows.filter((t) => t.results[k]), n = tested.filter((t) => t.results[k].r === 'pass').length, w = ycols[i + 2][1]; T(tested.length ? `${n}/${tested.length}` : '-', cx + w / 2, y, { size: 8.5, align: 'center' }); cx += w; });
      y += 6.5;
    });
    y += 5;
    const since = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return d.toISOString().slice(0, 10); })();
    const recent = tests.filter((t) => t.date >= since), older = tests.length - recent.length;
    room(16); T(recent.length ? 'Every test in the last 12 months' : 'No tests in the last 12 months', M, y, { bold: true, size: 10 }); y += 6;
    // detail table, header repeated on each page
    const cols = [['Date', 30], ...SKILLS.map(([, l]) => [l, (CW - 30 - 20) / 6]), ['Passed', 20]];
    const head = () => { doc.setFillColor(...BLUE); doc.rect(M, y - 4.5, CW, 7, 'F'); let cx = M; cols.forEach(([l, w], i) => { T(l, i === 0 ? cx + 2 : cx + w / 2, y, { size: 8, bold: true, color: [255, 255, 255], align: i === 0 ? undefined : 'center' }); cx += w; }); y += 7; };
    if (recent.length) { room(14); head(); }
    recent.forEach((t, r) => {
      if (room(7)) head();
      if (r % 2) { doc.setFillColor(246, 247, 251); doc.rect(M, y - 4.5, CW, 6.5, 'F'); }
      let cx = M;
      T(fmtDate(t.date, true), cx + 2, y, { size: 8.5 }); cx += cols[0][1];
      SKILLS.forEach(([k], i) => { const res = t.results[k], w = cols[i + 1][1]; T(res ? (res.r === 'pass' ? 'Pass' : 'Fail' + (res.n !== undefined ? ' ' + res.n : '')) : '-', cx + w / 2, y, { size: 8.5, bold: !!res, color: res ? (res.r === 'pass' ? GREEN : RED) : MUTED, align: 'center' }); cx += w; });
      T(`${passCount(t)}/${testedCount(t)}`, cx + cols[7][1] / 2, y, { size: 8.5, bold: true, align: 'center' });
      y += 6.5;
      if (t.note) for (const ln of wrap('Note: ' + t.note, CW - 4, 8)) { room(5); T(ln, M + 2, y - 1, { size: 8, color: MUTED }); y += 4; }
    });
    if (older) { y += 1; para(`${older} earlier test${older === 1 ? '' : 's'} are counted in the yearly summary above; the app has every result.`, 8.5, MUTED); }
    y += 2;
  }

  // Four Corner reports
  const reps = reportsFor(p.id), avgs = cornerAverages(reps), ov = overall(avgs);
  heading('Four Corner reports');
  if (!reps.length) para('No reports yet.', 10, MUTED);
  else {
    para(`${reps.length} report${reps.length === 1 ? '' : 's'}. Average scores out of 5${ov ? ` (overall ${ov})` : ''}:`);
    room(16);
    const bw = (CW - 3 * 3) / 4;
    CORNERS.forEach(([k, l], i) => { const bx = M + i * (bw + 3); doc.setFillColor(244, 246, 251); doc.roundedRect(bx, y, bw, 13, 2, 2, 'F'); T(l, bx + 2, y + 5, { size: 8, color: MUTED, bold: true }); T(avgs[k] ? avgs[k] + ' / 5' : '-', bx + 2, y + 10.5, { size: 11, bold: true }); });
    y += 19;
    for (const r of reps) {
      room(18);
      doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y - 4, M + CW, y - 4);
      T(`${fmtDate(r.date, true)}  ·  ${r.stage === 'trial' ? 'Trial report' : 'Progress report'}${r.authorName ? '  ·  by ' + r.authorName : ''}`, M, y + 1, { bold: true, size: 10 });
      y += 6;
      T(CORNERS.map(([k, l]) => `${l.split(' ')[0]} ${r.scores?.[k] ? r.scores[k] + '/5' : '-'}`).join('    ') + (r.recommendation ? `    Recommendation: ${RECS[r.recommendation] || r.recommendation}` : ''), M, y, { size: 9, color: MUTED });
      y += 5.5;
      for (const [k, l] of CORNERS) if (r.comments?.[k]) para(`${l}: ${r.comments[k]}`, 9);
      if (r.summary) para('Summary: ' + r.summary, 9.5);
      y += 3;
    }
  }

  // footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, H - 11, W - M, H - 11);
    T(`${club}  ·  ${p.name}  ·  Confidential`, M, H - 6.5, { size: 8, color: MUTED });
    T(`Page ${i} of ${pages}`, W - M, H - 6.5, { size: 8, color: MUTED, align: 'right' });
  }
  return doc;
}
async function shareOrSave(blob, name, type = 'application/pdf', text = '') {
  const file = new File([blob], name, { type });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share(text ? { files: [file], text } : { files: [file], title: name.replace(/\.pdf$/, '') }); return true; }
    catch (e) { if (e.name === 'AbortError') return true; if (e.name !== 'NotAllowedError') console.warn(e); return false; }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(type === 'application/pdf' ? 'PDF saved to your downloads' : 'Saved to your downloads');
  return true;
}
Object.assign(ACTIONS, {
  'person-pdf': async (el) => {
    const p = person(el.dataset.id); if (!p) return;
    let blob;
    try { await loadPdfLib(); await pdfLogo(); blob = buildProfilePdf(p).output('blob'); }
    catch (e) { console.error(e); return toast('Could not make the PDF. ' + (navigator.onLine ? '' : 'Open the app once with internet, then try again.')); }
    const name = `${(R.get('settings')?.name || CLUB.name)} - ${p.name} - profile.pdf`.replace(/[\\/:*?"<>|]/g, '');
    if (await shareOrSave(blob, name)) return;
    // the phone needs a fresh tap before it will open the share sheet
    ui.pdf = { blob, name };
    openModal(`<h2>PDF ready</h2><p class="muted small">${esc(name)}</p><div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button><button class="btn primary" data-act="pdf-share">${icon('download')} Share or save</button></div>`);
  },
  'pdf-share': async () => { if (ui.pdf) { await shareOrSave(ui.pdf.blob, ui.pdf.name, 'application/pdf', ui.pdf.text || ''); closeModal(); } },
});

/* ---------------- player gallery ---------------- */
const galleryOf = (pid) => R.all('gphoto').filter((g) => pid && g.personId === pid).sort((a, b) => (b.takenOn || '').localeCompare(a.takenOn || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
const canChangePic = (g) => ['admin', 'td'].includes(role()) || (CLOUD ? g.byId === Auth.user?.id : canPeopleEdit());
const GALLERY_SHOWN = 8;
function gallerySection(p, edit) {
  const pics = galleryOf(p.id);
  const add = edit ? `<label class="btn small primary file-btn">${icon('camera')} Add pictures<input type="file" accept="image/*" multiple data-change="gallery-add" data-id="${esc(p.id)}" hidden></label>` : '';
  return `<section class="panel"><div class="panel-h"><h3>Gallery${pics.length ? ` (${pics.length})` : ''}</h3>${add}</div>
    ${pics.length ? `<div class="gal">${pics.slice(0, GALLERY_SHOWN).map((g) => `<button class="gal-i" data-act="gallery-open" data-id="${esc(g.id)}" aria-label="Open picture${g.caption ? ': ' + esc(g.caption) : ''}"><img src="${g.thumb || g.img || ''}" alt="" loading="lazy"></button>`).join('')}</div>
      ${pics.length > GALLERY_SHOWN ? `<div class="actions" style="margin-top:.5rem"><button class="btn small" data-act="gallery-all" data-id="${esc(p.id)}">See all ${pics.length} pictures</button></div>` : ''}`
    : `<p class="muted">${edit ? 'No pictures yet. Add match photos, training photos or anything else for this player.' : 'No pictures yet.'}</p>`}</section>`;
}
function galleryAllModal(pid) {
  const p = person(pid), pics = galleryOf(pid);
  const byYear = {};
  pics.forEach((g) => { const y = (g.takenOn || g.createdAt || '').slice(0, 4) || 'Undated'; (byYear[y] ||= []).push(g); });
  openModal(`<h2>Gallery</h2><p class="muted small">${esc(p?.name || '')} · ${pics.length} picture${pics.length === 1 ? '' : 's'}</p>
    ${Object.entries(byYear).map(([y, list]) => `<h4 class="tt-h">${esc(y)}</h4><div class="gal">${list.map((g) => `<button class="gal-i" data-act="gallery-open" data-id="${esc(g.id)}"><img src="${g.thumb || g.img || ''}" alt="" loading="lazy"></button>`).join('')}</div>`).join('')}
    <div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button></div>`, 'wide');
}
async function galleryViewer(id) {
  const g = R.get(id); if (!g) return;
  const list = g.personId ? galleryOf(g.personId) : albumPhotos(albumKeyOf(g)), i = list.findIndex((x) => x.id === id), p = g.personId ? person(g.personId) : null;
  const prev = list[i - 1], next = list[i + 1], edit = canChangePic(g);
  openModal(`<div class="gv-top"><b class="grow">${esc(p?.name || albumName(albumKeyOf(g)))}</b><span class="muted small">${i + 1} of ${list.length}</span></div>
    <div class="gv"><img id="gv-img" data-gid="${esc(g.id)}" src="${g.thumb || g.img || ''}" alt="${esc(g.caption || '')}">
      ${prev ? `<button class="gv-nav l" data-act="gallery-open" data-id="${esc(prev.id)}" aria-label="Previous picture">‹</button>` : ''}${next ? `<button class="gv-nav r" data-act="gallery-open" data-id="${esc(next.id)}" aria-label="Next picture">›</button>` : ''}
      <div class="gv-note muted small" id="gv-note">Loading full picture…</div></div>
    ${edit ? `<form data-form="gallery-caption" data-id="${esc(g.id)}" class="gv-form"><label class="grow">Caption <span class="opt">(optional)</span><input name="caption" maxlength="300" value="${esc(g.caption || '')}"></label><label>Date<input type="date" name="takenOn" value="${esc(g.takenOn || '')}"></label><button class="btn">Save</button></form>`
      : `${g.caption ? `<p>${esc(g.caption)}</p>` : ''}`}
    <p class="muted small">${g.takenOn ? fmtDate(g.takenOn, true) + ' · ' : ''}${g.byName ? 'added by ' + esc(g.byName) : ''}</p>
    <div class="actions">${edit ? `<button class="btn danger" data-act="gallery-delete" data-id="${esc(g.id)}">Delete</button>` : ''}<span class="grow"></span>
      ${canPeopleEdit() && g.personId ? `<button class="btn" data-act="gallery-profile" data-id="${esc(g.id)}">Use as profile photo</button>` : ''}
      ${!g.personId && canEditAlbum(albumKeyOf(g)) && R.get(albumKeyOf(g)) ? `<button class="btn" data-act="album-cover" data-id="${esc(g.id)}">Use as album cover</button>` : ''}
      <button class="btn" data-act="gallery-save" data-id="${esc(g.id)}">${icon('download')} Save</button><button class="btn" data-act="modal-close">Close</button></div>`, 'wide');
  const url = await Gallery.fullUrl(g);
  const img = document.getElementById('gv-img'), note = document.getElementById('gv-note');
  if (!img || img.dataset.gid !== id) return; // closed, or moved on to another picture
  if (url) { img.src = url; note?.remove(); }
  else if (note) note.textContent = navigator.onLine ? 'The full picture could not be loaded. This is the preview.' : 'Offline: showing the preview. The full picture opens when you are back online.';
}
async function addGalleryPictures(pid, files) {
  if (!canPeopleEdit() || !files.length) return;
  let ok = 0, bad = 0;
  toast(`Adding ${files.length} picture${files.length === 1 ? '' : 's'}…`);
  for (const file of files) {
    try {
      const full = await shrinkPhoto(file, 1600, 0.82);
      let thumb = await readPhoto(file, 320, 0.72);
      if (thumb.length > 78000) thumb = await readPhoto(file, 240, 0.6);
      const id = uid(), path = `${pid.replace(/[^A-Za-z0-9_-]/g, '')}/${id.replace(/[^A-Za-z0-9_-]/g, '')}.jpg`;
      const taken = file.lastModified ? new Date(file.lastModified).toISOString().slice(0, 10) : todayISO();
      const rec = { id: 'g-' + id, personId: pid, path, thumb, caption: '', takenOn: taken > todayISO() ? todayISO() : taken, createdAt: nowISO(), byId: Auth.user?.id || '', byName: me().name || '' };
      if (CLOUD) await Gallery.queue(path, full); else rec.img = full;
      await R.save('gphoto', rec); ok++;
    } catch (e) { console.warn(e); bad++; }
  }
  render();
  toast(`${ok} picture${ok === 1 ? '' : 's'} added${bad ? ` · ${bad} could not be read` : ''}${CLOUD && !navigator.onLine ? ' · they upload when you are back online' : ''}`);
  Sync.soon(300);
}
Object.assign(CHANGES, {
  'gallery-add': (el) => { const files = [...(el.files || [])].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name)); el.value = ''; addGalleryPictures(el.dataset.id, files); },
});
Object.assign(ACTIONS, {
  'gallery-open': (el) => galleryViewer(el.dataset.id),
  'gallery-all': (el) => galleryAllModal(el.dataset.id),
  'gallery-delete': async (el) => {
    const g = R.get(el.dataset.id); if (!g || !canChangePic(g)) return;
    if (!confirm('Delete this picture? This cannot be undone.')) return;
    await R.remove(g.id); await Gallery.removeFile(g.path); closeModal(); render(); toast('Picture deleted');
  },
  'gallery-profile': async (el) => {
    const g = R.get(el.dataset.id); if (!g || !canPeopleEdit()) return;
    const url = await Gallery.fullUrl(g);
    try {
      const blob = await (await fetch(url || g.thumb)).blob();
      await R.save('photo', { id: 'photo-' + g.personId, data: await readPhoto(blob) });
      closeModal(); render(); toast('Profile photo changed');
    } catch (e) { toast('Could not use that picture'); }
  },
  'gallery-save': async (el) => {
    const g = R.get(el.dataset.id); if (!g) return;
    const url = await Gallery.fullUrl(g);
    const blob = await (await fetch(url || g.thumb)).blob();
    const p = person(g.personId);
    await shareOrSave(blob, `${(p?.name || albumName(albumKeyOf(g)) || 'club').replace(/[\\/:*?"<>|]/g, '')} ${g.takenOn || ''}.jpg`.replace(' .jpg', '.jpg'), 'image/jpeg');
  },
});
Object.assign(FORMS, {
  async 'gallery-caption'(f, fd) {
    const g = R.get(f.dataset.id); if (!g || !canChangePic(g)) return;
    const d = fd.get('takenOn');
    await R.save('gphoto', Object.assign(g, { caption: (fd.get('caption') || '').trim(), takenOn: isDate(d) ? d : g.takenOn }));
    toast('Saved'); galleryViewer(g.id); render();
  },
});


/* ---------------- share on WhatsApp: a PDF with a short message and the link ---------------- */
const safeName = (s) => s.replace(/[\\/:*?"<>|]/g, '').replace(/[–—]/g, '-').trim();
async function sharePdf({ text, name, make }) {
  let blob;
  try { await loadPdfLib(); await pdfLogo(); blob = make().output('blob'); }
  catch (e) { console.error(e); window.open(waLink(text), '_blank', 'noopener'); return; }
  name = safeName(name);
  const file = new File([blob], name, { type: 'application/pdf' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file], text })) {
    try { await navigator.share({ files: [file], text }); return; }
    catch (e) { if (e.name === 'AbortError') return; if (e.name !== 'NotAllowedError') console.warn(e); }
    // the phone wants a fresh tap before opening the share menu
    ui.pdf = { blob, name, text };
    openModal(`<h2>Ready to share</h2><p class="muted small">${esc(name)}</p><div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button><button class="btn primary wa" data-act="pdf-share">${icon('whatsapp')} Share</button></div>`);
    return;
  }
  // laptop: WhatsApp links can't carry a file, so download the PDF and open WhatsApp with the message
  const url = URL.createObjectURL(blob); setTimeout(() => URL.revokeObjectURL(url), 120000);
  openModal(`<h2>Share on WhatsApp</h2>
    <ol class="share-steps"><li><a class="btn" href="${url}" download="${esc(name)}">${icon('download')} Download the PDF</a></li>
      <li><a class="btn primary wa" href="${waLink(text)}" target="_blank" rel="noopener">${icon('whatsapp')} Open WhatsApp with the message</a></li>
      <li class="muted small">In WhatsApp, attach the PDF you downloaded (paperclip → Document).</li></ol>
    <div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button></div>`);
}
const newDoc = () => new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
// what to put in the PDF for an alert: the player, the report or the budget month it is about
function alertShare(a) {
  const text = alertText(a), date = todayISO();
  if (a.go?.person && person(a.go.person)) { const p = person(a.go.person); return { text, name: `${club().name} - ${p.name}.pdf`, make: () => buildProfilePdf(p) }; }
  if (a.go?.creport && R.get(a.go.creport)) { const r = R.get(a.go.creport); return { text, name: `${club().name} - ${REPORT_TYPES[r.type].split(' / ')[0]} - ${crTitle(r)}.pdf`, make: () => { const d = newDoc(); buildCreportPdf(d, r); return d; } }; }
  if (a.go?.month) return { text, name: `${club().name} - budget ${monthLabel(a.go.month)}.pdf`, make: () => { const d = newDoc(); buildMonthPdf(d, a.go.month); return d; } };
  return { text, name: `${club().name} - ${a.title} ${date}.pdf`, make: () => { const d = newDoc(); buildAlertsPdf(d, [a]); return d; } };
}
function buildAlertsPdf(doc, list) {
  const k = pdfKit(doc);
  k.header('Updates', `Updates ${fmtDate(todayISO(), true)}`);
  for (const a of list) {
    k.room(16); k.T(a.title, k.M, k.y, { bold: true, size: 10.5 }); k.y += 5;
    if (a.body) k.para(a.body, 9.5, k.MUTED);
    const path = inAppPath(a.go); if (path) k.para('In the app: ' + path, 9, k.BLUE);
    doc.setDrawColor(...k.LINE); doc.setLineWidth(0.2); doc.line(k.M, k.y - 1.5, k.M + k.CW, k.y - 1.5); k.y += 3;
  }
  k.footer(`${club().name} · Updates · ${fmtDate(todayISO(), true)}`);
}
Object.assign(ACTIONS, {
  'wa-alert': (el) => { const a = buildAlerts().find((x) => x.id === el.dataset.id); if (a) sharePdf(alertShare(a)); },
  'wa-summary': (el) => {
    const all = buildAlerts(), list = (el.dataset.unread ? all.filter((a) => a.level !== 'info' || !seen.has(a.id)) : all).slice(0, 15);
    const use = list.length ? list : all.slice(0, 15);
    sharePdf({ text: summaryText(use), name: `${club().name} - updates ${todayISO()}.pdf`, make: () => { const d = newDoc(); buildAlertsPdf(d, use); return d; } });
  },
  'person-share': (el) => {
    const p = person(el.dataset.id); if (!p) return;
    const text = `*${club().name}*\n${p.name}${p.position ? ' · ' + p.position : ''}${isTrialist(p) ? ' · on trial' : ''}\n\nIn the app: ${isTrialist(p) ? 'Scouting' : 'Players'} → ${p.name}${appUrl() ? `\nLink: ${appUrl()}#person-${p.id}` : ''}`;
    sharePdf({ text, name: `${club().name} - ${p.name}.pdf`, make: () => buildProfilePdf(p) });
  },
});
