'use strict';
/* Sumagna Academy app: Finances (monthly budget breakdowns, spending, reports). Admin edits, club director views. */

const METHODS = ['Cash', 'Mobile money', 'Bank', 'Card', 'Other'];
const club = () => R.get('settings') || { name: CLUB.name, currency: CLUB.currency, logo: CLUB.logo };

function money(n, short) {
  const c = (club().currency || '').trim();
  n = +n || 0;
  const opts = short && Math.abs(n) >= 1000 ? { maximumFractionDigits: 0 } : (Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (/^[A-Za-z]{3}$/.test(c)) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c.toUpperCase(), currencyDisplay: 'code', ...opts }).format(n).replace(/ /g, ' '); } catch {}
  }
  return (n < 0 ? '-' : '') + (c ? c + ' ' : '') + Math.abs(n).toLocaleString(undefined, opts);
}
const diff = (planned, spentAmt) => { const d = round2(planned - spentAmt); return d === 0 ? 'On budget' : (d < 0 ? '−' : '+') + money(Math.abs(d)); };

/* ---------------- data ---------------- */
const categories = () => R.all('category').sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name));
const cat = (id) => R.get(id) || { id, name: '(deleted category)' };
const expenses = () => R.all('expense');
const inMonth = (m) => expenses().filter((t) => monthOf(t.date) === m);
const inYear = (y) => expenses().filter((t) => t.date.slice(0, 4) === y);
const plan = (m) => R.get('plan-' + m);
const planItems = (m) => plan(m)?.items || [];
const planned = (m) => round2(sum(planItems(m)));
const received = (m) => round2(sum(plan(m)?.received || []));
const spent = (m) => round2(sum(inMonth(m)));
const yearMonths = (y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
const expenseFor = (item) => expenses().find((e) => e.planItemId === item.id);
const ensurePlan = (m) => plan(m) || { id: 'plan-' + m, month: m, note: '', items: [], received: [] };
const savePlan = (p) => { p.editedAt = nowISO(); return R.save('plan', p); };
const reviewOf = (m) => R.get('review-' + m);
// Where a month's budget stands with the director: none, waiting, approved, changes, or edited after approval.
function reviewState(m) {
  const p = plan(m), rv = reviewOf(m);
  if (!p?.review) return { state: 'none' };
  const decided = rv && rv.submittedAt === p.review.at;
  if (!decided) return { state: 'waiting', p, rv: null };
  if (rv.status === 'approved' && p.editedAt && rv.planEditedAt && p.editedAt > rv.planEditedAt) return { state: 'edited', p, rv };
  return { state: rv.status, p, rv };
}
const byDateDesc = (a, b) => (b.date.localeCompare(a.date)) || ((b.createdAt || '').localeCompare(a.createdAt || ''));

function byCategory(list) {
  const map = new Map();
  for (const t of list) map.set(t.categoryId, (map.get(t.categoryId) || 0) + t.amount);
  return [...map.entries()].map(([id, amount]) => ({ id, name: cat(id).name, amount: round2(amount) })).sort((a, b) => b.amount - a.amount);
}
function categoryRows(plannedList, spentList) {
  const p = new Map(byCategory(plannedList).map((r) => [r.id, r.amount]));
  const s = new Map(byCategory(spentList).map((r) => [r.id, r.amount]));
  return [...new Set([...p.keys(), ...s.keys()])].map((id) => ({ id, name: cat(id).name, planned: p.get(id) || 0, spent: s.get(id) || 0 }))
    .sort((a, b) => Math.max(b.planned, b.spent) - Math.max(a.planned, a.spent));
}
function recordDate(m) { const t = todayISO(); return monthOf(t) === m ? t : m + '-01'; }
function newExpenseFromItem(item, m) {
  return { id: uid(), createdAt: nowISO(), categoryId: item.categoryId, amount: item.amount, date: recordDate(m), method: 'Cash', note: item.label, planItemId: item.id, by: me().name };
}

// First-time club setup: settings and spending categories. No amounts are bundled with the app.
async function seedClub() {
  await R.save('settings', { id: 'settings', name: CLUB.name, currency: CLUB.currency, logo: CLUB.logo });
  await R.saveMany('category', CLUB.categories.map(([key, name], i) => ({ id: 'cat-' + key, name, order: i })));
}
// Import budget breakdowns from a private file (e.g. sumagna-budgets-2026.json). Months that already have a budget are kept.
async function importBudgets(file) {
  if (file?.app !== 'sumagna-budgets' || typeof file.plans !== 'object') throw new Error('This is not a Sumagna budgets file.');
  const have = new Set(categories().map((c) => c.id));
  const newCats = (file.categories || []).filter(([key]) => !have.has('cat-' + key)).map(([key, name], i) => ({ id: 'cat-' + str(key, 40), name: str(name, 60), order: have.size + i }));
  if (newCats.length) await R.saveMany('category', newCats);
  const months = Object.keys(file.plans).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  const skipped = months.filter((m) => planItems(m).length);
  const plans = months.filter((m) => !planItems(m).length).map((m) => {
    const p = file.plans[m] || {};
    return clean('plan', { id: 'plan-' + m, month: m, note: p.note || '',
      items: (p.items || []).map(([key, label, amount]) => ({ id: uid(), categoryId: 'cat-' + key, label, amount })),
      received: (p.received || []).map(([label, amount]) => ({ id: uid(), label, amount })) });
  });
  await R.saveMany('plan', plans);
  return { added: plans.map((p) => p.month), skipped };
}
function pickBudgetFile() {
  pickFile('.json,application/json', async (file) => {
    let data; try { data = JSON.parse(await file.text()); } catch { toast('That file could not be read.'); return; }
    try {
      const { added, skipped } = await importBudgets(data);
      if (added.length) ui.month = added[added.length - 1] >= monthOf(todayISO()) && added.includes(monthOf(todayISO())) ? monthOf(todayISO()) : added[added.length - 1];
      render();
      toast(`${added.length} month${added.length === 1 ? '' : 's'} imported${skipped.length ? `, ${skipped.length} kept as they were` : ''}`);
    } catch (e) { toast(e.message); }
  });
}

/* ---------------- charts ---------------- */
function pieRows(list) {
  let rows = byCategory(list).filter((r) => r.amount > 0);
  let other = null;
  if (rows.length > 8) {
    const rest = rows.slice(7);
    rows = rows.slice(0, 7);
    other = { id: '_other', name: `Other (${rest.length})`, amount: round2(sum(rest)), color: 'var(--s-other)' };
  }
  const order = (id) => { const i = categories().findIndex((c) => c.id === id); return i < 0 ? 999 : i; };
  [...rows].sort((a, b) => order(a.id) - order(b.id)).forEach((r, i) => { r.color = `var(--s${i + 1})`; });
  return other ? [...rows, other] : rows;
}
function donut(list, centreLabel) {
  const rows = pieRows(list);
  const total = round2(sum(rows));
  if (!total) return `<p class="empty">Nothing to show for this period.</p>`;
  const r = 70, C = 2 * Math.PI * r, gap = rows.length > 1 ? 2 : 0;
  let start = 0;
  const segs = rows.map((row) => {
    const len = (row.amount / total) * C;
    const dash = Math.max(len - gap, 0.5);
    const s = `<circle class="seg" cx="100" cy="100" r="${r}" fill="none" stroke="${row.color}" stroke-width="34" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${(-start).toFixed(2)}" transform="rotate(-90 100 100)" data-tip="${esc(row.name)}: ${esc(money(row.amount))} (${pct(row.amount, total)}%)"></circle>`;
    start += len;
    return s;
  }).join('');
  return `<div class="pie"><div class="pie-fig"><svg viewBox="0 0 200 200" role="img" aria-label="By category">${segs}</svg>
      <div class="pie-c"><span class="muted small">${esc(centreLabel)}</span><b>${money(total, true)}</b></div></div>
    <ul class="legend">${rows.map((row) => `<li data-tip="${esc(row.name)}: ${esc(money(row.amount))}"><i style="background:${row.color}"></i><span class="lg-n">${esc(row.name)}</span><span class="lg-v">${money(row.amount)}</span><span class="lg-p">${pct(row.amount, total)}%</span></li>`).join('')}</ul></div>`;
}
function yearBars(y) {
  const data = yearMonths(y).map((m) => ({ m, planned: planned(m), spent: spent(m) }));
  const max = Math.max(...data.map((d) => Math.max(d.planned, d.spent))) || 1;
  return `<div class="ybars"><div class="yplot">
      ${data.map((d) => `<div class="ycol" data-tip="${esc(monthLabel(d.m))}: budget ${esc(money(d.planned))} · spent ${esc(money(d.spent))}">
        <div class="ybar plan" style="height:${(d.planned / max) * 100}%"></div><div class="ybar ${d.planned && d.spent > d.planned ? 'over' : ''}" style="height:${(d.spent / max) * 100}%"></div></div>`).join('')}
    </div><div class="ylabs">${data.map((d) => `<span>${monthShort(d.m).slice(0, 3)}</span>`).join('')}</div>
    <p class="muted small keys"><span><i class="key plan"></i> Budget</span><span><i class="key"></i> Spent</span><span><i class="key over"></i> Spent more than budget</span></p></div>`;
}

function expList(list) {
  const edit = canFinanceEdit();
  return `<ul class="txlist">${list.map((t) => {
    const c = cat(t.categoryId);
    const text = [c.name, t.note, t.details, t.method, t.amount].join(' ').toLowerCase();
    const sub = [fmtDate(t.date), esc(c.name), t.method ? esc(t.method) : ''].filter(Boolean).join(' · ');
    return `<li class="tx ${edit ? 'click' : ''}" ${edit ? `data-act="tx-edit" data-id="${esc(t.id)}"` : ''} data-text="${esc(text)}">
      <div class="tx-main"><div class="tx-cat">${esc(t.note || c.name)}</div><div class="tx-sub">${sub}</div>${t.details ? `<div class="tx-note">${icon('note')}<span>${esc(t.details)}</span></div>` : ''}</div>
      <div class="tx-amt">${money(t.amount)}</div></li>`;
  }).join('')}</ul>`;
}

/* ---------------- views ---------------- */
function viewMoney() {
  if (!canFinanceView()) return `<p class="empty">Finances are only open to the admin and club director.</p>`;
  if (!R.get('settings') && isAdmin()) return viewClubSetup();
  const yearNav = ui.money === 'reports' && ui.reportMode === 'year';
  const nav = yearNav
    ? `<div class="mnav"><button data-act="month" data-n="-12" aria-label="Previous year">‹</button><span>${ui.month.slice(0, 4)}</span><button data-act="month" data-n="12" aria-label="Next year">›</button></div>`
    : `<div class="mnav"><button data-act="month" data-n="-1" aria-label="Previous month">‹</button>
        <label class="mpick"><span>${monthLabel(ui.month)}</span><input type="month" value="${ui.month}" data-change="jump-month" aria-label="Go to month"></label>
        <button data-act="month" data-n="1" aria-label="Next month">›</button></div>`;
  if (ui.money === 'categories') return `${moneyTabs()}${viewCategories()}`;
  const sub = moneyTabs();
  const body = { budget: viewBudget, spent: viewSpent, reports: viewReports }[ui.money]();
  return `${sub}<div class="no-print">${nav}</div>${!canFinanceEdit() ? '<div class="banner info no-print">View only. Only the admin can change finances.</div>' : ''}${body}`;
}
const moneyTabs = () => `<div class="subtabs no-print">${[['budget', 'Budget'], ['spent', 'Spent'], ['reports', 'Reports'], ['categories', 'Categories']].map(([k, l]) => `<button class="${ui.money === k ? 'on' : ''}" data-act="money" data-v="${k}">${l}</button>`).join('')}</div>`;

/* ---------------- categories ---------------- */
const catUse = (id) => expenses().filter((t) => t.categoryId === id).length + R.all('plan').flatMap((p) => p.items).filter((i) => i.categoryId === id).length;
function viewCategories() {
  const list = categories(), edit = canFinanceEdit();
  return `<section class="panel"><h3>Spending categories</h3>
    <p class="muted small">Categories group the budget items and expenses, and give the colours in the charts and reports.${edit ? ' Use the arrows to change the order they appear in.' : ''}</p>
    ${edit ? `<form data-form="cat-add" class="inline-form" style="margin:0 0 .75rem"><label class="grow">New category<input name="name" required maxlength="40" placeholder="e.g. Physio"></label><button class="btn primary">Add</button></form>` : ''}
    ${list.length ? `<ul class="catlist">${list.map((x, i) => { const n = catUse(x.id); return `<li><div class="grow"><b>${esc(x.name)}</b><div class="cat-n">${n ? `Used ${n} time${n === 1 ? '' : 's'}` : 'Not used yet'}</div></div>
      ${edit ? `<span class="cat-order"><button class="btn small" data-act="cat-move" data-id="${esc(x.id)}" data-n="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(x.name)} up">↑</button><button class="btn small" data-act="cat-move" data-id="${esc(x.id)}" data-n="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(x.name)} down">↓</button></span>
      <button class="btn small" data-act="cat-rename" data-id="${esc(x.id)}">Rename</button>${n ? '' : `<button class="btn small danger" data-act="cat-delete" data-id="${esc(x.id)}">Delete</button>`}` : ''}</li>`; }).join('')}</ul>` : '<p class="empty">No categories yet.</p>'}
    ${edit ? '<p class="muted small">A category that is already used can be renamed but not deleted, so old budgets and reports stay correct.</p>' : ''}</section>`;
}

function viewClubSetup() {
  return `<section class="panel setup-club">
    <img class="biglogo" src="${esc(CLUB.logo)}" alt="">
    <h2>Set up Sumagna Academy finances</h2>
    <p class="muted">This creates the club settings and spending categories${CLOUD ? ' in the shared database' : ''}. You can then import your budgets from the private budgets file.</p>
    <form data-form="club-setup"><button class="btn primary">Set up finances</button></form></section>`;
}

function budgetFinder() {
  const months = R.all('plan').filter((p) => p.items.length || p.received.length).map((p) => p.month).sort().reverse();
  const q = (ui.budgetQ || '').trim().toLowerCase();
  let results = '';
  if (q) {
    const hits = [];
    for (const m of months) {
      const p = plan(m);
      const label = monthLabel(m).toLowerCase();
      if (label.includes(q) || m.includes(q)) hits.push({ m, what: 'Whole month', amount: planned(m) });
      if (p.note && p.note.toLowerCase().includes(q)) hits.push({ m, what: 'Note: ' + p.note, amount: null });
      for (const i of p.items) if (i.label.toLowerCase().includes(q) || cat(i.categoryId).name.toLowerCase().includes(q)) hits.push({ m, what: i.label, amount: i.amount });
      for (const r of p.received) if (r.label.toLowerCase().includes(q)) hits.push({ m, what: r.label + ' (received)', amount: r.amount });
    }
    const total = round2(sum(hits.filter((h) => h.amount !== null && h.what !== 'Whole month')));
    results = `<div class="finder-res">${hits.length ? `<p class="muted small">${hits.length} match${hits.length === 1 ? '' : 'es'}${total ? ` · items total ${money(total)}` : ''}</p><ul class="txlist">${hits.slice(0, 60).map((h) => `<li class="tx click" data-act="goto-month" data-m="${h.m}"><div class="tx-main"><div class="tx-cat">${esc(h.what)}</div><div class="tx-sub">${esc(monthLabel(h.m))}</div></div>${h.amount !== null ? `<div class="tx-amt">${money(h.amount)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">No budget item, note or month matches that.</p>'}</div>`;
  }
  return `<div class="finder no-print">
    <div class="finder-row">
      <label class="searchbox grow">${icon('scouting')}<input type="search" placeholder="Search all budgets: item, note or month (e.g. rent, uniforms, March)" value="${esc(ui.budgetQ || '')}" data-input="budget-q" aria-label="Search all budgets"></label>
      ${months.length ? `<select data-change="goto-month" aria-label="Jump to a month's budget"><option value="">All budgets (${months.length})</option>${months.map((m) => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${esc(monthLabel(m))} · ${money(planned(m))}</option>`).join('')}</select>` : ''}
    </div>${results}</div>`;
}

function viewBudget() {
  const m = ui.month, p = plan(m), edit = canFinanceEdit();
  const finder = budgetFinder();
  if (ui.budgetQ) return finder;
  const prevM = [1, 2, 3, 4, 5, 6].map((n) => addMonths(m, -n)).find((x) => planItems(x).length);
  if (!p || (!p.items.length && !p.received.length && !p.note)) {
    return `${finder}<div class="panel empty-plan"><h3>No budget for ${esc(monthLabel(m))} yet</h3>
      ${edit ? `<p class="muted">Start from a previous month and adjust it, or build it item by item.</p>
        <div class="actions" style="justify-content:center">${prevM ? `<button class="btn primary" data-act="copy-plan" data-from="${prevM}">Copy ${esc(monthLabel(prevM))}</button>` : ''}
        <button class="btn ${prevM ? '' : 'primary'}" data-act="item-new">+ Add first item</button>
        <button class="btn" data-act="import-budgets">Import budgets file</button></div>` : '<p class="muted">The admin has not made a budget for this month.</p>'}</div>`;
  }
  const pl = planned(m), rc = received(m), sp = spent(m);
  return `${finder}${p.note || edit ? `<div class="banner note"><span class="grow">${p.note ? icon('pin') + ' ' + esc(p.note) : '<span class="muted">No note for this month.</span>'}</span>${edit ? `<button class="btn small" data-act="note-edit">${p.note ? 'Edit note' : 'Add note'}</button>` : ''}</div>` : ''}
    ${reviewBanner(m)}
    <div class="cards">${card('Budget', money(pl))}${card('Money received', money(rc), rc ? 'pos' : '')}${card('Still needed', money(Math.max(pl - rc, 0)))}${card('Spent so far', money(sp), sp > pl ? 'neg' : '', pl ? `${pct(sp, pl)}% of budget` : '')}</div>
    <section class="panel">
      <div class="panel-h"><h3>${esc(monthName(m))} budget breakdown</h3>${edit ? '<button class="btn small primary" data-act="item-new">+ Add item</button>' : ''}</div>
      <div class="table-wrap"><table class="breakdown"><thead><tr><th>Item</th><th class="r">Amount</th><th class="r st">Paid?</th></tr></thead>
        <tbody>${p.items.map((i) => { const e = expenseFor(i); return `<tr>
          <td ${edit ? `class="click" data-act="item-edit" data-id="${esc(i.id)}"` : ''}><div>${esc(i.label)}</div>${cat(i.categoryId).name.toLowerCase() !== i.label.toLowerCase() ? `<div class="tx-sub">${esc(cat(i.categoryId).name)}</div>` : ''}</td>
          <td class="r num">${money(i.amount)}</td>
          <td class="r st">${e ? `<span class="pill paid" data-tip="Paid ${esc(fmtDate(e.date))}${e.amount !== i.amount ? ': ' + esc(money(e.amount)) : ''}${e.details ? ' · ' + esc(e.details) : ''}">${icon('check')} Paid${e.details ? ' ' + icon('note') : ''}</span>` : edit ? `<button class="btn small" data-act="pay-item" data-id="${esc(i.id)}">Mark paid</button>` : '<span class="pill">Not yet</span>'}</td></tr>`; }).join('') || '<tr><td colspan="3" class="muted">No items yet.</td></tr>'}</tbody>
        <tfoot><tr><th>Total</th><th class="r num">${money(pl)}</th><th></th></tr>
          ${p.received.map((r) => recvRow(r, edit)).join('')}
          ${p.received.length ? `<tr><th>Still needed</th><th class="r num">${money(Math.max(pl - rc, 0))}</th><th></th></tr>` : ''}</tfoot></table></div>
      ${edit ? `<div class="actions"><button class="btn small" data-act="recv-new">+ Money received</button>${p.items.some((i) => !expenseFor(i)) ? '<button class="btn small" data-act="pay-all">Mark all paid</button>' : ''}<span class="grow"></span>${prevM ? `<button class="btn small" data-act="copy-plan" data-from="${prevM}">Replace with ${esc(monthShort(prevM))}</button>` : ''}<button class="btn small danger" data-act="plan-delete">${icon('trash')} Delete budget</button></div>
      <p class="muted small">Tap an item to change it. "Mark paid" records it under Spent; you can then edit the real amount and add notes.</p>` : ''}
    </section>
    <section class="panel"><h3>Budget vs spent by category</h3><div class="table-wrap"><table>
      <thead><tr><th>Category</th><th class="r">Budget</th><th class="r">Spent</th><th class="r">Left</th></tr></thead>
      <tbody>${categoryRows(p.items, inMonth(m)).map((r) => `<tr><td>${esc(r.name)}${r.planned ? progress(r.spent, r.planned) : ''}</td><td class="r">${r.planned ? money(r.planned) : '—'}</td><td class="r">${money(r.spent)}</td><td class="r ${r.spent > r.planned ? 'neg' : ''}">${money(r.planned - r.spent)}</td></tr>`).join('')}</tbody>
    </table></div></section>`;
}

function reviewBanner(m) {
  const s = reviewState(m), admin = canFinanceEdit();
  const wa = (text) => waLink(text);
  const summary = `${monthLabel(m)} budget: ${money(planned(m))}${received(m) ? `, ${money(received(m))} received, ${money(Math.max(planned(m) - received(m), 0))} still needed` : ''}.`;
  if (s.state === 'none') {
    return admin ? `<div class="review-bar"><div class="grow"><b>Director's review</b><div class="muted small">When this budget is ready, send it to the club director to approve.</div></div>
      <button class="btn small primary" data-act="review-send">Send for review</button></div>` : '';
  }
  if (s.state === 'waiting') {
    const who = `Sent for review ${fmtDate(s.p.review.at.slice(0, 10))}${s.p.review.by ? ' by ' + esc(s.p.review.by) : ''}`;
    if (role() === 'td') return `<div class="review-bar waiting"><div class="grow"><b>Ready for your review</b><div class="muted small">${who}${s.p.review.message ? ` · “${esc(s.p.review.message)}”` : ''}</div></div>
      <button class="btn small primary" data-act="review-decide" data-s="approved">Approve</button><button class="btn small" data-act="review-decide" data-s="changes">Ask for changes</button></div>`;
    return `<div class="review-bar waiting"><div class="grow"><b>Waiting for the director's review</b><div class="muted small">${who}</div></div>
      ${admin ? `<a class="btn small wa" href="${wa(`*Sumagna Academy*\nThe ${summary} It's ready for your review in the app.\n\nIn the app: Finances → Budget → ${monthLabel(m)}${appUrl() ? `\nLink: ${appUrl()}#budget-${m}` : ''}`)}" target="_blank" rel="noopener">${icon('whatsapp')} Tell the director</a>` : ''}
</div>`;
  }
  const by = `${esc(s.rv.byName || 'Director')} · ${fmtDate(s.rv.at.slice(0, 10), true)}`;
  if (s.state === 'approved') return `<div class="review-bar ok"><div class="grow"><b>${icon('check')} Approved</b><div class="muted small">${by}${s.rv.comment ? ` · “${esc(s.rv.comment)}”` : ''}</div></div></div>`;
  if (s.state === 'edited') return `<div class="review-bar warn"><div class="grow"><b>Changed after approval</b><div class="muted small">Approved by ${by}, but the budget has been edited since.</div></div>${admin ? '<button class="btn small primary" data-act="review-send">Send again</button>' : ''}</div>`;
  return `<div class="review-bar warn"><div class="grow"><b>Director asked for changes</b><div class="muted small">${by}${s.rv.comment ? ` · “${esc(s.rv.comment)}”` : ''}</div></div>${admin ? '<button class="btn small primary" data-act="review-send">Send again</button>' : ''}</div>`;
}

function viewSpent() {
  const all = inMonth(ui.month).sort(byDateDesc);
  const list = ui.catFilter ? all.filter((t) => t.categoryId === ui.catFilter) : all;
  return `<div class="toolbar">
      <select class="grow" data-change="cat-filter" aria-label="Filter by category"><option value="">All categories (${all.length})</option>
        ${byCategory(all).map((c) => `<option value="${esc(c.id)}" ${ui.catFilter === c.id ? 'selected' : ''}>${esc(c.name)}: ${money(c.amount)}</option>`).join('')}</select>
      ${canFinanceEdit() ? '<button class="btn primary" data-act="tx-new">+ Add expense</button>' : ''}</div>
    <input class="search" type="search" placeholder="Search this month…" data-search=".tx">
    <p class="muted small">Total spent ${money(sum(list))} · ${list.length} item${list.length === 1 ? '' : 's'}${planned(ui.month) ? ` · budget ${money(planned(ui.month))}` : ''}</p>
    ${list.length ? `<div class="list-box">${expList(list)}</div>` : `<p class="empty">Nothing recorded as spent in ${monthLabel(ui.month)}.${canFinanceEdit() ? '<br><span class="small">Add an expense, or mark budget items as paid on the Budget tab.</span>' : ''}</p>`}`;
}

const reportHead = (title) => `<div class="rep-h"><img class="rlogo" src="${esc(club().logo || CLUB.logo)}" alt=""><div><h2>${esc(club().name)}</h2><div class="rep-sub">${esc(title)}</div></div></div><p class="muted small">Report created ${fmtDateTime(nowISO())}</p>`;
function viewReports() {
  setTimeout(() => loadPdfLib().catch(() => {}), 300); // get the PDF maker ready
  return `<div class="toolbar no-print"><div class="chips">${[['month', 'Monthly'], ['year', 'Yearly']].map(([k, l]) => `<button class="chip ${ui.reportMode === k ? 'on' : ''}" data-act="report-mode" data-m="${k}">${l}</button>`).join('')}</div>
    <button class="btn primary" data-act="fin-pdf">${icon('download')} Export PDF</button><button class="btn" data-act="csv">Export CSV</button><button class="btn" data-act="print">Print</button></div>
    <div class="report">${ui.reportMode === 'year' ? reportYear() : reportMonth()}</div>`;
}
function reportMonth() {
  const m = ui.month, list = inMonth(m), p = plan(m), pl = planned(m), rc = received(m), sp = spent(m), prev = spent(addMonths(m, -1));
  const top = [...list].sort((a, b) => b.amount - a.amount).slice(0, 5);
  return `<section class="panel">${reportHead(monthLabel(m) + ' finance report')}${p?.note ? `<p class="small"><b>Note:</b> ${esc(p.note)}</p>` : ''}
      <div class="cards">${card('Budget', pl ? money(pl) : '—', '', rc ? `${money(rc)} received` : '')}${card('Spent', money(sp))}${card(pl && sp > pl ? 'Over budget' : 'Under budget', pl ? money(Math.abs(pl - sp)) : '—', pl ? (sp > pl ? 'neg' : 'pos') : '')}${card('Spent vs ' + monthName(addMonths(m, -1)), prev ? `${sp >= prev ? '+' : '−'}${money(Math.abs(sp - prev))}` : '—')}</div></section>
    <section class="panel"><h3>${list.length ? 'Where the money went' : 'Budget by category'}</h3>${list.length ? donut(list, monthShort(m)) : donut(planItems(m), 'Budget')}</section>
    ${p && p.items.length ? `<section class="panel"><h3>Budget breakdown</h3><div class="table-wrap"><table class="breakdown"><thead><tr><th>Item</th><th class="r">Budget</th><th class="r">Paid</th></tr></thead>
      <tbody>${p.items.map((i) => { const e = expenseFor(i); return `<tr><td>${esc(i.label)}</td><td class="r num">${money(i.amount)}</td><td class="r num">${e ? money(e.amount) : '—'}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="r num">${money(pl)}</th><th class="r num">${money(sum(p.items.map(expenseFor).filter(Boolean)))}</th></tr>
        ${p.received.map((r) => recvRow(r, false)).join('')}
        ${p.received.length ? `<tr><th>Still needed</th><th class="r num">${money(Math.max(pl - rc, 0))}</th><th></th></tr>` : ''}</tfoot></table></div></section>` : ''}
    <section class="panel"><h3>Budget vs spent by category</h3><div class="table-wrap"><table><thead><tr><th>Category</th><th class="r">Budget</th><th class="r">Spent</th><th class="r">Difference</th></tr></thead>
      <tbody>${categoryRows(planItems(m), list).map((r) => `<tr><td>${esc(r.name)}</td><td class="r">${r.planned ? money(r.planned) : '—'}</td><td class="r">${money(r.spent)}</td><td class="r ${r.spent > r.planned ? 'neg' : ''}">${diff(r.planned, r.spent)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing to show.</td></tr>'}</tbody>
      <tfoot><tr><th>Total</th><th class="r">${money(pl)}</th><th class="r">${money(sp)}</th><th class="r ${sp > pl ? 'neg' : ''}">${diff(pl, sp)}</th></tr></tfoot></table></div><p class="muted small">+ means under budget, − means over budget.</p></section>
    ${top.length ? `<section class="panel"><h3>Biggest expenses</h3>${expList(top)}</section>` : ''}`;
}
function reportYear() {
  const y = ui.month.slice(0, 4), months = yearMonths(y), list = inYear(y);
  const pl = round2(sum(months, planned)), sp = round2(sum(list)), rc = round2(sum(months, received));
  const top = [...months].sort((a, b) => planned(b) - planned(a))[0];
  return `<section class="panel">${reportHead(y + ' yearly finance report')}
      <div class="cards">${card('Budget for the year', money(pl), '', `${months.filter((m) => planned(m)).length} months budgeted`)}${card('Spent', money(sp), '', pl ? `${pct(sp, pl)}% of budget` : '')}${card('Money received', money(rc))}${card('Biggest budget month', top && planned(top) ? esc(monthName(top)) : '—', '', top && planned(top) ? money(planned(top)) : '')}</div></section>
    <section class="panel"><h3>Budget and spending each month</h3>${yearBars(y)}</section>
    <div class="two"><section class="panel"><h3>Budget by category</h3>${donut(months.flatMap(planItems), y)}</section><section class="panel"><h3>Spent by category</h3>${donut(list, y)}</section></div>
    <section class="panel"><h3>Month by month</h3><div class="table-wrap"><table><thead><tr><th>Month</th><th class="r">Budget</th><th class="r">Received</th><th class="r">Spent</th><th class="r">Difference</th></tr></thead>
      <tbody>${months.map((m) => { const a = planned(m), s = spent(m); return `<tr><td>${esc(monthName(m))}</td><td class="r">${a ? money(a) : '—'}</td><td class="r">${received(m) ? money(received(m)) : '—'}</td><td class="r">${money(s)}</td><td class="r ${s > a ? 'neg' : ''}">${a || s ? diff(a, s) : '—'}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="r">${money(pl)}</th><th class="r">${money(rc)}</th><th class="r">${money(sp)}</th><th class="r ${sp > pl ? 'neg' : ''}">${diff(pl, sp)}</th></tr></tfoot></table></div></section>`;
}
function exportCSV() {
  const year = ui.reportMode === 'year';
  const months = year ? yearMonths(ui.month.slice(0, 4)) : [ui.month];
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [['Type', 'Month', 'Date', 'Item', 'Category', 'Amount', 'Paid via', 'Notes'].join(',')];
  for (const m of months) {
    for (const i of planItems(m)) lines.push(['Budget', m, '', i.label, cat(i.categoryId).name, i.amount.toFixed(2), '', ''].map(q).join(','));
    for (const r of plan(m)?.received || []) lines.push(['Money received', m, '', r.label, '', r.amount.toFixed(2), '', ''].map(q).join(','));
    for (const t of inMonth(m).sort((a, b) => a.date.localeCompare(b.date))) lines.push(['Spent', m, t.date, t.note || '', cat(t.categoryId).name, t.amount.toFixed(2), t.method || '', t.details || ''].map(q).join(','));
  }
  shareOrDownload(`${slug(club().name)}-finances-${year ? ui.month.slice(0, 4) : ui.month}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}

/* ---------------- modals ---------------- */
function catOptions(selected) {
  return `<option value="">Choose…</option>` + categories().map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
    + (canFinanceEdit() ? '<option value="__new">+ New category…</option>' : '');
}
async function addCategory(name) {
  name = (name || '').trim().slice(0, 40);
  if (!name) return null;
  const dup = categories().find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (dup) { toast('That category already exists'); return dup; }
  const rec = { id: 'cat-' + uid(), name, order: categories().length };
  await R.save('category', rec);
  return rec;
}
function txModal(tx, preset = {}) {
  if (!canFinanceEdit()) return;
  const isNew = !tx;
  const t = todayISO();
  tx = tx || { date: preset.date || (monthOf(t) === ui.month ? t : ui.month + '-01'), amount: '', categoryId: ui.catFilter || '', method: preset.method || 'Cash', note: '' };
  const linked = tx.planItemId ? R.all('plan').flatMap((p) => p.items).find((i) => i.id === tx.planItemId) : null;
  openModal(`<h2>${isNew ? 'Add expense' : 'Edit expense'}</h2>
    <form data-form="tx" data-id="${isNew ? '' : esc(tx.id)}">
      <label>What was it for?<input name="note" maxlength="200" value="${esc(tx.note)}" placeholder="e.g. 3 balls"></label>
      <div class="row2"><label>Amount<input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(tx.amount)}"></label>
        <label>Category<select name="categoryId" required data-change="cat-pick">${catOptions(tx.categoryId)}</select></label></div>
      <div class="row2"><label>Date<input name="date" type="date" required value="${esc(tx.date)}"></label>
        <label>Paid via<select name="method">${METHODS.map((x) => `<option ${x === tx.method ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
      <label>Notes <span class="opt">(optional)</span><textarea name="details" rows="2" maxlength="500" placeholder="e.g. Bought at Kejetia market, receipt with coach">${esc(tx.details || '')}</textarea></label>
      ${linked ? `<p class="muted small">From the budget item "${esc(linked.label)}" (budgeted ${money(linked.amount)}). Deleting this marks the item as not paid.</p>` : ''}
      ${isNew ? `<label class="check" style="margin-bottom:.5rem"><input type="checkbox" name="again" ${preset.again ? 'checked' : ''}> Add another after saving</label>` : ''}
      <div class="actions">${!isNew ? `<button type="button" class="btn danger" data-act="tx-delete" data-id="${esc(tx.id)}">Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div></form>`);
}
function itemModal(item) {
  const isNew = !item;
  item = item || { label: '', categoryId: '', amount: '' };
  openModal(`<h2>${isNew ? 'Add budget item' : 'Edit budget item'}</h2><p class="muted small">${esc(monthLabel(ui.month))}</p>
    <form data-form="item" data-id="${isNew ? '' : esc(item.id)}">
      <label>Item<input name="label" required maxlength="120" value="${esc(item.label)}" placeholder="e.g. Foodstuff (for 7)"></label>
      <div class="row2"><label>Amount<input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(item.amount)}"></label>
        <label>Category<select name="categoryId" required data-change="cat-pick">${catOptions(item.categoryId)}</select></label></div>
      <div class="actions">${!isNew ? `<button type="button" class="btn danger" data-act="item-delete" data-id="${esc(item.id)}">Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div></form>`);
}
// a money-received line; staff who can edit finances see an Edit button (and can tap the line)
const recvRow = (r, edit) => `<tr class="recv ${edit ? 'click' : ''}" ${edit ? `data-act="recv-edit" data-id="${esc(r.id)}"` : ''}><td>${esc(r.label)}</td><td class="r num pos">−${money(r.amount)}</td><td class="r">${edit ? `<button class="btn small" data-act="recv-edit" data-id="${esc(r.id)}" aria-label="Edit ${esc(r.label)}">${icon('edit')} Edit</button>` : ''}</td></tr>`;
function recvModal(r) {
  const isNew = !r;
  r = r || { label: '', amount: '' };
  openModal(`<h2>${isNew ? 'Money received' : 'Edit money received'}</h2><p class="muted small">Money given towards the ${esc(monthLabel(ui.month))} budget. It is taken off the total still needed.</p>
    <form data-form="recv" data-id="${isNew ? '' : esc(r.id)}">
      <label>From / description<input name="label" required maxlength="120" value="${esc(r.label)}" placeholder="e.g. Donation from a sponsor"></label>
      <label>Amount<input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(r.amount)}"></label>
      <div class="actions">${!isNew ? `<button type="button" class="btn danger" data-act="recv-delete" data-id="${esc(r.id)}">Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div></form>`);
}

/* ---------------- actions & forms ---------------- */
const findItem = (id) => planItems(ui.month).find((i) => i.id === id);
Object.assign(ACTIONS, {
  money: (el) => { ui.money = el.dataset.v; render(); toTop(); },
  'cat-move': async (el) => {
    if (!canFinanceEdit()) return;
    const list = categories(), i = list.findIndex((c) => c.id === el.dataset.id), j = i + +el.dataset.n;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const changed = list.map((c, k) => (c.order === k ? null : Object.assign(c, { order: k }))).filter(Boolean);
    await R.saveMany('category', changed); render();
  },
  month: (el) => { ui.month = addMonths(ui.month, +el.dataset.n); render(); },
  'goto-month': (el) => { ui.month = el.dataset.m; ui.budgetQ = ''; render(); toTop(); },
  'import-budgets': () => canFinanceEdit() && pickBudgetFile(),
  'review-send': () => {
    if (!canFinanceEdit()) return;
    openModal(`<h2>Send ${esc(monthLabel(ui.month))} budget for review</h2>
      <p class="muted">The club director sees it in the app and can approve it or ask for changes. Total: <b>${money(planned(ui.month))}</b>.</p>
      <form data-form="review-send"><label>Message for the director <span class="opt">(optional)</span><textarea name="message" rows="2" maxlength="500" placeholder="e.g. Uniforms added for the 4 new boys"></textarea></label>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Send for review</button></div></form>`);
  },
  'review-decide': (el) => {
    const approve = el.dataset.s === 'approved';
    openModal(`<h2>${approve ? 'Approve' : 'Ask for changes to'} the ${esc(monthLabel(ui.month))} budget</h2>
      <form data-form="review-decide" data-s="${approve ? 'approved' : 'changes'}"><label>${approve ? 'Comment' : 'What should change?'} ${approve ? '<span class="opt">(optional)</span>' : ''}<textarea name="comment" rows="3" maxlength="1000" ${approve ? '' : 'required'} placeholder="${approve ? 'e.g. Fine, go ahead' : 'e.g. Reduce transport, we have the bus this month'}"></textarea></label>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">${approve ? 'Approve budget' : 'Send back'}</button></div></form>`);
  },
  'tx-new': () => txModal(),
  'tx-edit': (el) => txModal(R.get(el.dataset.id)),
  'tx-delete': async (el) => { if (!confirm('Delete this expense?')) return; await R.remove(el.dataset.id); closeModal(); render(); toast('Deleted'); },
  'item-new': () => canFinanceEdit() && itemModal(),
  'item-edit': (el) => canFinanceEdit() && itemModal(findItem(el.dataset.id)),
  'item-delete': async (el) => {
    const e = expenseFor({ id: el.dataset.id });
    if (!confirm(e ? 'Delete this budget item? The matching expense under Spent will be kept.' : 'Delete this budget item?')) return;
    if (e) { delete e.planItemId; await R.save('expense', e); }
    const p = plan(ui.month); p.items = p.items.filter((i) => i.id !== el.dataset.id); await savePlan(p);
    closeModal(); render(); toast('Item deleted');
  },
  'recv-new': () => recvModal(),
  'recv-edit': (el) => { const r = plan(ui.month)?.received.find((x) => x.id === el.dataset.id); if (r && canFinanceEdit()) recvModal(r); },
  'recv-delete': async (el) => { if (!confirm('Delete this entry?')) return; const p = plan(ui.month); p.received = p.received.filter((r) => r.id !== el.dataset.id); await savePlan(p); closeModal(); render(); },
  'note-edit': () => { const p = ensurePlan(ui.month); openModal(`<h2>Note for ${esc(monthLabel(ui.month))}</h2><form data-form="note"><label>Note<textarea name="note" rows="3" maxlength="300" placeholder="e.g. School vacates on 11th December">${esc(p.note)}</textarea></label><div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">Save</button></div></form>`); },
  'pay-item': async (el) => { const i = findItem(el.dataset.id); if (i && !expenseFor(i)) { await R.save('expense', newExpenseFromItem(i, ui.month)); render(); toast('Marked as paid'); } },
  'pay-all': async () => {
    const todo = planItems(ui.month).filter((i) => !expenseFor(i));
    await R.saveMany('expense', todo.map((i) => newExpenseFromItem(i, ui.month)));
    render(); toast(`${todo.length} item${todo.length === 1 ? '' : 's'} marked as paid`);
  },
  'copy-plan': async (el) => {
    const from = plan(el.dataset.from), cur = plan(ui.month);
    if (cur && cur.items.length && !confirm(`Replace the ${monthLabel(ui.month)} budget with a copy of ${monthLabel(el.dataset.from)}?`)) return;
    if (cur) for (const i of cur.items) { const e = expenseFor(i); if (e) { delete e.planItemId; await R.save('expense', e); } }
    await savePlan({ id: 'plan-' + ui.month, month: ui.month, note: '', items: from.items.map((i) => ({ ...i, id: uid() })), received: [] });
    render(); toast(`Copied from ${monthLabel(el.dataset.from)}. Adjust the amounts as needed.`);
  },
  'report-mode': (el) => { ui.reportMode = el.dataset.m; render(); },
  print: () => window.print(),
  'fin-pdf': () => exportFinancePdf(),
  csv: () => exportCSV(),
});
Object.assign(FORMS, {
  async 'club-setup'() { await seedClub(); render(); toast('Finances are set up. Now import your budgets file.'); },
  async tx(f, fd) {
    const id = f.dataset.id, existing = id ? R.get(id) : null;
    const amount = parseAmount(fd.get('amount'));
    if (!(amount > 0)) return toast('Enter an amount above 0');
    const rec = { categoryId: fd.get('categoryId'), amount, date: fd.get('date'), method: fd.get('method'), note: (fd.get('note') || '').trim(), details: (fd.get('details') || '').trim() };
    if (!rec.categoryId) return toast('Choose a category');
    await R.save('expense', existing ? Object.assign(existing, rec, { editedAt: nowISO() }) : { createdAt: nowISO(), by: me().name, ...rec });
    const again = fd.get('again') === 'on';
    closeModal(); render();
    toast(monthOf(rec.date) === ui.month ? 'Saved' : `Saved in ${monthLabel(monthOf(rec.date))}`);
    if (again) txModal(null, { date: rec.date, method: rec.method, again: true });
  },
  async item(f, fd) {
    const amount = parseAmount(fd.get('amount'));
    if (!(amount > 0)) return toast('Enter an amount above 0');
    const rec = { label: fd.get('label').trim(), categoryId: fd.get('categoryId'), amount };
    if (!rec.label) return toast('Enter the item');
    if (!rec.categoryId) return toast('Choose a category');
    const p = ensurePlan(ui.month), id = f.dataset.id;
    if (id) Object.assign(p.items.find((i) => i.id === id), rec); else p.items.push({ id: uid(), ...rec });
    await savePlan(p); closeModal(); render(); toast('Saved');
  },
  async recv(f, fd) {
    const amount = parseAmount(fd.get('amount'));
    if (!(amount > 0)) return toast('Enter an amount above 0');
    const rec = { label: fd.get('label').trim(), amount };
    const p = ensurePlan(ui.month), id = f.dataset.id;
    if (id) Object.assign(p.received.find((r) => r.id === id), rec); else p.received.push({ id: uid(), ...rec });
    await savePlan(p); closeModal(); render(); toast('Saved');
  },
  async 'review-send'(f, fd) {
    const p = plan(ui.month); if (!p) return;
    p.editedAt = p.editedAt || nowISO();
    p.review = { status: 'submitted', at: nowISO(), by: me().name, message: (fd.get('message') || '').trim() };
    await R.save('plan', p); closeModal(); render();
    toast('Sent for review. Tap “Tell the director” to let them know on WhatsApp.');
  },
  async 'review-decide'(f, fd) {
    const p = plan(ui.month); if (!p?.review) return;
    await R.save('review', { id: 'review-' + ui.month, month: ui.month, status: f.dataset.s, comment: (fd.get('comment') || '').trim(), at: nowISO(), submittedAt: p.review.at, planEditedAt: p.editedAt || '', byName: me().name, byRole: role() });
    closeModal(); render(); toast(f.dataset.s === 'approved' ? 'Budget approved' : 'Sent back with your comments');
  },
  async note(f, fd) { const p = ensurePlan(ui.month); p.note = (fd.get('note') || '').trim(); await savePlan(p); closeModal(); render(); toast('Note saved'); },
});
Object.assign(CHANGES, {
  'cat-filter': (el) => { ui.catFilter = el.value; render(); },
  'cat-pick': async (el) => {
    if (el.value !== '__new') { el.dataset.last = el.value; return; }
    const rec = await addCategory(prompt('Name of the new category'));
    const keep = rec ? rec.id : (el.dataset.last || '');
    el.innerHTML = catOptions(keep);
    el.value = keep;
    if (rec) toast(`Category "${rec.name}" added`);
  },
  'jump-month': (el) => { if (/^\d{4}-\d{2}$/.test(el.value)) { ui.month = el.value; render(); } },
  'goto-month': (el) => { if (el.value) { ui.month = el.value; ui.budgetQ = ''; render(); } },
});
Object.assign(INPUTS, { 'budget-q': (el) => { ui.budgetQ = el.value; } });

/* ---------------- export a finance report as a PDF ---------------- */
// chart colours for paper (the light-mode chart palette)
const PDF_SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'], PDF_OTHER = '#9a9a94';
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function pdfKit(doc) {
  const W = 210, H = 297, M = 14, CW = W - 2 * M, BLUE = [16, 51, 166], INK = [20, 24, 40], MUTED = [100, 106, 125], LINE = [218, 222, 232], GREEN = [18, 128, 74], RED = [192, 57, 43];
  const k = { W, H, M, CW, BLUE, INK, MUTED, LINE, GREEN, RED, y: 0 };
  k.T = (txt, x, yy, o = {}) => { doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size || 10); doc.setTextColor(...(o.color || INK)); doc.text(pdfText(txt), x, yy, o.align ? { align: o.align } : undefined); };
  k.wrap = (txt, w, size = 10) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(size); return doc.splitTextToSize(pdfText(txt), w); };
  k.fit = (txt, w, size) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(size); const s = pdfText(txt); if (doc.getTextWidth(s) <= w) return s; let t = s; while (t.length > 1 && doc.getTextWidth(t + '...') > w) t = t.slice(0, -1); return t.trimEnd() + '...'; };
  k.room = (h) => { if (k.y + h > H - 16) { doc.addPage(); k.y = 16; return true; } return false; };
  k.heading = (txt) => { k.room(18); k.y += 4; k.T(txt, M, k.y, { bold: true, size: 13, color: BLUE }); k.y += 2.5; doc.setDrawColor(...BLUE); doc.setLineWidth(0.5); doc.line(M, k.y, M + CW, k.y); k.y += 6; };
  k.para = (txt, size = 10, color = INK) => { for (const line of k.wrap(txt, CW, size)) { k.room(5); k.T(line, M, k.y, { size, color }); k.y += size * 0.45; } k.y += 1.5; };
  k.header = (title, sub) => {
    const c = club(), logo = c.logo || CLUB.logo;
    doc.setFillColor(...BLUE); doc.rect(0, 0, W, 30, 'F');
    if (imgType(logo)) { doc.setFillColor(255, 255, 255); doc.circle(M + 10, 15, 10, 'F'); try { doc.addImage(logo, imgType(logo), M + 1.5, 6.5, 17, 17); } catch (e) { /* no logo */ } }
    k.T(c.name || CLUB.name, M + 25, 14, { bold: true, size: 16, color: [255, 255, 255] });
    k.T(title, M + 25, 21, { size: 10, color: [220, 228, 255] });
    k.T('Exported ' + fmtDate(todayISO(), true), W - M, 21, { size: 9, color: [220, 228, 255], align: 'right' });
    k.y = 40;
    if (sub) { k.T(sub, M, k.y, { bold: true, size: 18 }); k.y += 8; }
  };
  k.footer = (label) => {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, H - 11, W - M, H - 11); k.T(label + '  ·  Confidential', M, H - 6.5, { size: 8, color: MUTED }); k.T(`Page ${i} of ${n}`, W - M, H - 6.5, { size: 8, color: MUTED, align: 'right' }); }
  };
  // summary boxes in one row: [label, value, sub, colour]
  k.cards = (list) => {
    k.room(22); const gap = 3, bw = (CW - gap * (list.length - 1)) / list.length;
    list.forEach(([l, v, sub, col], i) => { const x = M + i * (bw + gap); doc.setFillColor(244, 246, 251); doc.roundedRect(x, k.y, bw, 19, 2, 2, 'F'); k.T(l, x + 3, k.y + 5.5, { size: 8, color: MUTED, bold: true }); k.T(k.fit(v, bw - 6, 12), x + 3, k.y + 11.5, { size: 12, bold: true, color: col || INK }); if (sub) k.T(k.fit(sub, bw - 6, 7.5), x + 3, k.y + 16, { size: 7.5, color: MUTED }); });
    k.y += 25;
  };
  // table: cols [[label, width, 'r'?]], rows [[cells]] (a cell may be {t, bold, color}), foot rows drawn bold with a top line
  k.table = (cols, rows, foot = []) => {
    const head = () => { doc.setFillColor(...BLUE); doc.rect(M, k.y - 4.5, CW, 7, 'F'); let cx = M; cols.forEach(([l, w, a]) => { k.T(l, a === 'r' ? cx + w - 2 : cx + 2, k.y, { size: 8, bold: true, color: [255, 255, 255], align: a === 'r' ? 'right' : undefined }); cx += w; }); k.y += 7; };
    const line = (r, i, isFoot) => {
      const cells = r.map((c) => (c && typeof c === 'object' ? c : { t: c ?? '' }));
      const sub = cells.find((c) => c.sub)?.sub;
      const subLines = sub ? k.wrap(sub, cols[1][1] + (cols[2]?.[1] || 0) - 4, 7.5) : [];
      const h = 6.5 + subLines.length * 3.4;
      if (k.room(h + 1)) head();
      if (!isFoot && i % 2) { doc.setFillColor(246, 247, 251); doc.rect(M, k.y - 4.5, CW, h, 'F'); }
      let cx = M;
      cells.forEach((c, j) => { const [, w, a] = cols[j]; k.T(k.fit(c.t, w - 4, 8.5), a === 'r' ? cx + w - 2 : cx + 2, k.y, { size: 8.5, bold: c.bold || isFoot, color: c.color, align: a === 'r' ? 'right' : undefined }); cx += w; });
      subLines.forEach((ln, n) => k.T(ln, M + cols[0][1] + 2, k.y + 3.6 + n * 3.4, { size: 7.5, color: MUTED }));
      k.y += h;
    };
    k.room(14); head();
    rows.forEach((r, i) => line(r, i, false));
    if (foot.length) { doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(M, k.y - 4.5, M + CW, k.y - 4.5); foot.forEach((r) => line(r, 0, true)); }
    k.y += 4;
  };
  // donut with legend; list = [{id, amount}] like the app's charts (top 7 + Other)
  k.donut = (list, x, w, centre) => {
    const rows = pieRows(list), total = round2(sum(rows));
    if (!total) { k.T('Nothing to show for this period.', x, k.y + 4, { color: MUTED }); return 10; }
    const order = (id) => { const i = categories().findIndex((c) => c.id === id); return i < 0 ? 999 : i; };
    [...rows.filter((r) => r.id !== '_other')].sort((a, b) => order(a.id) - order(b.id)).forEach((r, i) => { r.pdfColor = PDF_SERIES[i % 8]; });
    rows.forEach((r) => { r.pdfColor ||= PDF_OTHER; });
    const R0 = Math.min(22, w / 4.4), cx = x + R0, cy = k.y + R0;
    let a0 = -Math.PI / 2;
    for (const r of rows) {
      const a1 = a0 + (r.amount / total) * 2 * Math.PI, steps = Math.max(2, Math.ceil((a1 - a0) / 0.05)), pts = [];
      for (let s = 0; s <= steps; s++) { const a = a0 + ((a1 - a0) * s) / steps; pts.push([cx + R0 * Math.cos(a), cy + R0 * Math.sin(a)]); }
      const rel = [[pts[0][0] - cx, pts[0][1] - cy], ...pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]), [cx - pts[pts.length - 1][0], cy - pts[pts.length - 1][1]]];
      doc.setFillColor(...hexRgb(r.pdfColor)); doc.lines(rel, cx, cy, [1, 1], 'F', true);
      if (rows.length > 1) { doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.6); doc.line(cx, cy, cx + R0 * Math.cos(a0), cy + R0 * Math.sin(a0)); }
      a0 = a1;
    }
    doc.setFillColor(255, 255, 255); doc.circle(cx, cy, R0 * 0.55, 'F');
    k.T(centre, cx, cy - 1, { size: 7, color: MUTED, align: 'center' }); k.T(k.fit(money(total, true), R0 * 1.05, 8.5), cx, cy + 3.5, { size: 8.5, bold: true, align: 'center' });
    // legend beside the chart, or under it when the space is narrow
    const below = w < 120, lx = below ? x : x + R0 * 2 + 5, lw = below ? w : w - (lx - x), ly0 = below ? k.y + R0 * 2 + 6 : k.y + 3;
    rows.forEach((r, i) => { const ly = ly0 + i * 5.4; doc.setFillColor(...hexRgb(r.pdfColor)); doc.roundedRect(lx, ly - 2.6, 3, 3, 0.6, 0.6, 'F'); k.T(k.fit(r.name, lw - 40, 8), lx + 5, ly, { size: 8 }); k.T(money(r.amount), lx + lw - 10, ly, { size: 8, align: 'right' }); k.T(pct(r.amount, total) + '%', lx + lw, ly, { size: 8, color: MUTED, align: 'right' }); });
    return below ? R0 * 2 + 6 + rows.length * 5.4 + 2 : Math.max(R0 * 2, rows.length * 5.4) + 4;
  };
  return k;
}
function reviewLine(m) {
  const s = reviewState(m);
  if (s.state === 'none') return 'Not sent to the club director for review.';
  if (s.state === 'waiting') return `Sent to the club director for review on ${fmtDate(s.p.review.at.slice(0, 10), true)}; not decided yet.`;
  const by = `${s.rv.byName || 'the club director'} on ${fmtDate(s.rv.at.slice(0, 10), true)}${s.rv.comment ? ` ("${s.rv.comment}")` : ''}`;
  if (s.state === 'approved') return 'Approved by ' + by + '.';
  if (s.state === 'edited') return `Approved by ${by}, but the budget was changed after approval.`;
  return 'Changes asked for by ' + by + '.';
}
function buildMonthPdf(doc, m) {
  const k = pdfKit(doc), list = inMonth(m).sort((a, b) => a.date.localeCompare(b.date)), p = plan(m), pl = planned(m), rc = received(m), sp = spent(m), prev = spent(addMonths(m, -1));
  k.header('Monthly finance report', monthLabel(m));
  k.cards([['Budget', pl ? money(pl) : '-', rc ? money(rc) + ' received' : ''], ['Spent', money(sp), pl ? pct(sp, pl) + '% of budget' : ''],
    [pl && sp > pl ? 'Over budget' : 'Under budget', pl ? money(Math.abs(pl - sp)) : '-', '', pl ? (sp > pl ? k.RED : k.GREEN) : null],
    ['Spent vs ' + monthName(addMonths(m, -1)), prev ? `${sp >= prev ? '+' : '-'}${money(Math.abs(sp - prev))}` : '-', prev ? money(prev) + ' last month' : '']]);
  k.para('Review: ' + reviewLine(m), 9, k.MUTED);
  if (p?.note) k.para('Note: ' + p.note, 9.5);
  k.heading(list.length ? 'Where the money went' : 'Budget by category');
  k.room(55); k.y += k.donut(list.length ? list : planItems(m), k.M, k.CW, list.length ? monthShort(m) : 'Budget');
  if (p && p.items.length) {
    k.heading('Budget breakdown');
    const paid = p.items.map(expenseFor);
    k.table([['Item', 78], ['Category', 44], ['Budget', 30, 'r'], ['Paid', 30, 'r']],
      p.items.map((i, n) => [i.label, cat(i.categoryId).name, money(i.amount), paid[n] ? money(paid[n].amount) : '-']),
      [['Total', '', money(pl), money(sum(paid.filter(Boolean)))],
        ...p.received.map((r) => [{ t: 'Received: ' + r.label, color: k.GREEN }, '', { t: '-' + money(r.amount), color: k.GREEN }, '']),
        ...(p.received.length ? [['Still needed', '', money(Math.max(pl - rc, 0)), '']] : [])]);
  }
  k.heading('Budget vs spent by category');
  const cr = categoryRows(planItems(m), list);
  k.table([['Category', 80], ['Budget', 34, 'r'], ['Spent', 34, 'r'], ['Difference', 34, 'r']],
    cr.map((r) => [r.name, r.planned ? money(r.planned) : '-', money(r.spent), { t: pdfText(diff(r.planned, r.spent)), color: r.spent > r.planned ? k.RED : null }]),
    [['Total', money(pl), money(sp), { t: pdfText(diff(pl, sp)), color: sp > pl ? k.RED : null }]]);
  k.para('+ means under budget, - means over budget.', 8, k.MUTED);
  k.heading(`Every expense (${list.length})`);
  if (!list.length) k.para('Nothing spent this month yet.', 10, k.MUTED);
  else k.table([['Date', 26], ['Item', 70], ['Category', 40], ['Paid via', 22], ['Amount', 24, 'r']],
    list.map((t) => [fmtDate(t.date), { t: t.note || cat(t.categoryId).name, sub: t.details }, cat(t.categoryId).name, t.method || '', money(t.amount)]),
    [['Total', '', '', '', money(sp)]]);
  k.footer(`${club().name} finance report · ${monthLabel(m)}`);
}
function buildYearPdf(doc, y) {
  const k = pdfKit(doc), months = yearMonths(y), list = inYear(y);
  const pl = round2(sum(months, planned)), sp = round2(sum(list)), rc = round2(sum(months, received));
  const top = [...months].sort((a, b) => planned(b) - planned(a))[0];
  k.header('Yearly finance report', y);
  k.cards([['Budget for the year', money(pl), `${months.filter((m) => planned(m)).length} months budgeted`], ['Spent', money(sp), pl ? pct(sp, pl) + '% of budget' : ''], ['Money received', money(rc)],
    ['Biggest budget month', top && planned(top) ? monthName(top) : '-', top && planned(top) ? money(planned(top)) : '']]);
  // bars: budget (light) and spent (dark, red when over) for each month
  k.heading('Budget and spending each month');
  k.room(62);
  const data = months.map((m) => ({ m, a: planned(m), s: spent(m) })), max = Math.max(...data.map((d) => Math.max(d.a, d.s))) || 1;
  const ph = 42, base = k.y + ph, colW = k.CW / 12, bw = Math.min(5, colW / 2 - 1);
  doc.setDrawColor(...k.LINE); doc.setLineWidth(0.2); [0, 0.5, 1].forEach((f) => doc.line(k.M, base - ph * f, k.M + k.CW, base - ph * f));
  k.T(money(max, true), k.M, k.y - 1, { size: 7, color: k.MUTED });
  data.forEach((d, i) => {
    const x = k.M + i * colW + colW / 2;
    if (d.a) { doc.setFillColor(...hexRgb('#9cc2ef')); const h = (d.a / max) * ph; doc.rect(x - bw - 0.4, base - h, bw, h, 'F'); }
    if (d.s) { doc.setFillColor(...(d.a && d.s > d.a ? k.RED : hexRgb(PDF_SERIES[0]))); const h = (d.s / max) * ph; doc.rect(x + 0.4, base - h, bw, h, 'F'); }
    k.T(monthShort(d.m).slice(0, 3), x, base + 4.5, { size: 7.5, color: k.MUTED, align: 'center' });
  });
  k.y = base + 10;
  const key = (x, col, l) => { doc.setFillColor(...col); doc.rect(x, k.y - 2.6, 3, 3, 'F'); k.T(l, x + 4.5, k.y, { size: 8, color: k.MUTED }); };
  key(k.M, hexRgb('#9cc2ef'), 'Budget'); key(k.M + 25, hexRgb(PDF_SERIES[0]), 'Spent'); key(k.M + 48, k.RED, 'Spent more than budget');
  k.y += 6;
  k.heading('By category');
  k.room(100);
  const half = (k.CW - 8) / 2, top0 = k.y;
  k.T('Budget', k.M, k.y, { bold: true, size: 9 }); k.T('Spent', k.M + half + 8, k.y, { bold: true, size: 9 }); k.y += 4;
  const h1 = k.donut(months.flatMap(planItems), k.M, half, y), y1 = k.y; k.y = top0 + 4;
  const h2 = k.donut(list, k.M + half + 8, half, y); k.y = y1 + Math.max(h1, h2) - 0;
  k.heading('Month by month');
  k.table([['Month', 42], ['Budget', 35, 'r'], ['Received', 35, 'r'], ['Spent', 35, 'r'], ['Difference', 35, 'r']],
    months.map((m) => { const a = planned(m), s = spent(m); return [monthName(m), a ? money(a) : '-', received(m) ? money(received(m)) : '-', money(s), { t: a || s ? pdfText(diff(a, s)) : '-', color: s > a ? k.RED : null }]; }),
    [['Total', money(pl), money(rc), money(sp), { t: pdfText(diff(pl, sp)), color: sp > pl ? k.RED : null }]]);
  k.heading('Budget vs spent by category');
  const cr = categoryRows(months.flatMap(planItems), list);
  k.table([['Category', 80], ['Budget', 34, 'r'], ['Spent', 34, 'r'], ['Difference', 34, 'r']],
    cr.map((r) => [r.name, r.planned ? money(r.planned) : '-', money(r.spent), { t: pdfText(diff(r.planned, r.spent)), color: r.spent > r.planned ? k.RED : null }]),
    [['Total', money(pl), money(sp), { t: pdfText(diff(pl, sp)), color: sp > pl ? k.RED : null }]]);
  k.para('+ means under budget, - means over budget. Every expense for one month is in that month\'s PDF.', 8, k.MUTED);
  k.footer(`${club().name} finance report · ${y}`);
}
async function exportFinancePdf() {
  if (!canFinanceView()) return;
  const year = ui.reportMode === 'year', label = year ? ui.month.slice(0, 4) : monthLabel(ui.month);
  let blob;
  try { await loadPdfLib(); const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }); year ? buildYearPdf(doc, label) : buildMonthPdf(doc, ui.month); blob = doc.output('blob'); }
  catch (e) { console.error(e); return toast('Could not make the PDF. ' + (navigator.onLine ? '' : 'Open the app once with internet, then try again.')); }
  const name = `${club().name} - finance report - ${label}.pdf`.replace(/[\\/:*?"<>|]/g, '');
  if (await shareOrSave(blob, name)) return;
  ui.pdf = { blob, name };
  openModal(`<h2>PDF ready</h2><p class="muted small">${esc(name)}</p><div class="actions"><span class="grow"></span><button class="btn" data-act="modal-close">Close</button><button class="btn primary" data-act="pdf-share">${icon('download')} Share or save</button></div>`);
}

/* ---------------- delete a month's budget ---------------- */
function planDeleteModal() {
  const m = ui.month, p = plan(m); if (!p || !canFinanceEdit()) return;
  const n = inMonth(m).length, s = reviewState(m);
  openModal(`<h2>Delete the ${esc(monthLabel(m))} budget?</h2>
    <p class="muted small">${p.items.length} item${p.items.length === 1 ? '' : 's'} · ${money(planned(m))}${p.received.length ? ` · ${p.received.length} money received` : ''}${s.state !== 'none' ? ' · its review by the club director is deleted too' : ''}</p>
    <form data-form="plan-delete">
      <div class="radio-list"><label><input type="radio" name="what" value="plan" checked><span><b>Delete the budget only</b><br><span class="muted small">${n ? `Keeps the ${n} expense${n === 1 ? '' : 's'} recorded under Spent for ${esc(monthName(m))}.` : 'Nothing has been spent this month.'}</span></span></label>
      ${n ? `<label><input type="radio" name="what" value="both"><span><b>Delete the budget and everything spent in ${esc(monthName(m))}</b><br><span class="muted small">Also deletes the ${n} expense${n === 1 ? '' : 's'} (${money(spent(m))}).</span></span></label>` : ''}</div>
      <p class="small">This cannot be undone. If you might need it later, export the month's report as a PDF or CSV first (Finances → Reports).</p>
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn danger">Delete</button></div></form>`);
}
Object.assign(ACTIONS, { 'plan-delete': () => planDeleteModal() });
Object.assign(FORMS, {
  async 'plan-delete'(f, fd) {
    const m = ui.month, p = plan(m); if (!p || !canFinanceEdit()) return;
    const both = fd.get('what') === 'both', ex = both ? inMonth(m) : [];
    for (const t of ex) await R.remove(t.id);
    if (reviewOf(m)) await R.remove('review-' + m);
    await R.remove(p.id);
    closeModal(); render(); toast(both ? `${monthLabel(m)} budget and ${ex.length} expense${ex.length === 1 ? '' : 's'} deleted` : `${monthLabel(m)} budget deleted`);
  },
});
