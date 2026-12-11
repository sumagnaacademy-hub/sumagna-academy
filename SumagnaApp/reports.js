'use strict';
/* Coach reports: match, training and end of term / season / year reports.
   Coaches fill in a template and send it; the admin and club director read it, and mark it read or send it back.
   The admin or club director can change the questions in each template. */

const isLead = () => ['admin', 'td'].includes(role());
const DEFAULT_TEMPLATES = {
  match: [
    { id: 'perf', label: 'Team performance', hint: '1 = poor, 5 = excellent', kind: 'rating' },
    { id: 'went', label: 'What went well', hint: '', kind: 'long' },
    { id: 'improve', label: 'What needs to improve', hint: '', kind: 'long' },
    { id: 'moments', label: 'Key moments', hint: 'Goals, big chances, changes that turned the game', kind: 'long' },
    { id: 'players', label: 'Notes on individual players', hint: '', kind: 'long' },
    { id: 'next', label: 'Focus for the next training sessions', hint: '', kind: 'long' },
  ],
  training: [
    { id: 'effort', label: 'Effort and attitude', hint: '1 = poor, 5 = excellent', kind: 'rating' },
    { id: 'plan', label: 'Session plan and drills', hint: 'Warm-up, main drills, game, cool-down', kind: 'long' },
    { id: 'went', label: 'What went well', hint: '', kind: 'long' },
    { id: 'improve', label: 'What needs to improve', hint: '', kind: 'long' },
    { id: 'standout', label: 'Standout players', hint: '', kind: 'long' },
    { id: 'concerns', label: 'Injuries or concerns', hint: '', kind: 'long' },
  ],
  programme: [
    { id: 'notes', label: 'Other notes for the week', hint: 'Equipment, pitch, injuries to manage', kind: 'long' },
  ],
  period: [
    { id: 'overall', label: 'Overall summary of the period', hint: '', kind: 'long' },
    { id: 'achieve', label: 'Achievements and highlights', hint: '', kind: 'long' },
    { id: 'dev', label: 'Player development', hint: 'Who has improved most, who needs more support', kind: 'long' },
    { id: 'improve', label: 'Areas the team must improve', hint: '', kind: 'long' },
    { id: 'next', label: 'Plans and targets for the next period', hint: '', kind: 'long' },
    { id: 'needs', label: 'Equipment, staff or support needed', hint: '', kind: 'long' },
  ],
};
const COMPETITIONS = ['League', 'Cup', 'Friendly', 'Tournament', 'Other'];
const VENUES = ['Home', 'Away', 'Neutral'];
const FOCUSES = ['Technical', 'Tactical', 'Physical', 'Psychological', 'Match preparation', 'Recovery', 'Other'];
const PERIODS = ['Term', 'Season', 'Year'];
const CR_STATUS = { draft: ['Draft', ''], submitted: ['Waiting to be read', 'warn'], reviewed: ['Read', 'ok'], changes: ['Sent back for changes', 'bad'] };

const templateFor = (type) => { const t = R.get('tpl-' + type); return t && t.questions?.length ? t : { id: 'tpl-' + type, type, questions: DEFAULT_TEMPLATES[type] }; };
const isMine = (r) => (CLOUD ? r.authorId === Auth.user?.id : true);
const creports = () => R.all('creport').filter((r) => (isLead() ? r.status !== 'draft' || isMine(r) : isMine(r)))
  .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const hasScore = (r) => r.goalsFor !== '' && r.goalsFor != null && r.goalsAgainst !== '' && r.goalsAgainst != null;
const resultOf = (r) => (!hasScore(r) ? '' : r.goalsFor > r.goalsAgainst ? 'W' : r.goalsFor < r.goalsAgainst ? 'L' : 'D');
function crTitle(r) {
  if (r.type === 'match') return `${r.team ? r.team + ' ' : ''}v ${r.opponent || 'opponent'}${hasScore(r) ? ` ${r.goalsFor}–${r.goalsAgainst}` : ''}`;
  if (r.type === 'training') return `Training${r.focus ? ': ' + r.focus : ''}${r.team ? ' · ' + r.team : ''}`;
  if (r.type === 'programme') return `${r.theme || r.periodLabel || 'Training programme'}${r.team ? ' · ' + r.team : ''}`;
  return `${r.periodLabel || `End of ${(r.periodType || 'period').toLowerCase()}`}${r.team ? ' · ' + r.team : ''}`;
}
// Guest players (not in the academy) are saved inside a match report as "guest:<name>"
const isGuest = (id) => typeof id === 'string' && id.startsWith('guest:');
const pname = (id) => (isGuest(id) ? `${id.slice(6)} (guest)` : person(id)?.name || 'Removed player');
const canEditCr = (r) => isLead() || (isMine(r) && ['draft', 'changes'].includes(r.status));
const teams = () => [...new Set(R.all('creport').map((r) => r.team).filter(Boolean))].sort();
const squad = () => [...people().filter((p) => p.status === 'active' || isTrialist(p)).sort((a, b) => a.name.localeCompare(b.name)), ...(ui.guests || [])];
// match and training reports inside a period, for the end-of-period summary
function periodSummary(from, to, team, authorId) {
  const inRange = R.all('creport').filter((r) => r.status !== 'draft' && r.date >= from && (!to || r.date <= to) && (!team || (r.team || '').toLowerCase() === team.toLowerCase()) && (!authorId || !CLOUD || r.authorId === authorId));
  const m = inRange.filter((r) => r.type === 'match' && hasScore(r)), t = inRange.filter((r) => r.type === 'training');
  const att = t.filter((r) => r.present.length);
  const g = scorerTable(m);
  return { top: g.slice(0, 10).map((x) => ({ pid: x.pid, g: x.goals, a: x.assists })), played: m.length, won: m.filter((r) => r.goalsFor > r.goalsAgainst).length, drawn: m.filter((r) => r.goalsFor === r.goalsAgainst).length, lost: m.filter((r) => r.goalsFor < r.goalsAgainst).length,
    gf: m.reduce((a, r) => a + r.goalsFor, 0), ga: m.reduce((a, r) => a + r.goalsAgainst, 0), sessions: t.length, avgPresent: att.length ? Math.round(att.reduce((a, r) => a + r.present.length, 0) / att.length) : 0 };
}
const summaryCards = (s) => `<div class="cards">${card('Matches', String(s.played), '', s.played ? `${s.won} won · ${s.drawn} drawn · ${s.lost} lost` : 'from match reports')}${card('Goals', s.played ? `${s.gf}–${s.ga}` : '—', '', s.played ? 'scored – conceded' : '')}${card('Training sessions', String(s.sessions), '', s.avgPresent ? `about ${s.avgPresent} players each` : 'from training reports')}</div>`;
const statusPill = (r) => { const [l, c] = CR_STATUS[r.status] || CR_STATUS.draft; return `<span class="pill cr-${r.status} ${c}">${esc(l)}</span>`; };

/* ---------------- list ---------------- */
function viewCreports() {
  ui.cr ||= { type: 'all', status: 'all', q: '' };
  if (ui.cr.tpl) return viewTemplateEditor(ui.cr.tpl);
  if (ui.cr.stats) return viewScorers();
  if (ui.cr.edit) return viewCreportForm(ui.cr.edit);
  if (ui.cr.open) { const r = R.get(ui.cr.open); if (r) return viewCreport(r); ui.cr.open = null; }
  const all = creports(), s = ui.cr;
  const waiting = all.filter((r) => r.status === 'submitted' && !isMine(r)).length, back = all.filter((r) => r.status === 'changes' && isMine(r)).length;
  const q = s.q.trim().toLowerCase();
  const list = all.filter((r) => (s.type === 'all' || r.type === s.type)
    && (s.status === 'all' || r.status === s.status)
    && (!q || [crTitle(r), r.team, r.authorName, r.opponent, r.competition, r.periodLabel, ...r.answers.map((a) => a.a)].join(' ').toLowerCase().includes(q)));
  const shown = list.slice(0, s.more ? 1000 : 40);
  const typeChips = [['all', 'All'], ['match', 'Match'], ['training', 'Training'], ['programme', 'Programme'], ['period', 'End of period']];
  const statuses = [['all', 'Any status'], ['submitted', 'Waiting to be read'], ['reviewed', 'Read'], ['changes', 'Sent back'], ['draft', isLead() ? 'My drafts' : 'Drafts']];
  return `<div class="page-h"><h2>Coach reports</h2><span class="grow"></span>
      <button class="btn" data-act="st-open">${icon('ball')} Goal involvements</button>
      ${isLead() ? `<button class="btn" data-act="tpl-open" data-t="match">${icon('edit')} Templates</button>` : ''}
      ${canPeopleEdit() ? '<button class="btn primary" data-act="cr-new">+ New report</button>' : ''}</div>
    ${isLead() && waiting ? `<div class="banner warn"><b>${waiting} report${waiting === 1 ? '' : 's'} waiting to be read.</b>&nbsp;<button class="link" data-act="cr-filter" data-k="status" data-v="submitted">Show reports waiting</button></div>` : ''}
    ${back ? `<div class="banner warn"><b>${back} of your reports ${back === 1 ? 'was' : 'were'} sent back for changes.</b>&nbsp;<button class="link" data-act="cr-filter" data-k="status" data-v="changes">Show them</button></div>` : ''}
    ${!isLead() ? '<p class="muted small">Your reports go to the admin and the club director. Other coaches do not see them.</p>' : ''}
    <div class="filters cr-filters"><div class="chips">${typeChips.map(([k, l]) => `<button class="chip ${s.type === k ? 'on' : ''}" data-act="cr-filter" data-k="type" data-v="${k}">${l}</button>`).join('')}</div>
      <select data-change="cr-status" aria-label="Status">${statuses.map(([k, l]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input type="search" placeholder="Search reports" value="${esc(s.q)}" data-input="cr-q" aria-label="Search reports"></div>
    ${list.length ? `<ul class="txlist cr-list">${shown.map((r) => `<li class="tx click" data-act="cr-open" data-id="${esc(r.id)}">
        <span class="cr-ic ${r.type}">${icon(r.type === 'match' ? 'ball' : r.type === 'training' ? 'clipboard' : r.type === 'programme' ? 'calendar' : 'note')}</span>
        <div class="tx-main"><div class="tx-cat">${esc(crTitle(r))}${r.type === 'match' && resultOf(r) ? ` <span class="res res-${resultOf(r)}">${resultOf(r)}</span>` : ''}</div>
          <div class="tx-sub">${fmtDate(r.date, true)}${['period', 'programme'].includes(r.type) && r.dateTo ? ' – ' + fmtDate(r.dateTo, true) : ''}${isLead() && r.authorName ? ' · ' + esc(r.authorName) : ''} · ${esc(REPORT_TYPES[r.type])}</div></div>
        ${statusPill(r)}</li>`).join('')}</ul>${list.length > shown.length ? `<div class="actions"><button class="btn" data-act="cr-more">Show all ${list.length}</button></div>` : ''}`
      : `<p class="empty">${all.length ? 'No reports match.' : canPeopleEdit() ? 'No reports yet. Tap “+ New report” to write a match, training or end-of-period report.' : 'No reports yet.'}</p>`}`;
}
function newReportModal() {
  openModal(`<h2>New report</h2><p class="muted small">Choose the kind of report.</p>
    ${Object.entries(REPORT_TYPES).map(([k, l]) => `<button class="choice" data-act="cr-start" data-t="${k}"><b>${esc(l)}</b><span class="muted small">${{ match: 'Score, formation, starting team, bench and how the game went', training: 'Who came, what you worked on and how it went', programme: 'The week\'s plan: theme, daily routine, session structure, coaching focus, and each player\'s strength and weakness', period: 'A summary of a term, season or year, with results added up for you' }[k]}</span></button>`).join('')}
    <div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Cancel</button></div>`);
}

