-- Sumagna Academy: update for technical tests (app version 13)
-- Paste all of this into Supabase → SQL Editor → New query, then click Run. Safe to run more than once.

alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check
  check (kind in ('settings', 'category', 'plan', 'expense', 'person', 'photo', 'report', 'review', 'skilltest'));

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

  if tg_op = 'UPDATE' and new.deleted and not old.deleted and new.kind = 'person' and r not in ('admin', 'td') then
    raise exception 'Only the admin or club director can delete players';
  end if;

  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
