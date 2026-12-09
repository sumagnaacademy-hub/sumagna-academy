// Sumagna Academy: staff accounts with a username + 6-digit PIN.
// Only a signed-in admin can call this: the code below checks the caller's sign-in and admin role itself.
// It creates accounts and resets PINs using Supabase's admin API, so staff never need an email address.
// Turn "Verify JWT" OFF for this function in Supabase (the platform check can't read the new sign-in keys).
// Setup: SETUP-SUPABASE.md, step 8.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ROLES = ['coach', 'td', 'admin'];

const cleanUsername = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .trim().replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '').slice(0, 30);
// 6 digits, and not something anyone would guess first (000000, 123456, 654321…).
function pinProblem(pin: string) {
  if (!/^\d{6}$/.test(pin || '')) return 'The PIN must be exactly 6 digits.';
  if (/^(\d)\1{5}$/.test(pin)) return 'The PIN cannot be the same digit six times.';
  const up = '0123456789012345', down = '9876543210987654';
  if (up.includes(pin) || down.includes(pin)) return 'The PIN cannot be a run of digits like 123456.';
  return '';
}
function serviceKey(env: { get(k: string): string | undefined }) {
  const legacy = env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try { return Object.values(JSON.parse(env.get('SUPABASE_SECRET_KEYS') || '{}'))[0] as string; } catch { return ''; }
}

async function handle(req: Request, env: { get(k: string): string | undefined } = Deno.env, makeAdmin = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const db = makeAdmin(env.get('SUPABASE_URL') || '', serviceKey(env));

  // Who is calling, and are they an admin?
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = await db.auth.getUser(token);
  if (!who?.user) return json({ error: 'Please sign in again.' }, 401);
  const { data: me } = await db.from('profiles').select('role').eq('id', who.user.id).maybeSingle();
  if (me?.role !== 'admin') return json({ error: 'Only the admin can manage staff accounts.' }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }

  if (body.action === 'create') {
    const first = String(body.firstName || '').trim().slice(0, 40), last = String(body.lastName || '').trim().slice(0, 40);
    const username = cleanUsername(body.username || `${first}.${last}`);
    const role = String(body.role || '');
    if (!first || !last) return json({ error: 'Enter the first and last name.' }, 400);
    if (username.length < 3) return json({ error: 'The username needs at least 3 letters or numbers.' }, 400);
    if (!ROLES.includes(role)) return json({ error: 'Choose a role.' }, 400);
    const bad = pinProblem(String(body.pin || ''));
    if (bad) return json({ error: bad }, 400);
    const { data: taken } = await db.from('profiles').select('id').ilike('username', username).maybeSingle();
    if (taken) return json({ error: `The username "${username}" is already used. Try another.` }, 409);
    // The app builds the sign-in address as  base+username@domain  from staffEmailBase in config.js.
    const email = String(body.email || '').trim().toLowerCase();
    const m = email.match(/^([^@+\s]+)\+([a-z0-9.]+)@([a-z0-9.-]+\.[a-z]{2,})$/);
    if (!m || m[2] !== username) return json({ error: 'Set staffEmailBase in config.js to an email address you own (e.g. you@gmail.com).' }, 400);
    const name = `${first} ${last}`;
    const { data: made, error } = await db.auth.admin.createUser({
      email, password: String(body.pin), email_confirm: true,
      user_metadata: { name, first_name: first, last_name: last, username },
    });
    if (error || !made?.user) {
      const msg = error?.message || '';
      if (/already|registered|exists/i.test(msg)) return json({ error: `The username "${username}" is already used. Try another.` }, 409);
      if (/invalid|not authorized/i.test(msg)) return json({ error: `Supabase refused the address ${email}. Use a real email you own for staffEmailBase in config.js (e.g. a Gmail address).` }, 400);
      return json({ error: msg || 'Could not create the account.' }, 400);
    }
    const { error: e2 } = await db.from('profiles').upsert({ id: made.user.id, email: made.user.email, name, username, role }, { onConflict: 'id' });
    if (e2) return json({ error: e2.message }, 500);
    return json({ id: made.user.id, username, name, role });
  }

  if (body.action === 'reset-pin') {
    const bad = pinProblem(String(body.pin || ''));
    if (bad) return json({ error: bad }, 400);
    if (!body.userId) return json({ error: 'Choose a staff member.' }, 400);
    const { error } = await db.auth.admin.updateUserById(String(body.userId), { password: String(body.pin) });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: 'Unknown action' }, 400);
}

Deno.serve((req) => handle(req));