/* ---------------- writing a report ---------------- */
function questionField(q, val) {
  const name = 'a-' + q.id;
  if (q.kind === 'rating') return `<div class="cr-q"><div class="lbl">${esc(q.label)}${q.hint ? ` <span class="opt">${esc(q.hint)}</span>` : ''}</div>
    <div class="seg five">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}" ${+val === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></div>`;
  if (q.kind === 'short') return `<label>${esc(q.label)}${q.hint ? ` <span class="opt">${esc(q.hint)}</span>` : ''}<input name="${name}" maxlength="400" value="${esc(val || '')}"></label>`;
  return `<label>${esc(q.label)}${q.hint ? ` <span class="opt">${esc(q.hint)}</span>` : ''}<textarea name="${name}" rows="3" maxlength="6000">${esc(val || '')}</textarea></label>`;
}
function playerPicker(name, label, chosen, hint) {
  const list = squad(), set = new Set(chosen);
  return `<div class="pick" data-pick="${name}"><div class="pick-h"><span class="lbl">${esc(label)} <span class="opt" data-count>${set.size ? set.size + ' chosen' : ''}</span></span><span class="grow"></span>
      <button type="button" class="link" data-act="pick-all" data-v="1">All</button><button type="button" class="link" data-act="pick-all" data-v="0">None</button></div>
    ${hint ? `<p class="muted small">${esc(hint)}</p>` : ''}
    ${list.length > 12 ? '<input type="search" class="pick-q" placeholder="Find a player" data-input="pick-q" aria-label="Find a player">' : ''}
    ${list.length ? `<div class="pick-list">${list.map((p) => `<label data-n="${esc(p.name.toLowerCase())}"><input type="checkbox" name="${name}" value="${esc(p.id)}" ${set.has(p.id) ? 'checked' : ''} data-change="pick-count"><span>${esc(p.name)}${isTrialist(p) ? ' <span class="muted small">trialist</span>' : ''}</span></label>`).join('')}
      ${[...set].filter((id) => !list.some((p) => p.id === id)).map((id) => `<label><input type="checkbox" name="${name}" value="${esc(id)}" checked><span>${esc(pname(id))}</span></label>`).join('')}</div>` : '<p class="muted small">No players yet. Add players first.</p>'}</div>`;
}
function viewCreportForm({ id, type, from }) {
  const r = id ? R.get(id) : null, base = !r && from ? R.get(from) : null;
  type = r?.type || type;
  ui.guests = type === 'match' ? (r?.guests || []).map(guestObj) : [];
  const tpl = templateFor(type), ans = new Map((r?.answers || base?.answers || []).map((a) => [a.id, a]));
  const qs = [...tpl.questions, ...(r?.answers || []).filter((a) => !tpl.questions.some((q) => q.id === a.id) && a.a !== '').map((a) => ({ id: a.id, label: a.q, kind: a.kind, hint: '' }))];
  const v = (k, d = '') => esc(r?.[k] ?? (base && k === 'team' ? base.team : undefined) ?? d);
  const teamField = `<label>Team / age group<input name="team" maxlength="60" list="cr-teams" value="${v('team')}"></label><datalist id="cr-teams">${teams().map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;
  let core = '';
  if (type === 'match') {
    core = `<div class="row2"><label>Date<input type="date" name="date" required value="${v('date', todayISO())}"></label>${teamField}</div>
      <div class="row2"><label>Opponent<input name="opponent" maxlength="80" required value="${v('opponent')}"></label>
        <label>Competition<select name="competition">${COMPETITIONS.map((c) => `<option ${r?.competition === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
      <div class="lbl">Venue</div><div class="seg three">${VENUES.map((x, i) => `<label><input type="radio" name="venue" value="${x}" ${(r?.venue || 'Home') === x ? 'checked' : ''}><span>${x}</span></label>`).join('')}</div>
      <div class="row2"><label>Our goals<input type="number" inputmode="numeric" min="0" max="99" name="goalsFor" value="${v('goalsFor')}"></label><label>Their goals<input type="number" inputmode="numeric" min="0" max="99" name="goalsAgainst" value="${v('goalsAgainst')}"></label></div>
      ${formationFields(r)}
      ${guestField()}
      ${playerPicker('bench', 'Substitutes on the bench', r?.bench || (r && !r.xi?.length ? r.lineup : []) || [], 'Tick the players on the bench.')}
      ${tallyField('goalsBy', 'Goal scorers', r?.goalsBy || [], true)}
      ${tallyField('assistsBy', 'Assists', r?.assistsBy || [], false)}
      ${r?.scorers && !r?.goalsBy?.length ? `<p class="muted small">Written before: scorers “${esc(r.scorers)}”${r.assists ? `, assists “${esc(r.assists)}”` : ''}. Add them above so they count in Goal involvements.</p>` : ''}
      <div class="row2"><label>Player of the match<select name="motm"><option value="">Not chosen</option>${squad().map((p) => `<option value="${esc(p.id)}" ${r?.motm === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label>Cards and injuries <span class="opt">(optional)</span><input name="cards" maxlength="400" value="${v('cards')}"></label></div>`;
  } else if (type === 'training') {
    core = `<div class="row2"><label>Date<input type="date" name="date" required value="${v('date', todayISO())}"></label>${teamField}</div>
      <div class="row2"><label>Session focus<select name="focus">${FOCUSES.map((c) => `<option ${r?.focus === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>Length (minutes)<input type="number" inputmode="numeric" min="0" max="600" name="minutes" value="${v('minutes', '90')}"></label></div>
      ${playerPicker('present', 'Who came', r?.present || [], 'Tick everyone who attended. Anyone not ticked shows as absent.')}`;
  } else if (type === 'programme') {
    core = programmeFields(r || base, !r && base);
  } else {
    const s = r?.summary || periodSummary(r?.date || addDays(todayISO(), -90), r?.dateTo || todayISO(), r?.team || '', Auth.user?.id);
    core = `<div class="lbl">Period</div><div class="seg three">${PERIODS.map((x) => `<label><input type="radio" name="periodType" value="${x}" ${(r?.periodType || 'Term') === x ? 'checked' : ''}><span>End of ${x.toLowerCase()}</span></label>`).join('')}</div>
      <div class="row2"><label>Name of the period<input name="periodLabel" maxlength="80" value="${v('periodLabel')}"></label>${teamField}</div>
      <div class="row2"><label>From<input type="date" name="date" required value="${v('date', addDays(todayISO(), -90))}" data-change="cr-sum"></label><label>To<input type="date" name="dateTo" required value="${v('dateTo', todayISO())}" data-change="cr-sum"></label></div>
      <div class="lbl">Results in this period <span class="opt">added up from the match and training reports sent in these dates${r?.team ? ' for this team' : ''}</span></div><div id="cr-sum">${summaryCards(s)}</div>`;
  }
  return `<button class="link back" data-act="cr-back">‹ ${r ? 'Back to the report' : 'Back to reports'}</button>
    <section class="panel"><h2 style="margin-bottom:.15rem">${esc(REPORT_TYPES[type])}</h2>
      ${r?.status === 'changes' && r.review ? `<div class="banner warn" style="margin:.5rem 0"><div><b>Sent back for changes</b> by ${esc(r.review.byName || 'the club director')}${r.review.comment ? `: “${esc(r.review.comment)}”` : ''}</div></div>` : ''}
      <form data-form="creport" data-id="${esc(r?.id || '')}" data-type="${esc(type)}" class="cr-form" novalidate>
        <input type="hidden" name="go" value="draft">
        ${core}
        <h3 class="cr-sec">${tpl.questions.length ? 'Questions' : ''}</h3>
        ${qs.map((q) => questionField(q, ans.get(q.id)?.a)).join('')}
        <div class="ts-save"><span class="muted small grow">${r?.status === 'submitted' || r?.status === 'reviewed' ? 'You are changing a report that was already sent.' : 'Save a draft to finish later, or send it now.'}</span>
          <button type="button" class="btn" data-act="cr-save" data-go="draft">Save draft</button>
          ${!r || ['draft', 'changes'].includes(r.status) ? '<button type="button" class="btn primary" data-act="cr-save" data-go="submit">Send report</button>' : '<button type="button" class="btn primary" data-act="cr-save" data-go="keep">Save changes</button>'}</div>
      </form></section>`;
}

/* ---------------- reading a report ---------------- */
function viewCreport(r) {
  const lead = isLead(), mine = isMine(r);
  const rows = [];
  if (r.type === 'match') {
    rows.push(['Date', fmtDate(r.date, true)], ['Team', r.team || '—'], ['Competition', [r.competition, r.venue].filter(Boolean).join(' · ') || '—']);
    if (r.formation) rows.push(['Format', `${r.format} · ${r.formation.replace('GK ', '')}${r.formation.startsWith('GK') ? '' : ' (no keeper)'}`]);
    if (r.xi?.some((s) => s.pid)) rows.push([`Starting team (${r.xi.filter((s) => s.pid).length})`, r.xi.filter((s) => s.pid).map((s) => `${pname(s.pid)} (${s.pos})`).join(', ')]);
    if (r.bench?.length) rows.push([`Bench (${r.bench.length})`, r.bench.map(pname).join(', ')]);
    if (r.guests?.length) rows.push([`Guest players (${r.guests.length})`, r.guests.join(', ')]);
    if (!r.xi?.some((s) => s.pid) && r.lineup.length) rows.push([`Players who played (${r.lineup.length})`, r.lineup.map(pname).join(', ')]);
    if (r.goalsBy?.length) rows.push(['Goal scorers', tallyText(r.goalsBy)]); else if (r.scorers) rows.push(['Goal scorers', r.scorers]);
    if (r.assistsBy?.length) rows.push(['Assists', tallyText(r.assistsBy)]); else if (r.assists) rows.push(['Assists', r.assists]);
    if (r.motm) rows.push(['Player of the match', pname(r.motm)]);
    if (r.cards) rows.push(['Cards and injuries', r.cards]);
  } else if (r.type === 'training') {
    const sq = squad().filter((p) => p.status === 'active');
    const absent = sq.filter((p) => !r.present.includes(p.id));
    rows.push(['Date', fmtDate(r.date, true)], ['Team', r.team || '—'], ['Focus', r.focus || '—'], ['Length', r.minutes ? r.minutes + ' minutes' : '—']);
    rows.push([`Came (${r.present.length})`, r.present.map(pname).join(', ') || '—']);
    if (r.present.length && absent.length) rows.push([`Did not come (${absent.length})`, absent.map((p) => p.name).join(', ')]);
  } else if (r.type === 'programme') {
    rows.push(['Week', `${fmtDate(r.date, true)}${r.dateTo ? ' – ' + fmtDate(r.dateTo, true) : ''}`], ['Team', r.team || '—'], ['Session', r.time || '—'], ['Training theme', r.theme || '—']);
  } else {
    rows.push(['Period', `${r.periodLabel || 'End of ' + (r.periodType || 'period').toLowerCase()}`], ['Dates', `${fmtDate(r.date, true)} – ${r.dateTo ? fmtDate(r.dateTo, true) : 'now'}`], ['Team', r.team || '—']);
  }
  const head = r.type === 'match' && hasScore(r) ? `<div class="score-line"><span>${esc(r.team || 'Sumagna')}</span><b>${r.goalsFor} – ${r.goalsAgainst}</b><span>${esc(r.opponent)}</span><span class="res res-${resultOf(r)}">${{ W: 'Won', D: 'Drew', L: 'Lost' }[resultOf(r)]}</span></div>` : '';
  const answers = r.answers.filter((a) => a.a !== '' && a.a != null);
  return `<button class="link back" data-act="cr-close">‹ Back to reports</button>
    <section class="panel"><div class="panel-h"><div><div class="muted small">${esc(REPORT_TYPES[r.type])}</div><h2 style="margin:.1rem 0">${esc(crTitle(r))}</h2></div>${statusPill(r)}</div>
      <p class="muted small">${r.authorName ? 'By ' + esc(r.authorName) : ''}${r.submittedAt ? ` · sent ${fmtDate(r.submittedAt.slice(0, 10), true)}` : ''}</p>
      ${head}
      <dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${r.type === 'period' && r.summary ? summaryCards(r.summary) : ''}
      ${r.type === 'period' && r.top?.length ? `<h3 class="cr-sec">Goal involvements</h3>${topList(r.top)}` : ''}
      ${r.type === 'match' && r.formation && r.xi?.some((s) => s.pid) ? `<div class="pitch-read">${pitchHTML(r.formation, r.xi, false)}</div>` : ''}
      ${r.type === 'programme' ? programmeRead(r) : ''}
      ${r.type === 'programme' && r.sessions.length ? `<div class="table-wrap"><table class="ses-table"><thead><tr><th>Day / week</th><th>Focus</th><th class="r">Min</th><th>What</th></tr></thead><tbody>${r.sessions.map((x) => `<tr><td class="nowrap">${esc(x.day)}</td><td>${esc(x.focus)}</td><td class="r">${x.minutes === '' ? '' : x.minutes}</td><td class="pre">${esc(x.plan)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="actions no-print">${canEditCr(r) ? `<button class="btn" data-act="cr-edit" data-id="${esc(r.id)}">${icon('edit')} ${r.status === 'draft' ? 'Continue writing' : 'Edit'}</button>` : ''}
        ${mine && ['draft', 'changes'].includes(r.status) ? `<button class="btn primary" data-act="cr-send" data-id="${esc(r.id)}">Send report</button>` : ''}
        <button class="btn" data-act="cr-pdf" data-id="${esc(r.id)}">${icon('download')} Export PDF</button><button class="btn wa" data-act="cr-share" data-id="${esc(r.id)}">${icon('whatsapp')} Share</button>
        <span class="grow"></span>${(lead || (mine && ['draft', 'changes'].includes(r.status))) ? `<button class="btn danger" data-act="cr-delete" data-id="${esc(r.id)}">Delete</button>` : ''}</div></section>
    ${answers.length ? `<section class="panel">${answers.map((a) => `<div class="cr-a"><h4>${esc(a.q)}</h4>${a.kind === 'rating' ? `<div>${scoreDots(+a.a)} <b>${a.a}/5</b></div>` : `<p>${esc(a.a)}</p>`}</div>`).join('')}</section>` : '<section class="panel"><p class="muted">No answers written yet.</p></section>'}
    ${r.review ? `<section class="panel review-box ${r.review.status}"><h3>${r.review.status === 'changes' ? 'Sent back for changes' : 'Read'}</h3><p class="muted small">${esc(r.review.byName || '')}${r.review.at ? ' · ' + fmtDate(r.review.at.slice(0, 10), true) : ''}</p>${r.review.comment ? `<p>${esc(r.review.comment)}</p>` : ''}</section>` : ''}
    ${lead && r.status !== 'draft' ? `<section class="panel no-print"><h3>${r.status === 'submitted' ? 'Your response' : 'Change your response'}</h3>
      <form data-form="cr-review" data-id="${esc(r.id)}"><input type="hidden" name="decision" value="reviewed">
        <label>Comment for ${esc(r.authorName || 'the coach')} <span class="opt">(optional)</span><textarea name="comment" rows="2" maxlength="2000">${esc(r.review?.comment || '')}</textarea></label>
        <div class="actions"><button type="button" class="btn" data-act="cr-decide" data-v="changes">Send back for changes</button><button type="button" class="btn primary" data-act="cr-decide" data-v="reviewed">${icon('check')} Mark as read</button></div></form></section>` : ''}`;
}

/* ---------------- template editor (admin and club director) ---------------- */
function viewTemplateEditor(type) {
  const tpl = templateFor(type), qs = ui.cr.tplDraft || (ui.cr.tplDraft = tpl.questions.map((q) => ({ ...q })));
  return `<button class="link back" data-act="tpl-close">‹ Back to reports</button>
    <section class="panel"><h2>Report templates</h2>
      <p class="muted small">Choose the questions coaches answer in each report. The basic details (date, team, score, players, attendance, dates of the period) are always included. Changes apply to new reports; reports already written keep their questions.</p>
      <div class="subtabs">${Object.entries(REPORT_TYPES).map(([k, l]) => `<button class="${k === type ? 'on' : ''}" data-act="tpl-open" data-t="${k}">${esc(l.replace(' / season / year', ''))}</button>`).join('')}</div>
      <form data-form="tpl-save" data-t="${esc(type)}">
        <ol class="tpl-list">${qs.map((q, i) => `<li><div class="tpl-q">
          <label class="grow">Question<input name="label-${i}" maxlength="200" value="${esc(q.label)}" required></label>
          <label>Answer<select name="kind-${i}">${[['long', 'Long answer'], ['short', 'Short answer'], ['rating', 'Score 1–5']].map(([k, l]) => `<option value="${k}" ${q.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <label>Help text <span class="opt">(optional)</span><input name="hint-${i}" maxlength="300" value="${esc(q.hint || '')}"></label>
          <input type="hidden" name="id-${i}" value="${esc(q.id)}">
          <div class="actions"><button type="button" class="btn small" data-act="tpl-move" data-i="${i}" data-n="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button type="button" class="btn small" data-act="tpl-move" data-i="${i}" data-n="1" ${i === qs.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><span class="grow"></span><button type="button" class="btn small danger" data-act="tpl-del" data-i="${i}">Remove</button></div></li>`).join('')}</ol>
        <div class="actions"><button type="button" class="btn" data-act="tpl-add">+ Add question</button><span class="grow"></span><button type="button" class="btn" data-act="tpl-reset">Use the standard questions</button><button class="btn primary">Save template</button></div>
      </form>${R.get('tpl-' + type)?.editedBy ? `<p class="muted small">Last changed by ${esc(R.get('tpl-' + type).editedBy)} · ${fmtDate(String(R.get('tpl-' + type).editedAt).slice(0, 10), true)}</p>` : ''}</section>`;
}
// keep what was typed in the template editor before redrawing it
function tplReadForm() {
  const f = document.querySelector('form[data-form="tpl-save"]'); if (!f) return;
  const fd = new FormData(f);
  ui.cr.tplDraft = ui.cr.tplDraft.map((q, i) => ({ id: fd.get('id-' + i) || q.id, label: fd.get('label-' + i) ?? q.label, kind: fd.get('kind-' + i) || q.kind, hint: fd.get('hint-' + i) ?? q.hint }));
}

/* ---------------- PDF ---------------- */
function buildCreportPdf(doc, r) {
  const k = pdfKit(doc);
  k.header(REPORT_TYPES[r.type], crTitle(r));
  k.para(`${r.authorName ? 'By ' + r.authorName + '  ·  ' : ''}${(CR_STATUS[r.status] || CR_STATUS.draft)[0]}${r.submittedAt ? '  ·  sent ' + fmtDate(r.submittedAt.slice(0, 10), true) : ''}`, 9.5, k.MUTED);
  const rows = [];
  if (r.type === 'match') {
    if (hasScore(r)) k.cards([['Result', `${r.goalsFor} - ${r.goalsAgainst}`, { W: 'Won', D: 'Drew', L: 'Lost' }[resultOf(r)]], ['Opponent', r.opponent || '-', r.competition], ['Venue', r.venue || '-', fmtDate(r.date, true)]]);
    rows.push(['Date', fmtDate(r.date, true)], ['Team', r.team || '-']);
    if (r.formation) rows.push(['Format', `${r.format} - ${r.formation.replace('GK ', '')}${r.formation.startsWith('GK') ? '' : ' (no keeper)'}`]);
    if (r.xi?.some((s) => s.pid)) rows.push([`Starting team (${r.xi.filter((s) => s.pid).length})`, r.xi.filter((s) => s.pid).map((s) => `${pname(s.pid)} (${s.pos})`).join(', ')]);
    if (r.bench?.length) rows.push([`Bench (${r.bench.length})`, r.bench.map(pname).join(', ')]);
    if (r.guests?.length) rows.push([`Guest players (${r.guests.length})`, r.guests.join(', ')]);
    if (!r.xi?.some((s) => s.pid) && r.lineup.length) rows.push([`Players who played (${r.lineup.length})`, r.lineup.map(pname).join(', ')]);
    if (r.goalsBy?.length) rows.push(['Goal scorers', tallyText(r.goalsBy)]); else if (r.scorers) rows.push(['Goal scorers', r.scorers]);
    if (r.assistsBy?.length) rows.push(['Assists', tallyText(r.assistsBy)]); else if (r.assists) rows.push(['Assists', r.assists]);
    if (r.motm) rows.push(['Player of the match', pname(r.motm)]);
    if (r.cards) rows.push(['Cards and injuries', r.cards]);
  } else if (r.type === 'programme') {
    rows.push(['Week', `${fmtDate(r.date, true)}${r.dateTo ? ' - ' + fmtDate(r.dateTo, true) : ''}`], ['Team', r.team || '-'], ['Session', r.time || '-'], ['Training theme', r.theme || '-']);
  } else if (r.type === 'training') {
    rows.push(['Date', fmtDate(r.date, true)], ['Team', r.team || '-'], ['Focus', r.focus || '-'], ['Length', r.minutes ? r.minutes + ' minutes' : '-'], [`Came (${r.present.length})`, r.present.map(pname).join(', ') || '-']);
  } else {
    rows.push(['Period', r.periodLabel || r.periodType || '-'], ['Dates', `${fmtDate(r.date, true)} - ${r.dateTo ? fmtDate(r.dateTo, true) : 'now'}`], ['Team', r.team || '-']);
  }
  k.heading('Details');
  for (const [a, b] of rows) {
    const lines = k.wrap(b, k.CW - 50, 9.5);
    k.room(lines.length * 4.5 + 2);
    k.T(a, k.M, k.y, { size: 9, color: k.MUTED, bold: true });
    lines.forEach((ln, i) => k.T(ln, k.M + 50, k.y + i * 4.5, { size: 9.5 }));
    k.y += lines.length * 4.5 + 2;
  }
  if (r.type === 'match' && r.formation && r.xi?.some((s) => s.pid)) {
    // the pitch, drawn with the starting team
    k.heading('Starting team');
    const pw = 92, ph = 120; k.room(ph + 6);
    const px = k.M + (k.CW - pw) / 2, py = k.y;
    doc.setFillColor(46, 140, 80); doc.roundedRect(px, py, pw, ph, 2, 2, 'F');
    doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.4);
    doc.rect(px + 3, py + 3, pw - 6, ph - 6); doc.line(px + 3, py + ph / 2, px + pw - 3, py + ph / 2); doc.circle(px + pw / 2, py + ph / 2, 10);
    doc.rect(px + pw / 2 - 20, py + 3, 40, 16); doc.rect(px + pw / 2 - 20, py + ph - 19, 40, 16);
    formationSlots(r.formation).forEach((sl, i) => {
      const pid = r.xi[i]?.pid, cx = px + (sl.x / 100) * pw, cy = py + (sl.y / 100) * ph;
      doc.setFillColor(...(pid ? [255, 255, 255] : [120, 180, 140])); doc.circle(cx, cy, 4.2, 'F');
      k.T(sl.pos, cx, cy + 1, { size: 6, bold: true, color: k.BLUE, align: 'center' });
      if (pid) { const nm = k.fit(firstName(pid), 26, 7.5); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); const w = doc.getTextWidth(nm) + 3; doc.setFillColor(16, 30, 60); doc.roundedRect(cx - w / 2, cy + 5, w, 4.4, 1, 1, 'F'); k.T(nm, cx, cy + 8.2, { size: 7.5, bold: true, color: [255, 255, 255], align: 'center' }); }
    });
    k.y += ph + 6;
    if (r.bench?.length) k.para(`Bench: ${r.bench.map(pname).join(', ')}`, 9.5);
  }
  if (r.type === 'programme') programmePdf(doc, k, r);
  if (r.type === 'programme' && r.sessions.length) {
    k.heading(`Sessions (${r.sessions.length})`);
    r.sessions.forEach((x, i) => {
      k.room(14);
      if (i % 2 === 0) { doc.setFillColor(246, 247, 251); }
      k.T(`${x.day || 'Session ' + (i + 1)}`, k.M, k.y, { bold: true, size: 10 });
      k.T([x.focus, x.minutes !== '' ? x.minutes + ' min' : ''].filter(Boolean).join('  ·  '), k.M + k.CW, k.y, { size: 9, color: k.MUTED, align: 'right' });
      k.y += 5;
      if (x.plan) k.para(x.plan, 9.5); else k.y += 1;
      doc.setDrawColor(...k.LINE); doc.setLineWidth(0.2); doc.line(k.M, k.y - 2, k.M + k.CW, k.y - 2); k.y += 2.5;
    });
  }
  if (r.type === 'period' && r.top?.length) {
    k.heading('Goal involvements');
    k.table([['#', 10], ['Player', 92], ['G+A', 27, 'r'], ['Goals', 27, 'r'], ['Assists', 26, 'r']], r.top.map((x, i) => [String(i + 1), pname(x.pid), { t: String(x.g + x.a), bold: true }, String(x.g), String(x.a)]));
  }
  if (r.type === 'period' && r.summary) {
    const s = r.summary; k.y += 2;
    k.cards([['Matches', String(s.played), s.played ? `${s.won} won, ${s.drawn} drawn, ${s.lost} lost` : ''], ['Goals', s.played ? `${s.gf} - ${s.ga}` : '-', 'scored - conceded'], ['Training sessions', String(s.sessions), s.avgPresent ? `about ${s.avgPresent} players each` : '']]);
  }
  const answers = r.answers.filter((a) => a.a !== '' && a.a != null);
  if (answers.length) {
    k.heading('Report');
    for (const a of answers) { k.room(12); k.T(a.q, k.M, k.y, { bold: true, size: 10.5 }); k.y += 5; k.para(a.kind === 'rating' ? `${a.a} out of 5` : a.a, 10); k.y += 1.5; }
  }
  if (r.review) {
    k.heading(r.review.status === 'changes' ? 'Sent back for changes' : 'Read by the club');
    k.para(`${r.review.byName || ''}${r.review.at ? ', ' + fmtDate(r.review.at.slice(0, 10), true) : ''}`, 9, k.MUTED);
    if (r.review.comment) k.para(r.review.comment, 10);
  }
  k.footer(`${club().name} · ${REPORT_TYPES[r.type]} · ${fmtDate(r.date, true)}`);
}

/* ---------------- actions ---------------- */
function crCollect(f) {
  const fd = new FormData(f), type = f.dataset.type, tpl = templateFor(type);
  const old = f.dataset.id ? R.get(f.dataset.id) : null;
  const extra = (old?.answers || []).filter((a) => !tpl.questions.some((q) => q.id === a.id));
  const answers = [...tpl.questions, ...extra.map((a) => ({ id: a.id, label: a.q, kind: a.kind }))].map((q) => ({ id: q.id, q: q.label, kind: q.kind, a: (fd.get('a-' + q.id) || '').toString().trim() }));
  const g = (k) => (fd.get(k) ?? '').toString().trim();
  const d = { type, date: g('date'), team: g('team'), answers };
  if (type === 'match') Object.assign(d, { opponent: g('opponent'), competition: g('competition'), venue: g('venue'), goalsFor: g('goalsFor') === '' ? '' : +g('goalsFor'), goalsAgainst: g('goalsAgainst') === '' ? '' : +g('goalsAgainst'), scorers: old?.scorers || '', assists: old?.assists || '', goalsBy: readTally(f, 'goalsBy'), assistsBy: readTally(f, 'assistsBy'), motm: g('motm'), cards: g('cards') });
  if (type === 'training') Object.assign(d, { focus: g('focus'), minutes: g('minutes') === '' ? '' : +g('minutes'), present: fd.getAll('present') });
  if (type === 'period') Object.assign(d, { periodType: g('periodType'), periodLabel: g('periodLabel'), dateTo: g('dateTo') });
  if (type === 'programme') Object.assign(d, readProgramme(f, g), { dateTo: g('dateTo'), sessions: old?.sessions || [] });
  if (type === 'match') {
    const xi = currentXi(f), bench = fd.getAll('bench').filter((id) => !xi.some((s) => s.pid === id));
    Object.assign(d, { guests: (ui.guests || []).map((x) => x.id.slice(6)), format: g('format'), formation: g('formation'), xi, bench, lineup: [...new Set([...xi.map((s) => s.pid).filter(Boolean), ...bench])] });
  }
  return { d, old };
}
async function crSave(f, go) {
  if (!canPeopleEdit()) return;
  const { d, old } = crCollect(f);
  if (old && !canEditCr(old)) return toast('This report has already been sent.');
  if (!isDate(d.date)) return toast('Choose the date');
  if (go === 'submit') {
    if (d.type === 'match' && !d.opponent) return toast('Write who you played against');
    if (d.type === 'period' && !isDate(d.dateTo)) return toast('Choose the end date of the period');
    if (d.type === 'period' && d.dateTo < d.date) return toast('The period ends before it starts');
    if (d.type === 'programme' && !d.theme) return toast('Write the training theme for the week');
    if (d.type === 'programme' && isDate(d.dateTo) && d.dateTo < d.date) return toast('The programme ends before it starts');
  }
  if (d.type === 'period') { d.summary = periodSummary(d.date, d.dateTo, d.team, old?.authorId || Auth.user?.id); d.top = d.summary.top; }
  const rec = old ? Object.assign(old, d) : Object.assign(d, { id: 'cr-' + uid(), status: 'draft', createdAt: nowISO(), authorId: Auth.user?.id || '', authorName: me().name || '', authorRole: role() });
  if (go === 'submit') { rec.status = 'submitted'; rec.submittedAt = nowISO(); }
  await R.save('creport', rec);
  ui.cr.edit = null; ui.guests = []; ui.cr.open = rec.id; render(); toTop();
  toast(go === 'submit' ? 'Report sent to the admin and club director' : go === 'keep' ? 'Changes saved' : 'Draft saved');
}
Object.assign(ACTIONS, {
  'cr-new': () => newReportModal(),
  'cr-start': (el) => {
    closeModal();
    const t = el.dataset.t, last = t === 'programme' && !el.dataset.blank ? creports().filter((r) => r.type === 'programme' && isMine(r))[0] : null;
    ui.cr.edit = { id: null, type: t, from: last?.id || null }; ui.cr.open = null; render(); toTop();
  },
  'cr-open': (el) => { ui.cr.open = el.dataset.id; render(); toTop(); },
  'cr-close': () => { ui.cr.open = null; render(); toTop(); },
  'cr-back': () => { ui.cr.edit = null; ui.guests = []; render(); toTop(); },
  'cr-edit': (el) => { ui.cr.edit = { id: el.dataset.id }; render(); toTop(); },
  'cr-more': () => { ui.cr.more = true; render(); },
  'cr-filter': (el) => { ui.cr[el.dataset.k] = el.dataset.v; ui.cr.more = false; render(); },
  'cr-save': (el) => { const f = el.closest('form'); crSave(f, el.dataset.go).catch((e) => { console.error(e); toast('Could not save: ' + e.message); }); },
  'cr-send': async (el) => {
    const r = R.get(el.dataset.id); if (!r || !isMine(r)) return;
    if (r.type === 'match' && !r.opponent) { ui.cr.edit = { id: r.id }; render(); return toast('Write who you played against first'); }
    if (r.type === 'period') { r.summary = periodSummary(r.date, r.dateTo, r.team, r.authorId); r.top = r.summary.top; }
    await R.save('creport', Object.assign(r, { status: 'submitted', submittedAt: nowISO() })); render(); toast('Report sent to the admin and club director');
  },
  'cr-delete': async (el) => {
    const r = R.get(el.dataset.id); if (!r) return;
    if (!confirm('Delete this report? This cannot be undone.')) return;
    await R.remove(r.id); ui.cr.open = null; render(); toTop(); toast('Report deleted');
  },
  'cr-decide': (el) => { const f = el.closest('form'); f.decision.value = el.dataset.v; f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); },
  'cr-pdf': async (el) => {
    const r = R.get(el.dataset.id); if (!r) return;
    let blob;
    try { await loadPdfLib(); await pdfLogo(); const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }); buildCreportPdf(doc, r); blob = doc.output('blob'); }
    catch (e) { console.error(e); return toast('Could not make the PDF. ' + (navigator.onLine ? '' : 'Open the app once with internet, then try again.')); }
    const name = `${club().name} - ${REPORT_TYPES[r.type].split(' / ')[0]} - ${crTitle(r)} - ${r.date}.pdf`.replace(/[\\/:*?"<>|]/g, '').replace(/–/g, '-');
    if (await shareOrSave(blob, name)) return;
    ui.pdf = { blob, name };
    openModal(`<h2>PDF ready</h2><p class="muted small">${esc(name)}</p><div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button><button class="btn primary" data-act="pdf-share">${icon('download')} Share or save</button></div>`);
  },
  'pick-all': (el) => { const box = el.closest('.pick'); box.querySelectorAll('.pick-list label:not([hidden]) input').forEach((i) => { i.checked = el.dataset.v === '1'; }); pickCount(box); },
  'tpl-open': (el) => { if (!isLead()) return; if (ui.cr.tpl && ui.cr.tpl !== el.dataset.t && ui.cr.tplDirty && !confirm('Leave without saving the changes to this template?')) return; ui.cr.tpl = el.dataset.t; ui.cr.tplDraft = null; ui.cr.tplDirty = false; render(); toTop(); },
  'tpl-close': () => { if (ui.cr.tplDirty && !confirm('Leave without saving the changes to this template?')) return; ui.cr.tpl = null; ui.cr.tplDraft = null; render(); toTop(); },
  'tpl-add': () => { tplReadForm(); ui.cr.tplDraft.push({ id: 'q' + uid().slice(0, 8), label: '', hint: '', kind: 'long' }); ui.cr.tplDirty = true; render(); setTimeout(() => { const ins = document.querySelectorAll('.tpl-list input[name^="label-"]'); ins[ins.length - 1]?.focus(); }, 50); },
  'tpl-del': (el) => { tplReadForm(); ui.cr.tplDraft.splice(+el.dataset.i, 1); ui.cr.tplDirty = true; render(); },
  'tpl-move': (el) => { tplReadForm(); const i = +el.dataset.i, j = i + +el.dataset.n, a = ui.cr.tplDraft; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; ui.cr.tplDirty = true; render(); },
  'tpl-reset': () => { if (!confirm('Replace these questions with the standard ones?')) return; ui.cr.tplDraft = DEFAULT_TEMPLATES[ui.cr.tpl].map((q) => ({ ...q })); ui.cr.tplDirty = true; render(); },
  'go-creport': (el) => { ui.view = 'creports'; ui.cr = { type: 'all', status: 'all', q: '', open: el.dataset.id }; ui.personId = null; render(); toTop(); },
});
function pickCount(box) { const n = box.querySelectorAll('.pick-list input:checked').length; const c = box.querySelector('[data-count]'); if (c) c.textContent = n ? n + ' chosen' : ''; }
Object.assign(CHANGES, {
  'cr-status': (el) => { ui.cr.status = el.value; ui.cr.more = false; render(); },
  'pick-count': (el) => pickCount(el.closest('.pick')),
  'cr-sum': (el) => {
    const f = el.closest('form'), from = f.date.value, to = f.dateTo.value, box = document.getElementById('cr-sum');
    if (box && isDate(from)) box.innerHTML = summaryCards(periodSummary(from, isDate(to) ? to : '', f.team.value.trim(), Auth.user?.id));
  },
});
Object.assign(INPUTS, {
  'cr-q': (el) => { ui.cr.q = el.value; ui.cr.more = false; },
  'pick-q': (el) => { const q = el.value.trim().toLowerCase(); el.closest('.pick').querySelectorAll('.pick-list label').forEach((l) => { l.hidden = !!q && !(l.dataset.n || '').includes(q); }); return false; },
});
document.addEventListener('input', (e) => { if (e.target.closest('form[data-form="tpl-save"]')) ui.cr.tplDirty = true; });
Object.assign(FORMS, {
  async creport(f) { return crSave(f, 'draft'); },
  async 'cr-review'(f, fd) {
    if (!isLead()) return;
    const r = R.get(f.dataset.id); if (!r) return;
    const decision = fd.get('decision') === 'changes' ? 'changes' : 'reviewed', comment = (fd.get('comment') || '').trim();
    if (decision === 'changes' && !comment) return toast('Write what needs changing, so the coach knows');
    r.status = decision; r.review = { status: decision, comment, at: nowISO(), byName: me().name || '', byRole: role() };
    await R.save('creport', r); render(); toTop();
    toast(decision === 'changes' ? `Sent back to ${r.authorName || 'the coach'}` : 'Marked as read');
  },
  async 'tpl-save'(f) {
    if (!isLead()) return;
    tplReadForm();
    const questions = ui.cr.tplDraft.map((q) => ({ ...q, label: (q.label || '').trim(), hint: (q.hint || '').trim() })).filter((q) => q.label);
    if (!questions.length) return toast('Keep at least one question');
    await R.save('rtemplate', { id: 'tpl-' + ui.cr.tpl, type: ui.cr.tpl, questions, editedBy: me().name || '', editedAt: nowISO() });
    ui.cr.tplDraft = null; ui.cr.tplDirty = false; render(); toast(`${REPORT_TYPES[ui.cr.tpl]} template saved`);
  },
});

/* ---------------- match pitch: formation, starting players and bench ---------------- */
const POS_NAMES = {
  DEF: { 1: ['CB'], 2: ['LCB', 'RCB'], 3: ['LCB', 'CB', 'RCB'], 4: ['LB', 'LCB', 'RCB', 'RB'], 5: ['LWB', 'LCB', 'CB', 'RCB', 'RWB'] },
  MID: { 1: ['CM'], 2: ['LCM', 'RCM'], 3: ['LCM', 'CM', 'RCM'], 4: ['LM', 'LCM', 'RCM', 'RM'], 5: ['LM', 'LCM', 'CM', 'RCM', 'RM'] },
  DM: { 1: ['DM'], 2: ['LDM', 'RDM'], 3: ['LDM', 'DM', 'RDM'] },
  AM: { 1: ['AM'], 2: ['LAM', 'RAM'], 3: ['LW', 'AM', 'RW'] },
  FWD: { 1: ['ST'], 2: ['LS', 'RS'], 3: ['LW', 'ST', 'RW'], 4: ['LW', 'LS', 'RS', 'RW'] },
};
// positions for a formation, each with a label and a place on the pitch (x, y in %; our goal at the bottom)
function formationSlots(formation) {
  const gk = formation.startsWith('GK');
  const lines = formation.replace('GK', '').trim().split('-').map(Number);
  const roles = lines.length === 1 ? ['FWD'] : lines.length === 2 ? ['DEF', 'FWD'] : lines.length === 3 ? ['DEF', 'MID', 'FWD'] : ['DEF', 'DM', 'AM', 'FWD'];
  const slots = gk ? [{ pos: 'GK', x: 50, y: 90 }] : [];
  lines.forEach((n, i) => {
    const role = roles[i], names = POS_NAMES[role][n] || POS_NAMES.MID[n] || Array(n).fill(role[0]);
    const y = lines.length === 1 ? 45 : (gk ? 72 : 78) - i * ((gk ? 72 : 78) - 16) / (lines.length - 1);
    for (let j = 0; j < n; j++) slots.push({ pos: names[j], x: n === 1 ? 50 : 14 + (72 * j) / (n - 1), y });
  });
  return slots;
}
const firstName = (id) => { if (isGuest(id)) return id.slice(6).split(' ')[0]; const p = person(id); return p ? (p.firstName || p.name.split(' ')[0]) : 'Removed'; };
function pitchHTML(formation, xi, edit) {
  const slots = formationSlots(formation);
  return `<div class="pitch" role="group" aria-label="Formation ${esc(formation.replace('GK ', ''))}"><div class="pitch-lines" aria-hidden="true"><i class="half"></i><i class="circle"></i><i class="pl-box top"></i><i class="pl-box bottom"></i></div>
    ${slots.map((s, i) => { const pid = xi[i]?.pid || ''; const inner = `<span class="slot-dot">${esc(s.pos)}</span><span class="slot-name">${pid ? esc(firstName(pid)) : edit ? 'Tap to add' : '—'}</span>`;
      return edit ? `<button type="button" class="slot ${pid ? 'set' : ''}" style="left:${s.x}%;top:${s.y}%" data-act="slot-pick" data-i="${i}" aria-label="${esc(s.pos)}: ${pid ? esc(pname(pid)) : 'empty'}">${inner}<input type="hidden" name="xi-pos-${i}" value="${esc(s.pos)}"><input type="hidden" name="xi-pid-${i}" value="${esc(pid)}"></button>`
        : `<div class="slot ${pid ? 'set' : ''}" style="left:${s.x}%;top:${s.y}%" title="${esc(s.pos)}${pid ? ': ' + esc(pname(pid)) : ''}">${inner}</div>`; }).join('')}</div>`;
}
function formationFields(r) {
  const fmt = r?.format || '11v11', fm = r?.formation || FORMATS[fmt].list[0];
  return `<div class="fm" id="fm">
    <div class="row2"><label>Format<select name="format" data-change="fm-format">${Object.entries(FORMATS).map(([k, f]) => `<option value="${k}" ${k === fmt ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
      <label>Formation<select name="formation" data-change="fm-formation">${FORMATS[fmt].list.map((f) => `<option value="${f}" ${f === fm ? 'selected' : ''}>${f.startsWith('GK') ? f.replace('GK ', '') : f + ' (no keeper)'}</option>`).join('')}</select></label></div>
    <div class="lbl">Starting team <span class="opt">tap a position to choose the player</span></div>
    <div id="pitch-box">${pitchHTML(fm, r?.xi || [], true)}</div></div>`;
}
// read the players already placed, so changing the formation keeps them in order
function currentXi(f) { const out = []; f.querySelectorAll('.pitch .slot').forEach((b, i) => { out.push({ pos: f.querySelector(`[name="xi-pos-${i}"]`)?.value || '', pid: f.querySelector(`[name="xi-pid-${i}"]`)?.value || '' }); }); return out; }
function redrawPitch(f) {
  const xi = currentXi(f).filter((s) => s.pid), fm = f.formation.value;
  const slots = formationSlots(fm), keep = slots.map((s, i) => ({ pos: s.pos, pid: '' }));
  // same position name first, then fill the remaining places in order
  const left = [...xi];
  keep.forEach((s) => { const k = left.findIndex((x) => x.pos === s.pos); if (k >= 0) { s.pid = left[k].pid; left.splice(k, 1); } });
  keep.forEach((s) => { if (!s.pid && left.length) s.pid = left.shift().pid; });
  document.getElementById('pitch-box').innerHTML = pitchHTML(fm, keep, true);
  if (left.length) toast(`${left.length} player${left.length === 1 ? '' : 's'} moved off the pitch (fewer places in this formation)`);
}
Object.assign(CHANGES, {
  'fm-format': (el) => {
    const f = el.closest('form'), list = FORMATS[el.value].list;
    f.formation.innerHTML = list.map((x) => `<option value="${x}">${x.startsWith('GK') ? x.replace('GK ', '') : x + ' (no keeper)'}</option>`).join('');
    redrawPitch(f);
  },
  'fm-formation': (el) => redrawPitch(el.closest('form')),
});
Object.assign(ACTIONS, {
  'slot-pick': async (el) => {
    const f = el.closest('form'), i = +el.dataset.i, xi = currentXi(f), cur = xi[i]?.pid || '';
    const bench = new Set([...f.querySelectorAll('input[name="bench"]:checked')].map((x) => x.value));
    const v = await pickFrom({ title: `Who plays ${xi[i]?.pos || 'here'}?`, value: cur, search: true,
      options: [{ value: '', label: 'Nobody (empty)' }, ...squad().map((p) => { const at = xi.findIndex((s) => s.pid === p.id); return { value: p.id, label: p.name, note: at >= 0 && at !== i ? `on the pitch: ${xi[at].pos}` : bench.has(p.id) ? 'on the bench' : isTrialist(p) ? 'trialist' : '' }; })] });
    if (v === undefined) return;
    const prev = xi.findIndex((s) => s.pid === v && v);
    if (prev >= 0 && prev !== i) { f.querySelector(`[name="xi-pid-${prev}"]`).value = cur; } // swap places
    f.querySelector(`[name="xi-pid-${i}"]`).value = v;
    if (v) { const b = f.querySelector(`input[name="bench"][value="${CSS.escape(v)}"]`); if (b) { b.checked = false; pickCount(b.closest('.pick')); } }
    const keep = currentXi(f);
    document.getElementById('pitch-box').innerHTML = pitchHTML(f.formation.value, keep, true);
    document.querySelector(`.slot[data-i="${i}"]`)?.focus();
  },
});

/* ---------------- training programme: planned sessions ---------------- */
function sessionRow(s, i) {
  return `<div class="ses-row" data-i="${i}">
    <div class="ses-top"><label class="grow">Day / week<input class="s-day" maxlength="80" value="${esc(s.day || '')}"></label>
      <label>Focus<select class="s-focus">${FOCUSES.map((x) => `<option ${s.focus === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="ses-min">Minutes<input class="s-min" type="number" inputmode="numeric" min="0" max="600" value="${esc(s.minutes ?? '')}"></label></div>
    <label>What you will do<textarea class="s-plan" rows="2" maxlength="2000">${esc(s.plan || '')}</textarea></label>
    <div class="actions"><span class="grow"></span><button type="button" class="btn small" data-act="ses-copy">Copy</button><button type="button" class="btn small danger" data-act="ses-del">Remove</button></div></div>`;
}
const readSessions = (f) => [...f.querySelectorAll('.ses-row')].map((row) => ({ day: row.querySelector('.s-day').value.trim(), focus: row.querySelector('.s-focus').value, minutes: row.querySelector('.s-min').value === '' ? '' : +row.querySelector('.s-min').value, plan: row.querySelector('.s-plan').value.trim() })).filter((s) => s.day || s.plan);
Object.assign(ACTIONS, {
  'ses-add': (el) => { const box = el.closest('form').querySelector('.ses-list'); box.insertAdjacentHTML('beforeend', sessionRow({ focus: 'Technical', minutes: 90 }, box.children.length)); box.lastElementChild.querySelector('.s-day').focus(); },
  'ses-copy': (el) => { const row = el.closest('.ses-row'); const s = { day: '', focus: row.querySelector('.s-focus').value, minutes: row.querySelector('.s-min').value, plan: row.querySelector('.s-plan').value }; row.insertAdjacentHTML('afterend', sessionRow(s, 0)); row.nextElementSibling.querySelector('.s-day').focus(); },
  'ses-del': (el) => { const row = el.closest('.ses-row'); if ((row.querySelector('.s-plan').value || row.querySelector('.s-day').value) && !confirm('Remove this session?')) return; row.remove(); },
});

/* ---------------- weekly training programme ---------------- */
const PROG_ROUTINE = [
  { label: 'Ball mastery', minutes: 5, note: '' },
  { label: 'Juggling', minutes: 24, note: '3 minutes each: right, left, both feet, head, shoulders, thighs, instep and outstep' },
  { label: 'Skills work', minutes: 5, note: '' },
  { label: '1v1 drill', minutes: 5, note: '' },
  { label: '2v2 drill', minutes: 5, note: '' },
  { label: '3v3 drill', minutes: 5, note: '' },
];
const PROG_PARTS = [
  { label: 'Warm-up game', minutes: 10 }, { label: 'Introduction', minutes: 5 }, { label: 'Main practice', minutes: 15 }, { label: 'Final game', minutes: 25 },
];
const FOCUS_WEEK = [['early', 'Early sessions', 'e.g. Can I create space?'], ['middle', 'Middle of the week', 'e.g. Can I create an advantage?'], ['later', 'Later sessions', 'e.g. Can I turn the advantage into a goalscoring opportunity?'], ['final', 'Final session', 'e.g. Can I consistently create and finish chances in a game?']];
const mondayOf = (iso) => { const d = new Date(iso + 'T12:00:00'); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() + (wd >= 5 ? 7 - wd : -wd)); return d.toISOString().slice(0, 10); }; // this week's Monday, or next Monday at the weekend
const minsTotal = (list) => list.reduce((a, x) => a + (+x.minutes || 0), 0);

function routineRow(x) {
  return `<div class="rt-row"><label class="grow">Activity<input class="rt-label" maxlength="120" value="${esc(x.label || '')}"></label>
    <label class="ses-min">Minutes<input class="rt-min" type="number" inputmode="numeric" min="0" max="300" value="${esc(x.minutes ?? '')}"></label>
    <button type="button" class="btn small danger rt-x" data-act="row-del" aria-label="Remove">${icon('x')}</button>
    <label class="rt-note">Details <span class="opt">(optional)</span><input class="rt-note-in" maxlength="500" value="${esc(x.note || '')}"></label></div>`;
}
function partRow(x, i) {
  return `<div class="part-row"><div class="ses-top"><span class="part-n">${i + 1}</span><label class="grow">Part<input class="pt-label" maxlength="120" value="${esc(x.label || '')}"></label>
      <label class="ses-min">Minutes<input class="pt-min" type="number" inputmode="numeric" min="0" max="300" value="${esc(x.minutes ?? '')}"></label></div>
    <label>Set-up and what the players do<textarea class="pt-what" rows="3" maxlength="4000">${esc(x.what || '')}</textarea></label>
    <label>Coaching points and questions <span class="opt">(optional)</span><textarea class="pt-points" rows="2" maxlength="4000">${esc(x.points || '')}</textarea></label>
    <label>Progression <span class="opt">(optional)</span><input class="pt-prog" maxlength="2000" value="${esc(x.progression || '')}"></label>
    <div class="actions"><span class="grow"></span><button type="button" class="btn small danger" data-act="row-del">Remove part</button></div></div>`;
}
function playerRow(x) {
  return `<div class="pl-row"><label class="grow">Player<select class="pl-pid">${squad().map((p) => `<option value="${esc(p.id)}" ${x.pid === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}${x.pid && !squad().some((p) => p.id === x.pid) ? `<option value="${esc(x.pid)}" selected>${esc(pname(x.pid))}</option>` : ''}</select></label>
    <label class="grow">Strength<input class="pl-str" maxlength="300" value="${esc(x.strength || '')}"></label>
    <label class="grow">Weakness to work on<input class="pl-weak" maxlength="300" value="${esc(x.weakness || '')}"></label>
    <button type="button" class="btn small danger rt-x" data-act="row-del" aria-label="Remove player">${icon('x')}</button></div>`;
}
function programmeFields(r, copied) {
  const start = copied ? addDays(r.date, 7) : r?.date || mondayOf(todayISO());
  const end = copied ? (r.dateTo ? addDays(r.dateTo, 7) : addDays(start, 4)) : r?.dateTo || addDays(start, 4);
  const routine = r?.routine?.length ? r.routine : PROG_ROUTINE, parts = r?.parts?.length ? r.parts : PROG_PARTS;
  const players = r?.players?.length ? r.players : [];
  return `${copied ? `<div class="banner info" style="margin-bottom:.75rem"><div>Started from your programme for the week of ${fmtDate(r.date, true)}. Change what is different this week. <button type="button" class="link" data-act="cr-start" data-t="programme" data-blank="1">Start empty instead</button></div></div>` : ''}
    <div class="row2"><label>Week starts<input type="date" name="date" required value="${esc(start)}"></label><label>Week ends<input type="date" name="dateTo" value="${esc(end)}"></label></div>
    <div class="row2"><label>Team / age group<input name="team" maxlength="60" list="cr-teams" value="${esc(r?.team || '')}"></label><label>Session time<input name="time" maxlength="60" value="${esc(r?.time || '4:00–5:30pm')}"></label></div>
    <datalist id="cr-teams">${teams().map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <label>Training theme<input name="theme" maxlength="200" value="${esc(r?.theme || '')}"></label>

    <h3 class="cr-sec">Players <span class="opt">one strength and one weakness to work on for each player</span></h3>
    <div class="pl-list">${players.map(playerRow).join('')}</div>
    <div class="actions" style="margin-bottom:1rem"><button type="button" class="btn" data-act="pl-add">+ Add player</button><button type="button" class="btn" data-act="pl-all">Add all players</button></div>

    <h3 class="cr-sec">Daily routine <span class="opt">the same every session</span></h3>
    <div class="rt-list">${routine.map(routineRow).join('')}</div>
    <div class="actions" style="margin-bottom:1rem"><button type="button" class="btn" data-act="rt-add">+ Add activity</button></div>

    <h3 class="cr-sec">Session structure <span class="opt">warm-up, introduction, practice, game</span></h3>
    <div class="part-list">${parts.map(partRow).join('')}</div>
    <div class="actions" style="margin-bottom:1rem"><button type="button" class="btn" data-act="pt-add">+ Add part</button></div>

    <h3 class="cr-sec">Daily coaching focus <span class="opt">same session every day, with more challenge as the week goes on</span></h3>
    ${FOCUS_WEEK.map(([k, l, ph]) => `<label>${l}<input name="fw-${k}" maxlength="300" value="${esc(r?.focusWeek?.[k] || '')}"></label>`).join('')}
    <label>Message to the players for the week<textarea name="message" rows="2" maxlength="500">${esc(r?.message || '')}</textarea></label>`;
}
function readProgramme(f, g) {
  const q = (row, c) => row.querySelector(c)?.value?.trim() ?? '';
  return {
    time: g('time'), theme: g('theme'), message: g('message'), periodLabel: '',
    focusWeek: Object.fromEntries(FOCUS_WEEK.map(([k]) => [k, g('fw-' + k)])),
    routine: [...f.querySelectorAll('.rt-row')].map((row) => ({ label: q(row, '.rt-label'), minutes: q(row, '.rt-min') === '' ? '' : +q(row, '.rt-min'), note: q(row, '.rt-note-in') })).filter((x) => x.label),
    parts: [...f.querySelectorAll('.part-row')].map((row) => ({ videos: (q(row, '.pt-vids') || '').split(',').filter(Boolean), label: q(row, '.pt-label'), minutes: q(row, '.pt-min') === '' ? '' : +q(row, '.pt-min'), what: q(row, '.pt-what'), points: q(row, '.pt-points'), progression: q(row, '.pt-prog') })).filter((x) => x.label || x.what),
    players: [...f.querySelectorAll('.pl-row')].map((row) => ({ pid: q(row, '.pl-pid'), strength: q(row, '.pl-str'), weakness: q(row, '.pl-weak') })).filter((x, i, a) => x.pid && a.findIndex((y) => y.pid === x.pid) === i),
  };
}
function programmeRead(r) {
  const rt = minsTotal(r.routine), pt = minsTotal(r.parts);
  return `${r.players.length ? `<h3 class="cr-sec">Players (${r.players.length})</h3><div class="table-wrap"><table class="pl-table"><thead><tr><th>Player</th><th>Strength</th><th>Weakness to work on</th></tr></thead><tbody>${r.players.map((x) => `<tr><td class="nowrap"><button class="link" data-act="open-person" data-id="${esc(x.pid)}">${esc(pname(x.pid))}</button></td><td>${esc(x.strength || '—')}</td><td>${esc(x.weakness || '—')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${r.routine.length ? `<h3 class="cr-sec">Daily routine <span class="opt">${rt} minutes</span></h3><ul class="rt-read">${r.routine.map((x) => `<li><b>${esc(x.label)}</b>${x.minutes !== '' ? ` · ${x.minutes} min` : ''}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ''}</li>`).join('')}</ul>` : ''}
    ${r.parts.length ? `<h3 class="cr-sec">Session structure <span class="opt">${pt} minutes</span></h3>${r.parts.map((x, i) => `<div class="part-read"><h4>${i + 1}. ${esc(x.label)}${x.minutes !== '' ? ` <span class="muted">— ${x.minutes} minutes</span>` : ''}</h4>${x.what ? `<p>${esc(x.what)}</p>` : ''}${x.points ? `<div class="muted small">Coaching points</div><p>${esc(x.points)}</p>` : ''}${x.progression ? `<p><b>Progression:</b> ${esc(x.progression)}</p>` : ''}</div>`).join('')}` : ''}
    ${FOCUS_WEEK.some(([k]) => r.focusWeek?.[k]) ? `<h3 class="cr-sec">Daily coaching focus</h3><dl class="kv">${FOCUS_WEEK.filter(([k]) => r.focusWeek[k]).map(([k, l]) => `<dt>${l}</dt><dd>“${esc(r.focusWeek[k])}”</dd>`).join('')}</dl>` : ''}
    ${r.message ? `<blockquote class="pl-msg">${esc(r.message)}</blockquote>` : ''}`;
}
function programmePdf(doc, k, r) {
  if (r.players.length) {
    k.heading(`Players (${r.players.length})`);
    const cols = [['Player', 46], ['Strength', 68], ['Weakness to work on', 68]];
    const head = () => { doc.setFillColor(...k.BLUE); doc.rect(k.M, k.y - 4.5, k.CW, 7, 'F'); let cx = k.M; cols.forEach(([l, w]) => { k.T(l, cx + 2, k.y, { size: 8, bold: true, color: [255, 255, 255] }); cx += w; }); k.y += 7; };
    k.room(14); head();
    r.players.forEach((x, i) => {
      const a = k.wrap(x.strength || '-', 64, 8.5), b = k.wrap(x.weakness || '-', 64, 8.5), h = Math.max(a.length, b.length) * 3.8 + 2.7;
      if (k.room(h + 1)) head();
      if (i % 2) { doc.setFillColor(246, 247, 251); doc.rect(k.M, k.y - 4.5, k.CW, h, 'F'); }
      k.T(k.fit(pname(x.pid), 42, 8.5), k.M + 2, k.y, { size: 8.5, bold: true });
      a.forEach((ln, j) => k.T(ln, k.M + 48, k.y + j * 3.8, { size: 8.5 }));
      b.forEach((ln, j) => k.T(ln, k.M + 116, k.y + j * 3.8, { size: 8.5 }));
      k.y += h;
    });
    k.y += 3;
  }
  if (r.routine.length) {
    k.heading(`Daily routine (${minsTotal(r.routine)} minutes)`);
    for (const x of r.routine) { k.room(6); k.T(`${x.label}${x.minutes !== '' ? ' - ' + x.minutes + ' minutes' : ''}`, k.M, k.y, { bold: true, size: 9.5 }); k.y += 4.6; if (x.note) k.para(x.note, 9, k.MUTED); }
  }
  if (r.parts.length) {
    k.heading(`Session structure (${minsTotal(r.parts)} minutes)`);
    r.parts.forEach((x, i) => {
      k.room(12); k.T(`${i + 1}. ${x.label}${x.minutes !== '' ? ' - ' + x.minutes + ' minutes' : ''}`, k.M, k.y, { bold: true, size: 10.5 }); k.y += 5.5;
      if (x.what) k.para(x.what, 9.5);
      if (x.points) { k.room(6); k.T('Coaching points', k.M, k.y, { size: 8.5, bold: true, color: k.MUTED }); k.y += 4.2; k.para(x.points, 9.5); }
      if (x.progression) k.para('Progression: ' + x.progression, 9.5);
      for (const vid of x.videos || []) { const vv = R.get(vid); if (vv) k.para(`Video: ${vv.title || 'Video'} - ${vv.url}`, 8.5, k.BLUE); }
      k.y += 2;
    });
  }
  if (FOCUS_WEEK.some(([kk]) => r.focusWeek?.[kk])) {
    k.heading('Daily coaching focus');
    for (const [kk, l] of FOCUS_WEEK) if (r.focusWeek[kk]) { k.room(10); k.T(l, k.M, k.y, { bold: true, size: 9.5 }); k.y += 4.6; k.para(`"${r.focusWeek[kk]}"`, 9.5); }
  }
  if (r.message) { k.heading('Message to the players'); k.para(`"${r.message}"`, 11, k.BLUE); }
}
Object.assign(ACTIONS, {
  'row-del': (el) => { const row = el.closest('.rt-row, .part-row, .pl-row'); const filled = [...row.querySelectorAll('input:not([type=hidden]), textarea')].some((i) => i.value.trim() && !i.classList.contains('rt-min') && !i.classList.contains('pt-min')); if (filled && !confirm('Remove this?')) return; const list = row.parentElement; row.remove(); if (list.classList.contains('part-list')) list.querySelectorAll('.part-n').forEach((n, i) => { n.textContent = i + 1; }); },
  'rt-add': (el) => { const box = el.closest('form').querySelector('.rt-list'); box.insertAdjacentHTML('beforeend', routineRow({ minutes: 5 })); box.lastElementChild.querySelector('.rt-label').focus(); },
  'pt-add': (el) => { const box = el.closest('form').querySelector('.part-list'); box.insertAdjacentHTML('beforeend', partRow({ minutes: 10 }, box.children.length)); box.lastElementChild.querySelector('.pt-label').focus(); },
  'pl-add': (el) => {
    const box = el.closest('form').querySelector('.pl-list'), used = new Set([...box.querySelectorAll('.pl-pid')].map((s) => s.value));
    const next = squad().find((p) => !used.has(p.id)); if (!next) return toast(squad().length ? 'All players are already listed' : 'Add players first');
    box.insertAdjacentHTML('beforeend', playerRow({ pid: next.id })); box.lastElementChild.querySelector('.pl-str').focus();
  },
  'pl-all': (el) => {
    const box = el.closest('form').querySelector('.pl-list'), used = new Set([...box.querySelectorAll('.pl-pid')].map((s) => s.value));
    const add = squad().filter((p) => p.status === 'active' && !used.has(p.id));
    if (!add.length) return toast('All players are already listed');
    box.insertAdjacentHTML('beforeend', add.map((p) => playerRow({ pid: p.id })).join('')); toast(`${add.length} player${add.length === 1 ? '' : 's'} added`);
  },
  'open-person': (el) => { const p = person(el.dataset.id); if (!p) return toast('This player has been removed'); ui.view = isTrialist(p) || p.status === 'not-selected' ? 'scouting' : 'players'; ui.personId = p.id; render(); toTop(); },
});
// the latest strength and weakness written for a player in a training programme (for their profile)
function devFocusFor(pid) {
  for (const r of creports()) if (r.type === 'programme') { const x = r.players.find((y) => y.pid === pid && (y.strength || y.weakness)); if (x) return { ...x, r }; }
  return null;
}

/* ---------------- goals and assists per player ---------------- */
const OG = 'og';
const tallyName = (pid) => (pid === OG ? 'Own goal (opponent)' : pname(pid));
const tallyText = (list) => list.map((x) => `${tallyName(x.pid)}${x.n > 1 ? ' ×' + x.n : ''}`).join(', ');
function tallyRow(name, x, withOg) {
  const opts = [...(withOg ? [{ id: OG, name: 'Own goal (opponent)' }] : []), ...squad()];
  if (x.pid && !opts.some((p) => p.id === x.pid)) opts.push({ id: x.pid, name: pname(x.pid) });
  return `<div class="tal-row" data-tally="${name}"><select class="tal-p" aria-label="Player">${opts.map((p) => `<option value="${esc(p.id)}" ${p.id === x.pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <div class="step" role="group" aria-label="Number"><button type="button" data-act="tal-step" data-n="-1" aria-label="One less">−</button><input class="tal-n" type="number" inputmode="numeric" min="1" max="20" value="${x.n || 1}" aria-label="How many"><button type="button" data-act="tal-step" data-n="1" aria-label="One more">+</button></div>
    <button type="button" class="btn small danger rt-x" data-act="tal-del" aria-label="Remove">${icon('x')}</button></div>`;
}
function tallyField(name, label, list, withOg) {
  return `<div class="tal" data-name="${name}" data-og="${withOg ? 1 : ''}"><div class="lbl">${label} <span class="opt" data-tal-sum></span></div>
    <div class="tal-list">${list.map((x) => tallyRow(name, x, withOg)).join('')}</div>
    <button type="button" class="btn small" data-act="tal-add">+ ${name === 'goalsBy' ? 'Add scorer' : 'Add assist'}</button></div>`;
}
function readTally(f, name) {
  const m = new Map();
  f.querySelectorAll(`.tal[data-name="${name}"] .tal-row`).forEach((row) => { const pid = row.querySelector('.tal-p').value, n = Math.max(1, Math.min(20, Math.round(+row.querySelector('.tal-n').value || 1))); if (pid) m.set(pid, (m.get(pid) || 0) + n); });
  return [...m.entries()].map(([pid, n]) => ({ pid, n }));
}
function talSum(f) {
  const box = f.querySelector('.tal[data-name="goalsBy"] [data-tal-sum]'); if (!box) return;
  const got = readTally(f, 'goalsBy').reduce((a, x) => a + x.n, 0), want = f.goalsFor?.value === '' ? null : +f.goalsFor?.value;
  box.textContent = want == null ? (got ? `${got} goal${got === 1 ? '' : 's'}` : '') : got === want ? `${got} of ${want} goals ✓` : `${got} of ${want} goals`;
}
Object.assign(ACTIONS, {
  'tal-add': (el) => { const box = el.closest('.tal'), list = box.querySelector('.tal-list'), used = new Set([...list.querySelectorAll('.tal-p')].map((s) => s.value)); const next = squad().find((p) => !used.has(p.id)); list.insertAdjacentHTML('beforeend', tallyRow(box.dataset.name, { pid: next?.id || '', n: 1 }, !!box.dataset.og)); talSum(el.closest('form')); },
  'tal-del': (el) => { const f = el.closest('form'); el.closest('.tal-row').remove(); talSum(f); },
  'tal-step': (el) => { const i = el.closest('.step').querySelector('input'); i.value = Math.max(1, Math.min(20, (+i.value || 1) + +el.dataset.n)); talSum(el.closest('form')); },
});
document.addEventListener('input', (e) => { if (e.target.matches?.('.tal-n, [name=goalsFor]')) { const f = e.target.closest('form'); if (f) talSum(f); } });
document.addEventListener('change', (e) => { if (e.target.matches?.('.tal-p')) { const f = e.target.closest('form'); if (f) talSum(f); } });

// goals, assists, appearances and player of the match for a set of match reports
function scorerTable(matches) {
  const t = new Map(), row = (pid) => { if (!t.has(pid)) t.set(pid, { pid, goals: 0, assists: 0, apps: 0, motm: 0 }); return t.get(pid); };
  for (const r of matches) {
    for (const x of r.goalsBy || []) if (x.pid !== OG) row(x.pid).goals += x.n;
    for (const x of r.assistsBy || []) row(x.pid).assists += x.n;
    for (const pid of new Set(r.lineup || [])) row(pid).apps++;
    if (r.motm) row(r.motm).motm++;
  }
  return [...t.values()].filter((x) => x.goals || x.assists || x.apps || x.motm).sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists) || b.goals - a.goals || b.assists - a.assists || b.apps - a.apps || pname(a.pid).localeCompare(pname(b.pid)));
}
const topList = (top) => `<ol class="top-list">${top.map((x) => `<li><span>${esc(pname(x.pid))}</span><b>${x.g + x.a} G+A</b><span class="muted small">${x.g} goal${x.g === 1 ? '' : 's'} · ${x.a} assist${x.a === 1 ? '' : 's'}</span></li>`).join('')}</ol>`;

/* ---------------- Goal involvements: goals + assists (term, season, year) ---------------- */
function statPeriods() {
  const y = new Date().getFullYear(), m = new Date().getMonth(), seasonStart = m >= 7 ? y : y - 1;
  const list = [
    { id: 'year', label: `This year (${y})`, from: `${y}-01-01`, to: `${y}-12-31` },
    { id: 'season', label: `This season (${seasonStart}/${String(seasonStart + 1).slice(2)})`, from: `${seasonStart}-08-01`, to: `${seasonStart + 1}-07-31` },
    { id: 'lastyear', label: `Last year (${y - 1})`, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
    { id: 'lastseason', label: `Last season (${seasonStart - 1}/${String(seasonStart).slice(2)})`, from: `${seasonStart - 1}-08-01`, to: `${seasonStart}-07-31` },
  ];
  // terms and seasons named in end-of-period reports
  const seen = new Set();
  for (const r of creports()) if (r.type === 'period' && r.status !== 'draft' && r.dateTo) { const key = `${r.date}|${r.dateTo}`; if (seen.has(key)) continue; seen.add(key); list.push({ id: 'p:' + r.id, label: `${r.periodLabel || 'End of ' + (r.periodType || 'period').toLowerCase()} (${fmtDate(r.date, true)} – ${fmtDate(r.dateTo, true)})`, from: r.date, to: r.dateTo }); }
  list.push({ id: 'all', label: 'All time', from: '1900-01-01', to: '2999-12-31' }, { id: 'custom', label: 'Choose dates…' });
  return list;
}
function statRange() {
  const s = ui.cr.st ||= { period: 'season', team: '', from: '', to: '' };
  const p = statPeriods().find((x) => x.id === s.period) || statPeriods()[1];
  if (p.id === 'custom') return { ...p, from: s.from || addDays(todayISO(), -90), to: s.to || todayISO(), label: `${fmtDate(s.from || addDays(todayISO(), -90), true)} – ${fmtDate(s.to || todayISO(), true)}` };
  return p;
}
function statMatches(range, team) {
  return creports().filter((r) => r.type === 'match' && r.status !== 'draft' && r.date >= range.from && r.date <= range.to && (!team || (r.team || '').toLowerCase() === team.toLowerCase())).sort((a, b) => a.date.localeCompare(b.date));
}
function viewScorers() {
  const s = ui.cr.st ||= { period: 'season', team: '', from: '', to: '' }, range = statRange(), ms = statMatches(range, s.team), tab = scorerTable(ms);
  const scored = ms.filter(hasScore), oldText = ms.filter((r) => !r.goalsBy?.length && r.scorers).length;
  return `<button class="link back" data-act="st-close">‹ Back to reports</button>
    <div class="page-h"><h2>Goal involvements</h2><span class="grow"></span>${tab.length ? `<button class="btn" data-act="st-pdf">${icon('download')} Export PDF</button>` : ''}</div>
    <div class="filters cr-filters">
      <select data-change="st-period" aria-label="Period">${statPeriods().map((p) => `<option value="${esc(p.id)}" ${p.id === s.period ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
      <select data-change="st-team" aria-label="Team"><option value="">All teams</option>${teams().map((t) => `<option ${t === s.team ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    ${s.period === 'custom' ? `<div class="row2"><label>From<input type="date" value="${esc(range.from)}" data-change="st-from"></label><label>To<input type="date" value="${esc(range.to)}" data-change="st-to"></label></div>` : ''}
    <div class="cards">${card('Matches', String(ms.length), '', scored.length ? `${scored.filter((r) => r.goalsFor > r.goalsAgainst).length} won · ${scored.filter((r) => r.goalsFor === r.goalsAgainst).length} drawn · ${scored.filter((r) => r.goalsFor < r.goalsAgainst).length} lost` : '')}
      ${card('Goals', scored.length ? `${scored.reduce((a, r) => a + r.goalsFor, 0)}–${scored.reduce((a, r) => a + r.goalsAgainst, 0)}` : '—', '', 'scored – conceded')}</div>
    ${tab.length ? `<section class="panel"><div class="table-wrap"><table class="st-table"><thead><tr><th>#</th><th>Player</th><th class="r"><abbr title="Goals + assists">G+A</abbr></th><th class="r"><abbr title="Goals">G</abbr></th><th class="r"><abbr title="Assists">A</abbr></th><th class="r"><abbr title="Matches played">Apps</abbr></th><th class="r"><abbr title="Player of the match">POTM</abbr></th></tr></thead><tbody>
        ${tab.map((x, i) => `<tr><td class="muted">${i + 1}</td><td>${isGuest(x.pid) ? esc(pname(x.pid)) : `<button class="link" data-act="open-person" data-id="${esc(x.pid)}">${esc(pname(x.pid))}</button>`}</td><td class="r"><b>${x.goals + x.assists}</b></td><td class="r">${x.goals}</td><td class="r">${x.assists}</td><td class="r">${x.apps}</td><td class="r">${x.motm}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">From ${ms.length} match report${ms.length === 1 ? '' : 's'} sent between ${fmtDate(range.from, true)} and ${fmtDate(range.to, true)}${s.team ? ' for ' + esc(s.team) : ''}. G+A = goal involvements (goals + assists). G = goals, A = assists, Apps = matches played (starting team or bench), POTM = player of the match.${oldText ? ` ${oldText} older report${oldText === 1 ? ' has' : 's have'} scorers written as text only and ${oldText === 1 ? 'is' : 'are'} not counted.` : ''}</p></section>`
      : `<p class="empty">${ms.length ? 'No scorers recorded in these match reports.' : 'No match reports in this period.'}</p>`}`;
}
function playerStats(pid) {
  const all = creports().filter((r) => r.type === 'match' && r.status !== 'draft');
  if (!all.some((r) => (r.lineup || []).includes(pid) || (r.goalsBy || []).some((x) => x.pid === pid))) return '';
  const y = String(new Date().getFullYear()), cell = (list) => { const t = scorerTable(list).find((x) => x.pid === pid) || { goals: 0, assists: 0, apps: 0, motm: 0 }; return t; };
  const a = cell(all), t = cell(all.filter((r) => r.date.startsWith(y)));
  return `<section class="panel"><div class="panel-h"><h3>Matches</h3><button class="btn small" data-act="st-open">Goal involvements</button></div>
    <div class="cards">${card(`Goal involvements in ${y}`, String(t.goals + t.assists), '', `${t.goals} goals + ${t.assists} assists · ${a.goals + a.assists} in total`)}${card(`Goals in ${y}`, String(t.goals), '', `${a.goals} in total`)}${card(`Assists in ${y}`, String(t.assists), '', `${a.assists} in total`)}${card(`Played in ${y}`, String(t.apps), '', `${a.apps} in total`)}${card('Player of the match', String(a.motm), '', 'in total')}</div></section>`;
}
function buildScorersPdf(doc) {
  const k = pdfKit(doc), s = ui.cr.st, range = statRange(), ms = statMatches(range, s.team), tab = scorerTable(ms), scored = ms.filter(hasScore);
  k.header('Goal involvements', `${range.label}${s.team ? ' · ' + s.team : ''}`);
  k.cards([['Matches', String(ms.length), scored.length ? `${scored.filter((r) => r.goalsFor > r.goalsAgainst).length} won, ${scored.filter((r) => r.goalsFor === r.goalsAgainst).length} drawn, ${scored.filter((r) => r.goalsFor < r.goalsAgainst).length} lost` : ''],
    ['Goals', scored.length ? `${scored.reduce((a, r) => a + r.goalsFor, 0)} - ${scored.reduce((a, r) => a + r.goalsAgainst, 0)}` : '-', 'scored - conceded']]);
  k.heading('Players');
  k.table([['#', 10], ['Player', 72], ['G+A', 20, 'r'], ['Goals', 20, 'r'], ['Assists', 20, 'r'], ['Played', 20, 'r'], ['POTM', 20, 'r']], tab.map((x, i) => [String(i + 1), pname(x.pid), { t: String(x.goals + x.assists), bold: true }, String(x.goals), String(x.assists), String(x.apps), String(x.motm)]));
  k.heading(`Matches (${ms.length})`);
  k.table([['Date', 28], ['Match', 74], ['Score', 22, 'r'], ['Scorers', 58]], ms.map((r) => [fmtDate(r.date, true), `${r.team ? r.team + ' ' : ''}v ${r.opponent || '-'}`, hasScore(r) ? `${r.goalsFor} - ${r.goalsAgainst}` : '-', r.goalsBy?.length ? tallyText(r.goalsBy) : r.scorers || '-']));
  k.footer(`${club().name} · Goal involvements · ${range.label}`);
}
Object.assign(ACTIONS, {
  'st-open': () => { ui.view = 'creports'; ui.personId = null; ui.cr.open = null; ui.cr.edit = null; ui.cr.stats = true; render(); toTop(); },
  'st-close': () => { ui.cr.stats = false; render(); toTop(); },
  'st-pdf': async () => {
    let blob;
    try { await loadPdfLib(); await pdfLogo(); const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }); buildScorersPdf(doc); blob = doc.output('blob'); }
    catch (e) { console.error(e); return toast('Could not make the PDF'); }
    const name = `${club().name} - Goal involvements - ${statRange().label}.pdf`.replace(/[\\/:*?"<>|]/g, '').replace(/[–]/g, '-');
    await shareOrSave(blob, name);
  },
});
Object.assign(CHANGES, {
  'st-period': (el) => { ui.cr.st.period = el.value; render(); },
  'st-team': (el) => { ui.cr.st.team = el.value; render(); },
  'st-from': (el) => { ui.cr.st.from = el.value; render(); },
  'st-to': (el) => { ui.cr.st.to = el.value; render(); },
});

Object.assign(ACTIONS, {
  'cr-share': (el) => {
    const r = R.get(el.dataset.id); if (!r) return;
    const lines = [`*${club().name}*`, `${REPORT_TYPES[r.type]}: ${crTitle(r)}`, [fmtDate(r.date, true), r.team, r.authorName ? 'by ' + r.authorName : ''].filter(Boolean).join(' · ')];
    if (r.type === 'match' && r.goalsBy?.length) lines.push('Scorers: ' + tallyText(r.goalsBy));
    if (r.type === 'programme' && r.theme) lines.push('Theme: ' + r.theme);
    const text = `${lines.join('\n')}\n\nIn the app: Reports → ${crTitle(r)}${appUrl() ? `\nLink: ${appUrl()}#creport-${r.id}` : ''}`;
    sharePdf({ text, name: `${club().name} - ${REPORT_TYPES[r.type].split(' / ')[0]} - ${crTitle(r)} - ${r.date}.pdf`, make: () => { const d = newDoc(); buildCreportPdf(d, r); return d; } });
  },
});

/* ---------------- guest players in a match ---------------- */
const guestObj = (name) => ({ id: 'guest:' + name, name: name + ' (guest)', firstName: name.split(' ')[0], status: 'guest' });
const guestChipsHTML = () => (ui.guests || []).map((g) => `<span class="vchip">${esc(g.id.slice(6))}<button type="button" data-act="guest-del" data-id="${esc(g.id)}" aria-label="Remove ${esc(g.name)}">${icon('x')}</button></span>`).join('');
function guestField() {
  return `<div class="guests"><div class="lbl">Guest players <span class="opt">players who joined for this match but are not in the academy</span></div>
    <div class="guest-chips">${guestChipsHTML()}</div>
    <div class="guest-add"><input class="guest-in" maxlength="60" aria-label="Guest player's name"><button type="button" class="btn" data-act="guest-add">+ Add guest</button></div></div>`;
}
// add the guest to the bench list, player of the match and scorer lists without redrawing the form
function guestAddToForm(f, g) {
  f.querySelector('.pick[data-pick="bench"] .pick-list')?.insertAdjacentHTML('beforeend', `<label data-n="${esc(g.name.toLowerCase())}"><input type="checkbox" name="bench" value="${esc(g.id)}" data-change="pick-count"><span>${esc(g.name)}</span></label>`);
  f.querySelectorAll('select[name="motm"], select.tal-p').forEach((s) => s.insertAdjacentHTML('beforeend', `<option value="${esc(g.id)}">${esc(g.name)}</option>`));
}
function guestRemoveFromForm(f, id) {
  f.querySelectorAll('input[name="bench"]').forEach((i) => { if (i.value === id) i.closest('label').remove(); });
  f.querySelectorAll('.tal-row').forEach((row) => { if (row.querySelector('select').value === id) row.remove(); });
  f.querySelectorAll('select[name="motm"], select.tal-p').forEach((s) => { const o = [...s.options].find((x) => x.value === id); if (o) { if (s.value === id) s.value = s.options[0].value; o.remove(); } });
  const xi = currentXi(f).map((x) => (x.pid === id ? { ...x, pid: '' } : x));
  document.getElementById('pitch-box').innerHTML = pitchHTML(f.formation.value, xi, true);
  talSum(f);
}
Object.assign(ACTIONS, {
  'guest-add': (el) => {
    const f = el.closest('form'), inp = f.querySelector('.guest-in'), name = inp.value.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) { inp.focus(); return toast('Type the guest player\'s name'); }
    ui.guests ||= [];
    if (ui.guests.some((g) => g.id === 'guest:' + name)) return toast('Already added');
    const g = guestObj(name); ui.guests.push(g); guestAddToForm(f, g);
    f.querySelector('.guest-chips').innerHTML = guestChipsHTML(); inp.value = '';
    toast(`${name} added. Put them on the pitch or the bench.`);
  },
  'guest-del': (el) => {
    const f = el.closest('form'); ui.guests = (ui.guests || []).filter((g) => g.id !== el.dataset.id);
    guestRemoveFromForm(f, el.dataset.id); f.querySelector('.guest-chips').innerHTML = guestChipsHTML();
  },
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.guest-in')) { e.preventDefault(); e.target.closest('form').querySelector('[data-act="guest-add"]').click(); } });
