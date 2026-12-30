-- Apps Kita update: profile photos, memories, wish list and notifications.
-- Run the whole file in Supabase -> SQL Editor. Safe to run more than once.

alter table public.profiles add column if not exists photo text
  check (photo is null or (photo like 'data:image/%' and char_length(photo) < 200000));
grant update (photo) on public.profiles to authenticated;

alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind in
  ('task','list','listitem','event','account','category','entry','note','memory','wish'));

-- "I'll buy this": the person who made the wish can never read these rows.
create table if not exists public.wish_claims (
  wish_id uuid primary key references public.items (id) on delete cascade,
  user_id uuid not null default auth.uid()
);
alter table public.wish_claims enable row level security;
revoke all on public.wish_claims from anon, authenticated;
grant select, insert, delete on public.wish_claims to authenticated;
drop policy if exists claims_read on public.wish_claims;
create policy claims_read on public.wish_claims for select to authenticated
  using (exists (select 1 from public.items i where i.id = wish_id and i.created_by <> auth.uid()));
drop policy if exists claims_add on public.wish_claims;
create policy claims_add on public.wish_claims for insert to authenticated
  with check (user_id = auth.uid() and exists
    (select 1 from public.items i where i.id = wish_id and i.kind = 'wish' and i.created_by <> auth.uid()));
drop policy if exists claims_remove on public.wish_claims;
create policy claims_remove on public.wish_claims for delete to authenticated
  using (user_id = auth.uid());

-- Memory photos: a private bucket. Each person uploads into a folder named
-- after their own user id; only the two partners can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('memories', 'memories', false, 3000000, array['image/jpeg'])
  on conflict (id) do nothing;
drop policy if exists memories_read on storage.objects;
create policy memories_read on storage.objects for select to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] in
    (select user_id::text from public.profiles where couple_id = public.my_couple()));
drop policy if exists memories_add on storage.objects;
create policy memories_add on storage.objects for insert to authenticated
  with check (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists memories_remove on storage.objects;
create policy memories_remove on storage.objects for delete to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] in
    (select user_id::text from public.profiles where couple_id = public.my_couple()));

-- Notifications: one row per phone.
create table if not exists public.push_subs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null,
  sub jsonb not null check (pg_column_size(sub) < 4000),
  lang text not null default 'en',
  primary key (user_id, endpoint)
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;
grant select, insert, delete on public.push_subs to authenticated;
drop policy if exists push_own on public.push_subs;
create policy push_own on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Only the "push" function (service role) can read these two.
create table if not exists public.push_keys (id int primary key, public_key text not null, private_key text not null);
create table if not exists public.push_log (day date primary key);
alter table public.push_keys enable row level security;
alter table public.push_log enable row level security;
revoke all on public.push_keys, public.push_log from anon, authenticated;
grant all on public.push_keys, public.push_log, public.push_subs to service_role;
grant select on public.couples, public.profiles, public.items to service_role;

do $$ begin
  alter publication supabase_realtime add table public.wish_claims;
exception when duplicate_object then null; end $$;

-- Daily reminders at 8:00 in Malaysia (00:00 UTC). Skipped where pg_cron is absent.
do $do$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('kita-reminders', '0 0 * * *', $job$
      select net.http_post(
        url := 'https://wudqimkxqsylvakiuwuz.supabase.co/functions/v1/push',
        headers := '{"Content-Type": "application/json", "apikey": "sb_publishable__BGdeh4R0ZJDhGAAX84fAg_c43DgV4v"}'::jsonb,
        body := '{"type": "daily"}'::jsonb)
    $job$);
  end if;
end $do$;
