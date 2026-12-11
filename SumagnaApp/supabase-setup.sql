-- Sumagna Academy app: database setup
-- Paste all of this into Supabase → SQL Editor → New query, then press Run. Safe to run again.
-- After your own account exists, make yourself admin with the one-line command in SETUP-SUPABASE.md (step 6).

-- 1. People who can sign in, and their role ----------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text,
  role text not null default 'pending'
    check (role in ('admin', 'td', 'coach', 'pending', 'disabled')),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists username text;
create unique index if not exists profiles_username on public.profiles (lower(username)) where username is not null;

-- Every new account starts as "pending" with no access. Nobody becomes admin automatically.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, username, role)
  values (new.id, new.email, left(coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), 60),
          nullif(left(new.raw_user_meta_data->>'username', 30), ''), 'pending')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'none');
$$;

alter table public.profiles enable row level security;
drop policy if exists "profiles: read" on public.profiles;
create policy "profiles: read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() in ('admin', 'td', 'coach'));
drop policy if exists "profiles: admin updates" on public.profiles;
create policy "profiles: admin updates" on public.profiles for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
drop policy if exists "profiles: own name" on public.profiles;  -- names are set by the admin only

-- Staff can only ever change their own name through the app; roles are admin-only (trigger below).
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- run by the project owner in the SQL Editor
  if new.id <> old.id then raise exception 'Profile id cannot change'; end if;
  if new.role <> old.role and public.my_role() <> 'admin' then raise exception 'Only the admin can change roles'; end if;
  if new.id = auth.uid() and new.role <> old.role then raise exception 'You cannot change your own role'; end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- 2. All app records (players, trialists, reports, budgets, expenses…) --------
