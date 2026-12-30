-- Apps Kita: database schema. Run once in Supabase -> SQL Editor.
-- Each "couple" holds at most two people. Row level security keeps every
-- couple's data visible only to its two members.

create table public.couples (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  together_since date,
  created_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  couple_id uuid not null references public.couples (id),
  name text not null check (char_length(name) between 1 and 60),
  birthday date
);

-- Tasks, lists, events, money and notes all live here, told apart by "kind".
create table public.items (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  kind text not null check (kind in
    ('task','list','listitem','event','account','category','entry','note')),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 20000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index items_couple on public.items (couple_id);

create table public.answers (
  couple_id uuid not null references public.couples (id) on delete cascade,
  day date not null,
  user_id uuid not null default auth.uid(),
  body text not null check (char_length(body) between 1 and 2000),
  primary key (couple_id, day, user_id)
);

-- Helpers (security definer so policies do not recurse into themselves).
create function public.my_couple() returns uuid
language sql stable security definer set search_path = public as $$
  select couple_id from profiles where user_id = auth.uid()
$$;

create function public.i_answered(d date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from answers
    where couple_id = my_couple() and day = d and user_id = auth.uid())
$$;

-- Create my profile and private space on first sign-in.
create function public.ensure_profile(my_name text) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then return; end if;
  insert into couples default values returning id into c;
  insert into profiles (user_id, couple_id, name)
    values (auth.uid(), c, left(coalesce(nullif(trim(my_name), ''), 'Kita'), 60));
end $$;

-- Join my partner with their invite code. Anything I saved alone moves with me.
create function public.join_couple(code text) returns void
language plpgsql security definer set search_path = public as $$
declare target uuid; mine uuid;
begin
  select couple_id into mine from profiles where user_id = auth.uid();
  if mine is null then raise exception 'not signed in'; end if;
  select id into target from couples
    where invite_code = upper(trim(code)) for update;
  if target is null then raise exception 'bad_code'; end if;
  if target = mine then raise exception 'own_code'; end if;
  if (select count(*) from profiles where couple_id = mine) > 1 then
    raise exception 'already_paired'; end if;
  if (select count(*) from profiles where couple_id = target) >= 2 then
    raise exception 'full'; end if;
  update items set couple_id = target where couple_id = mine;
  insert into answers (couple_id, day, user_id, body)
    select target, day, user_id, body from answers where couple_id = mine
    on conflict do nothing;
  update profiles set couple_id = target where user_id = auth.uid();
  delete from couples where id = mine;
end $$;

revoke execute on function public.ensure_profile(text), public.join_couple(text)
  from public, anon;
grant execute on function public.ensure_profile(text), public.join_couple(text),
  public.my_couple(), public.i_answered(date) to authenticated;

alter table public.couples enable row level security;
alter table public.profiles enable row level security;
alter table public.items enable row level security;
alter table public.answers enable row level security;

revoke all on public.couples, public.profiles, public.items, public.answers
  from anon, authenticated;
grant select on public.couples, public.profiles to authenticated;
grant update (together_since) on public.couples to authenticated;
grant update (name, birthday) on public.profiles to authenticated;
grant select, insert, delete on public.items to authenticated;
grant update (data, deleted_at) on public.items to authenticated;
grant select, insert on public.answers to authenticated;
grant update (body) on public.answers to authenticated;

create policy couple_read on public.couples for select to authenticated
  using (id = public.my_couple());
create policy couple_edit on public.couples for update to authenticated
  using (id = public.my_couple());

create policy profile_read on public.profiles for select to authenticated
  using (couple_id = public.my_couple());
create policy profile_edit on public.profiles for update to authenticated
  using (user_id = auth.uid());

create policy items_all on public.items for all to authenticated
  using (couple_id = public.my_couple())
  with check (couple_id = public.my_couple());

-- My partner's answer stays hidden until I have answered the same day.
create policy answers_read on public.answers for select to authenticated
  using (couple_id = public.my_couple()
    and (user_id = auth.uid() or public.i_answered(day)));
create policy answers_add on public.answers for insert to authenticated
  with check (couple_id = public.my_couple() and user_id = auth.uid());
create policy answers_edit on public.answers for update to authenticated
  using (couple_id = public.my_couple() and user_id = auth.uid());

-- Live updates between the two phones.
alter publication supabase_realtime add table
  public.couples, public.profiles, public.items, public.answers;

-- Profile photos (also in add-photo.sql for databases set up earlier).
alter table public.profiles add column if not exists photo text
  check (photo is null or (photo like 'data:image/%' and char_length(photo) < 200000));
grant update (photo) on public.profiles to authenticated;
