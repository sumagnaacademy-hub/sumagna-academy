// Sumagna Academy: push notifications.
// Runs on Supabase (Edge Functions). Called by:
//   • a Database Webhook whenever a record is added or changed  → new trialist, trialist signed,
//     new trial report, budget sent for review, director's decision, coach report sent / reviewed / sent back
//   • a daily Cron job with body {"daily": true}                → trials ending soon / waiting for a decision
// Every call must carry the header  x-webhook-secret: <WEBHOOK_SECRET>  (set in Supabase → Edge Functions → Secrets).
// Setup steps: SETUP-PUSH.md.

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

type Rec = { id: string; kind: string; data: Record<string, any>; deleted?: boolean; updated_by?: string | null };
type Event = { type?: string; table?: string; record?: Rec; old_record?: Rec | null; daily?: boolean };
type Message = { roles: string[]; users?: string[]; except?: string | null; title: string; body: string; tag: string; url: string };

const STAFF = ['admin', 'td', 'coach'];
const LEADS = ['admin', 'td'];
const RECS: Record<string, string> = { sign: 'Sign', extend: 'Extend trial', no: 'Not selected', unsure: 'Not sure yet' };

/* ---------- helpers ---------- */
const fmt = (d?: string, year = false) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
};
const monthLabel = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const money = (n: number, cur = 'GHS') => `${cur} ${Math.round(n).toLocaleString('en-GB')}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const ageOn = (dob?: string, on = new Date().toISOString().slice(0, 10)) => {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number), [Y, M, D] = on.split('-').map(Number);
  return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
};
const nameOf = (p: Record<string, any>) => String(p?.name || [p?.firstName, p?.lastName].filter(Boolean).join(' ') || 'A player').slice(0, 80);
const clip = (s: string, n = 180) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const isTrial = (s?: string) => s === 'trial' || s === 'extended';

/* ---------- who gets what (pure: tested without a database) ---------- */
function messagesFor(evt: Event, lookup: { person?: Record<string, any> | null; currency?: string }): Message[] {
  const r = evt.record, old = evt.old_record;
  if (!r || r.deleted) return [];
  const d = r.data || {}, od = old?.data || {};
  const actor = r.updated_by || null;
  const out: Message[] = [];

  if (r.kind === 'person') {
    const becameTrialist = d.trialStart && isTrial(d.status) && (evt.type === 'INSERT' || !(od.trialStart && isTrial(od.status)));
    if (becameTrialist) {
      const age = ageOn(d.dob);
      const bits = [age !== null ? `${age} yrs` : '', d.position, d.foot ? `${d.foot} foot` : '', d.region].filter(Boolean).join(', ');
      out.push({ roles: STAFF, except: actor, title: `New trialist: ${nameOf(d)}`,
        body: clip([bits, `Trial ${fmt(d.trialStart)} – ${d.trialEnd ? fmt(d.trialEnd, true) : 'open'}`, d.createdBy ? `added by ${d.createdBy}` : ''].filter(Boolean).join(' · ')),
        tag: `new-${r.id}`, url: `./#person-${r.id}` });
    }
    if (evt.type === 'UPDATE' && isTrial(od.status) && d.status === 'active') {
      out.push({ roles: STAFF, except: actor, title: `Signed: ${nameOf(d)}`, body: `${nameOf(d)} is now a Sumagna player${d.decision?.by ? ` (decided by ${d.decision.by})` : ''}.`, tag: `signed-${r.id}`, url: `./#person-${r.id}` });
    }
  }

  if (r.kind === 'report' && evt.type === 'INSERT') {
    const scores = Object.values(d.scores || {}).map(Number).filter((n) => n >= 1 && n <= 5);
    const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '';
    out.push({ roles: LEADS, except: actor, title: `New ${d.stage === 'trial' ? 'trial' : 'progress'} report: ${nameOf(lookup.person || {})}`,
      body: clip([d.authorName ? `by ${d.authorName}` : '', avg ? `average ${avg}/5` : '', RECS[d.recommendation] ? `recommends: ${RECS[d.recommendation]}` : ''].filter(Boolean).join(' · ') || 'Open the app to read it.'),
      tag: `rep-${r.id}`, url: `./#person-${d.personId}` });
  }

  if (r.kind === 'plan' && d.review?.at && d.review.at !== od.review?.at) {
    const total = (d.items || []).reduce((a: number, i: any) => a + (Number(i.amount) || 0), 0);
    out.push({ roles: ['td'], except: actor, title: `${monthLabel(d.month)} budget ready for your review`,
      body: clip([money(total, lookup.currency), d.review.by ? `sent by ${d.review.by}` : '', d.review.message ? `“${d.review.message}”` : ''].filter(Boolean).join(' · ')),
      tag: `review-${d.month}-${d.review.at}`, url: `./#budget-${d.month}` });
  }

  if (r.kind === 'review' && d.at && d.at !== od.at) {
    const ok = d.status === 'approved';
    out.push({ roles: ['admin'], except: actor, title: ok ? `${monthLabel(d.month)} budget approved` : `Changes requested: ${monthLabel(d.month)} budget`,
      body: clip(`${d.byName || 'Director'}${d.comment ? `: “${d.comment}”` : ''}`), tag: `decided-${d.month}-${d.at}`, url: `./#budget-${d.month}` });
  }
  if (r.kind === 'creport') {
    const was = od.status || 'draft', now = d.status || 'draft';
    const title = creportTitle(d);
    if (now === 'submitted' && was !== 'submitted') {
      out.push({ roles: LEADS, except: actor, title: `Coach report to read: ${title}`,
        body: clip([d.authorName ? `from ${d.authorName}` : '', fmt(d.date, true), d.team].filter(Boolean).join(' · ')), tag: `creport-${r.id}-${d.submittedAt || ''}`, url: `./#creport-${r.id}` });
    }
    if ((now === 'reviewed' || now === 'changes') && was !== now && d.authorId) {
      out.push({ roles: STAFF, users: [d.authorId], except: actor, title: now === 'reviewed' ? `Report read: ${title}` : `Changes asked: ${title}`,
        body: clip(`${d.review?.byName || 'Club director'}${d.review?.comment ? `: “${d.review.comment}”` : ''}`), tag: `creport-${now}-${r.id}-${d.review?.at || ''}`, url: `./#creport-${r.id}` });
    }
  }
  return out;
}
const CREPORT_NAMES: Record<string, string> = { match: 'Match report', training: 'Training report', programme: 'Training programme', period: 'End of period report' };
function creportTitle(d: Record<string, any>) {
  if (d.type === 'match') return clip(`${d.team ? d.team + ' ' : ''}v ${d.opponent || 'opponent'}${d.goalsFor !== '' && d.goalsFor != null && d.goalsAgainst !== '' && d.goalsAgainst != null ? ` ${d.goalsFor}–${d.goalsAgainst}` : ''}`, 80);
  if (d.type === 'programme') return clip(`${d.periodLabel || 'Training programme'}${d.team ? ' · ' + d.team : ''}`, 80);
  if (d.type === 'period') return clip(`${d.periodLabel || d.periodType || 'End of period'}${d.team ? ' · ' + d.team : ''}`, 80);
  return clip(`${CREPORT_NAMES[d.type] || 'Report'}${d.team ? ' · ' + d.team : ''} ${fmt(d.date)}`, 80);
}

