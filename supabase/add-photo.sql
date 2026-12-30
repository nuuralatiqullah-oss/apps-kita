-- Profile photos. Run once in Supabase -> SQL Editor if you set the database up earlier.
-- The picture is stored small, in the profile row, visible only to the two of you.
alter table public.profiles add column if not exists photo text
  check (photo is null or (photo like 'data:image/%' and char_length(photo) < 200000));
grant update (photo) on public.profiles to authenticated;
