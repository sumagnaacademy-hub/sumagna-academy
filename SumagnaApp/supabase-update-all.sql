-- Sumagna Academy: ALL database updates since November (technical tests, gallery, coach reports, club memories).
-- Paste all of this into Supabase → SQL Editor → New query and click Run. Safe to run more than once.

-- Sumagna Academy: update for the player gallery, coach reports and report templates (December 2026)
-- Paste all of this into Supabase → SQL Editor → New query, then click Run. Safe to run more than once.
-- It also includes the technical-tests update, so it is fine if you never ran that one.

alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check
  check (kind in ('settings', 'category', 'plan', 'expense', 'person', 'photo', 'report', 'review', 'skilltest', 'gphoto', 'creport', 'rtemplate'));

create or replace function public.can_write(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when k = 'review' or k = 'rtemplate' then public.my_role() in ('admin', 'td')
    when public.is_finance(k) or k = 'settings' then public.my_role() = 'admin'
    else public.my_role() in ('admin', 'td', 'coach') end;
$$;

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

drop policy if exists "records: read" on public.records;
create policy "records: read" on public.records for select to authenticated
  using (case when public.is_finance(kind) then public.my_role() in ('admin', 'td')
              when kind = 'creport' then public.my_role() in ('admin', 'td')
                or (public.my_role() = 'coach' and data->>'authorId' = auth.uid()::text)
              else public.my_role() in ('admin', 'td', 'coach') end);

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


-- Sumagna Academy: club memories and video library (app version 18)
-- Run supabase-update-dec.sql first if you have not yet. Then paste all of this into Supabase → SQL Editor → New query, and click Run.
-- Safe to run more than once.

alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check
  check (kind in ('settings', 'category', 'plan', 'expense', 'person', 'photo', 'report', 'review', 'skilltest', 'gphoto', 'creport', 'rtemplate', 'album', 'video'));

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