function dailyMessage(trialists: Record<string, any>[], today: string): Message | null {
  const items = trialists
    .filter((p) => isTrial(p.status) && p.trialEnd && daysBetween(today, p.trialEnd) <= 1)
    .sort((a, b) => String(a.trialEnd).localeCompare(String(b.trialEnd)))
    .map((p) => { const left = daysBetween(today, p.trialEnd); return `${nameOf(p)} (${left < 0 ? `ended ${fmt(p.trialEnd)}, decision needed` : left === 0 ? 'last day today' : 'ends tomorrow'})`; });
  if (!items.length) return null;
  return { roles: LEADS, title: items.length === 1 ? 'Trial needs attention' : `${items.length} trials need attention`, body: clip(items.join(' · '), 230), tag: `daily-${today}`, url: './#scouting' };
}

/* ---------- sending ---------- */
function serviceKey() {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try { const all = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return Object.values(all)[0] as string; } catch { return ''; }
}

async function deliver(db: any, msgs: Message[], vapid: { subject: string; publicKey: string; privateKey: string }, send: typeof fetch = fetch) {
  let sent = 0, removed = 0;
  for (const m of msgs) {
    const { data: staff, error } = await db.from('profiles').select('id, role').in('role', m.roles);
    if (error) throw error;
    const ids = (staff || []).map((s: any) => s.id).filter((id: string) => id !== m.except && (!m.users || m.users.includes(id)));
    if (!ids.length) continue;
    const { data: subs, error: e2 } = await db.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').in('user_id', ids);
    if (e2) throw e2;
    const payload = JSON.stringify({ title: m.title, body: m.body, tag: m.tag, url: m.url });
    for (const s of subs || []) {
      try {
        const req = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
          { TTL: 60 * 60 * 24 * 3, urgency: 'normal', topic: m.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32), vapidDetails: vapid });
        const res = await send(req.endpoint, { method: req.method, headers: req.headers as HeadersInit, body: req.body as BodyInit });
        if (res.status === 404 || res.status === 410) { await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint); removed++; }
        else if (res.ok) sent++;
        else console.warn('push refused', res.status, await res.text().catch(() => ''));
      } catch (err) { console.warn('push failed', err); }
    }
  }
  return { sent, removed };
}

async function handle(req: Request, env = Deno.env, makeDb = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false } }), send: typeof fetch = fetch) {
  const secret = env.get('WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) return new Response('Not allowed', { status: 401 });
  const vapid = { subject: env.get('VAPID_SUBJECT') || 'mailto:admin@example.com', publicKey: env.get('VAPID_PUBLIC_KEY') || '', privateKey: env.get('VAPID_PRIVATE_KEY') || '' };
  if (!vapid.publicKey || !vapid.privateKey) return new Response('VAPID keys are not set', { status: 500 });
  const db = makeDb(env.get('SUPABASE_URL') || '', serviceKey());
  let evt: Event;
  try { evt = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }

  let msgs: Message[] = [];
  if (evt.daily) {
    const { data, error } = await db.from('records').select('data').eq('kind', 'person').eq('deleted', false);
    if (error) return new Response(error.message, { status: 500 });
    const m = dailyMessage((data || []).map((x: any) => x.data), new Date().toISOString().slice(0, 10));
    if (m) msgs = [m];
  } else if (evt.table === 'records' && evt.record) {
    let person = null, currency = 'GHS';
    if (evt.record.kind === 'report' && evt.record.data?.personId) {
      const { data } = await db.from('records').select('data').eq('id', evt.record.data.personId).maybeSingle();
      person = data?.data || null;
    }
    if (evt.record.kind === 'plan') {
      const { data } = await db.from('records').select('data').eq('id', 'settings').maybeSingle();
      currency = data?.data?.currency || 'GHS';
    }
    msgs = messagesFor(evt, { person, currency });
  }
  if (!msgs.length) return Response.json({ sent: 0 });
  const result = await deliver(db, msgs, vapid, send);
  return Response.json(result);
}

Deno.serve((req) => handle(req));