create table if not exists public.records (
  id text primary key,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create index if not exists records_updated_at on public.records (updated_at);
create index if not exists records_updated_at_id on public.records (updated_at, id);

alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check
  check (kind in ('settings', 'category', 'plan', 'expense', 'person', 'photo', 'report', 'review', 'skilltest', 'gphoto', 'creport', 'rtemplate', 'album', 'video'));

create or replace function public.is_finance(k text)
returns boolean language sql immutable as $$ select k in ('expense', 'plan', 'category', 'review') $$;

-- Who may write each kind of record: finances and club settings → admin; budget reviews and coach report templates → club director or admin;
-- players, scouting and reports → all approved staff.
create or replace function public.can_write(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when k = 'review' or k = 'rtemplate' then public.my_role() in ('admin', 'td')
    when public.is_finance(k) or k = 'settings' then public.my_role() = 'admin'
    else public.my_role() in ('admin', 'td', 'coach') end;
$$;

-- Server-side rules that the app cannot get around:
--  * a record's type never changes
--  * report scores are whole numbers 1–5; report authorship comes from the signed-in account
--  * only a report's author, the club director or the admin can change or delete a report
--  * only the club director or the admin can delete players and trialists
--  * technical test results are Pass / Fail (with an optional number), and who recorded them comes from the signed-in account
--  * gallery pictures live in Storage (bucket "gallery"); the record holds a small preview and who added it
--  * coach reports: authorship comes from the signed-in account; once sent, only the club director or the admin
--    can change them (review, or send back for changes); coaches cannot review
create or replace function public.records_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.my_role();
  k text;
  v jsonb;
begin
  if tg_op = 'UPDATE' and new.kind <> old.kind then
    raise exception 'A record''s type cannot change';
  end if;

  if new.kind = 'report' then
    if jsonb_typeof(new.data->'scores') is distinct from 'object' and new.data ? 'scores' then
      raise exception 'Report scores must be a set of corner scores';
    end if;
    for k, v in select * from jsonb_each(coalesce(new.data->'scores', '{}'::jsonb)) loop
      if k not in ('tech', 'phys', 'psych', 'social') or jsonb_typeof(v) <> 'number'
         or (v #>> '{}')::numeric not in (1, 2, 3, 4, 5) then
        raise exception 'Report scores must be whole numbers from 1 to 5';
      end if;
    end loop;
    if tg_op = 'INSERT' then
      new.data := new.data
        || jsonb_build_object('authorId', auth.uid()::text,
                              'authorName', (select coalesce(name, email) from public.profiles where id = auth.uid()),
                              'authorRole', r);
    else
      if (old.data->>'authorId') is distinct from auth.uid()::text and r not in ('admin', 'td') then
        raise exception 'Only the author, the club director or the admin can change this report';
      end if;
      new.data := new.data || jsonb_build_object('authorId', old.data->'authorId', 'authorName', old.data->'authorName', 'authorRole', old.data->'authorRole');
    end if;
  end if;

  if new.kind = 'review' then  -- who reviewed a budget is taken from the signed-in account
    new.data := new.data || jsonb_build_object('byId', auth.uid()::text,
      'byName', (select coalesce(name, email) from public.profiles where id = auth.uid()), 'byRole', r);
  end if;

  if new.kind = 'skilltest' then
    if jsonb_typeof(new.data->'results') is distinct from 'object' and new.data ? 'results' then
      raise exception 'Test results must be a set of skills';
    end if;
    for k, v in select * from jsonb_each(coalesce(new.data->'results', '{}'::jsonb)) loop
      if k not in ('feet', 'thigh', 'instep', 'outstep', 'shoulder', 'head') or jsonb_typeof(v) <> 'object'
         or coalesce(v->>'r', '') not in ('pass', 'fail')
         or (v ? 'n' and (jsonb_typeof(v->'n') <> 'number' or (v->>'n')::numeric < 0 or (v->>'n')::numeric > 10000)) then
        raise exception 'Each test result must be Pass or Fail';
      end if;
    end loop;
    if tg_op = 'INSERT' then
      new.data := new.data || jsonb_build_object('byId', auth.uid()::text,
        'byName', (select coalesce(name, email) from public.profiles where id = auth.uid()));
    else
      new.data := new.data || jsonb_build_object('byId', old.data->'byId', 'byName', old.data->'byName');
    end if;
  end if;

  if new.kind = 'gphoto' then
    if new.data ? 'img' then raise exception 'Gallery pictures are stored in Storage, not in the record'; end if;
    if coalesce(new.data->>'path', '') !~ '^[A-Za-z0-9_-]{1,80}/[A-Za-z0-9_-]{1,80}\.jpg$' then
      raise exception 'Gallery picture path is not valid';
    end if;
    if length(coalesce(new.data->>'thumb', '')) > 80000 then raise exception 'Gallery preview is too large'; end if;
    if tg_op = 'INSERT' then
      new.data := new.data || jsonb_build_object('byId', auth.uid()::text,
        'byName', (select coalesce(name, email) from public.profiles where id = auth.uid()));
    else
      if (old.data->>'byId') is distinct from auth.uid()::text and r not in ('admin', 'td') then
        raise exception 'Only the person who added this picture, the club director or the admin can change it';
      end if;
      new.data := new.data || jsonb_build_object('byId', old.data->'byId', 'byName', old.data->'byName', 'path', old.data->'path');
    end if;
  end if;

  if new.kind in ('album', 'video') then
    if new.kind = 'video' and (coalesce(new.data->>'url', '') !~ '^https://[^\s<>"]+$' or length(new.data->>'url') > 600) then
      raise exception 'A video must be a web link starting with https://';
    end if;
    if tg_op = 'INSERT' then
      new.data := new.data || jsonb_build_object('byId', auth.uid()::text,
        'byName', (select coalesce(name, email) from public.profiles where id = auth.uid()));
    else
      if (old.data->>'byId') is distinct from auth.uid()::text and r not in ('admin', 'td') then
        raise exception 'Only the person who added this, the club director or the admin can change it';
      end if;
      new.data := new.data || jsonb_build_object('byId', old.data->'byId', 'byName', old.data->'byName');
    end if;
  end if;

  if new.kind = 'creport' then
    if coalesce(new.data->>'status', 'draft') not in ('draft', 'submitted', 'reviewed', 'changes') then
      raise exception 'Unknown report status';
    end if;
    if tg_op = 'INSERT' then
      if r not in ('admin', 'td') and coalesce(new.data->>'status', 'draft') not in ('draft', 'submitted') then
        raise exception 'Only the admin or club director can review reports';
      end if;
      new.data := (case when r in ('admin', 'td') then new.data else new.data - 'review' end)
        || jsonb_build_object('authorId', auth.uid()::text,
                              'authorName', (select coalesce(name, email) from public.profiles where id = auth.uid()),
                              'authorRole', r);
    else
      if (old.data->>'authorId') is distinct from auth.uid()::text and r not in ('admin', 'td') then
        raise exception 'Only the coach who wrote this report, the club director or the admin can change it';
      end if;
      if r not in ('admin', 'td') then
        if coalesce(old.data->>'status', 'draft') in ('submitted', 'reviewed') then
          raise exception 'This report has already been sent. Ask the admin or club director to send it back for changes.';
        end if;
        if coalesce(new.data->>'status', 'draft') not in ('draft', 'submitted')
           and coalesce(new.data->>'status', 'draft') is distinct from coalesce(old.data->>'status', 'draft') then
          raise exception 'Only the admin or club director can review reports';
        end if;
        new.data := (new.data - 'review') || case when old.data ? 'review' then jsonb_build_object('review', old.data->'review') else '{}'::jsonb end;
      elsif jsonb_typeof(new.data->'review') = 'object' and (new.data->'review') is distinct from (old.data->'review') then
        new.data := jsonb_set(new.data, '{review}', (new.data->'review') || jsonb_build_object('byId', auth.uid()::text,
          'byName', (select coalesce(name, email) from public.profiles where id = auth.uid()), 'byRole', r));
      end if;
      new.data := new.data || jsonb_build_object('authorId', old.data->'authorId', 'authorName', old.data->'authorName', 'authorRole', old.data->'authorRole');
    end if;
  end if;

  if tg_op = 'UPDATE' and new.deleted and not old.deleted and new.kind = 'person' and r not in ('admin', 'td') then
    raise exception 'Only the admin or club director can delete players';
  end if;

  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists records_stamp on public.records;
drop trigger if exists records_guard on public.records;
create trigger records_guard before insert or update on public.records
  for each row execute function public.records_guard();
drop function if exists public.records_stamp();

alter table public.records enable row level security;

-- Read: finances for admin + club director; coach reports for their author, the club director and the admin;
-- everything else for approved staff only.
drop policy if exists "records: read" on public.records;
create policy "records: read" on public.records for select to authenticated
  using (case when public.is_finance(kind) then public.my_role() in ('admin', 'td')
              when kind = 'creport' then public.my_role() in ('admin', 'td')
                or (public.my_role() = 'coach' and data->>'authorId' = auth.uid()::text)
              else public.my_role() in ('admin', 'td', 'coach') end);

-- Write: see can_write() above.
drop policy if exists "records: insert" on public.records;
create policy "records: insert" on public.records for insert to authenticated
  with check (public.can_write(kind));
drop policy if exists "records: update" on public.records;
create policy "records: update" on public.records for update to authenticated
  using (public.can_write(kind)) with check (public.can_write(kind));
-- No hard deletes: the app marks records as deleted so every phone hears about it.

-- Nobody who is not signed in can read or write anything.
revoke all on public.records from anon;
revoke all on public.profiles from anon;

-- 3. Phones that asked for push notifications --------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
-- Each person can only see, add, change or remove their own phones. Only the notify function reads them all.
drop policy if exists "push: own read" on public.push_subscriptions;
create policy "push: own read" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
drop policy if exists "push: own insert" on public.push_subscriptions;
create policy "push: own insert" on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid() and public.my_role() in ('admin', 'td', 'coach'));
drop policy if exists "push: own update" on public.push_subscriptions;
create policy "push: own update" on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "push: own delete" on public.push_subscriptions;
create policy "push: own delete" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon;

-- 3b. Player gallery pictures (Supabase Storage, private bucket) ----------------
-- Staff can see and add pictures; the person who added a picture, the club director or the admin can delete it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('gallery', 'gallery', false, 5242880, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];
drop policy if exists "gallery: staff read" on storage.objects;
create policy "gallery: staff read" on storage.objects for select to authenticated
  using (bucket_id = 'gallery' and public.my_role() in ('admin', 'td', 'coach'));
drop policy if exists "gallery: staff add" on storage.objects;
create policy "gallery: staff add" on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and public.my_role() in ('admin', 'td', 'coach'));
drop policy if exists "gallery: remove" on storage.objects;
create policy "gallery: remove" on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and (owner_id = auth.uid()::text or public.my_role() in ('admin', 'td')));

-- 4. Permissions for the app ------------------------------------------------
-- Newer Supabase projects don't automatically let signed-in users use tables made in the SQL Editor.
-- These grants allow it; the row-level rules above still decide exactly what each person can see and change.
grant usage on schema public to authenticated, service_role;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.records to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.profiles, public.records, public.push_subscriptions to service_role;
grant execute on function public.my_role(), public.is_finance(text), public.can_write(text) to authenticated, service_role;
