insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c');

create function public.check_that(ok boolean, what text) returns void language plpgsql as
  $$ begin if ok is not true then raise exception 'FAILED: %', what; end if;
     raise notice 'ok: %', what; end $$;
-- Runs a statement that must be refused.
create function public.refused(q text, what text) returns void language plpgsql as
  $$ begin
       begin execute q; exception when others then raise notice 'ok: %', what; return; end;
       raise exception 'FAILED: %', what;
     end $$;

set role authenticated;

-- A creates a space and saves things alone
set test.uid = '00000000-0000-0000-0000-00000000000a';
select ensure_profile('A');
insert into items (couple_id, kind, data) values (my_couple(), 'task', '{"title":"a"}');
insert into answers (couple_id, day, body) values (my_couple(), '2026-01-01', 'from A');
select invite_code as code from couples \gset

-- B has their own data, then joins A
set test.uid = '00000000-0000-0000-0000-00000000000b';
select ensure_profile('B');
insert into items (couple_id, kind, data) values (my_couple(), 'task', '{"title":"b"}');
select check_that((select count(*) = 1 from items), 'B cannot see A before joining');
select join_couple(:'code');
select check_that((select count(*) = 2 from items), 'after joining, both tasks are shared');
select check_that((select count(*) = 2 from profiles), 'partners see each other');
select check_that((select count(*) = 0 from answers), 'A''s answer is hidden until B answers');
insert into answers (couple_id, day, body) values (my_couple(), '2026-01-01', 'from B');
select check_that((select count(*) = 2 from answers), 'answering reveals the partner''s answer');
update answers set body = 'B edited' where user_id = auth.uid() and day = '2026-01-01';
update answers set body = 'hacked' where user_id <> auth.uid();
select check_that((select body = 'from A' from answers where user_id <> auth.uid()), 'cannot edit partner''s answer');
update profiles set photo = 'data:image/jpeg;base64,AA' where user_id = auth.uid();
select check_that((select photo is not null from profiles where user_id = auth.uid()), 'can set own photo');
update profiles set photo = 'data:image/jpeg;base64,BB' where user_id <> auth.uid();
select check_that((select photo is null from profiles where user_id <> auth.uid()), 'cannot change partner''s photo');
select refused('update profiles set photo = ''https://example.com/x.png'' where user_id = auth.uid()', 'a photo cannot be a web address');
select refused('update profiles set couple_id = gen_random_uuid() where user_id = auth.uid()', 'cannot switch space by hand');

-- wishes: A's wish, B reserves it, A must not find out
set test.uid = '00000000-0000-0000-0000-00000000000a';
insert into items (couple_id, kind, data) values (my_couple(), 'wish', '{"title":"watch"}');
insert into storage.objects values ('memories', auth.uid() || '/a.jpg');
insert into push_subs (endpoint, sub) values ('e1', '{}');
select refused('insert into wish_claims (wish_id) select id from items where kind = ''wish''', 'cannot reserve your own wish');
set test.uid = '00000000-0000-0000-0000-00000000000b';
insert into wish_claims (wish_id) select id from items where kind = 'wish';
select check_that((select count(*) = 1 from wish_claims), 'partner can reserve a wish and see it');
select check_that((select count(*) = 1 from storage.objects), 'partner can open the other''s memory photo');
select check_that((select count(*) = 0 from push_subs), 'cannot see partner''s phone registration');
select refused('insert into storage.objects values (''memories'', ''00000000-0000-0000-0000-00000000000a/x.jpg'')', 'cannot upload into partner''s folder');
select refused('select * from push_keys', 'signing keys are not readable');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select check_that((select count(*) = 0 from wish_claims), 'the wish owner cannot see who reserved it');

-- C is a stranger
set test.uid = '00000000-0000-0000-0000-00000000000c';
select ensure_profile('C');
select check_that((select count(*) = 0 from items), 'stranger sees no items');
select check_that((select count(*) = 0 from answers), 'stranger sees no answers');
select check_that((select count(*) = 0 from storage.objects), 'stranger sees no photos');
select check_that((select count(*) = 0 from wish_claims), 'stranger sees no reservations');
select check_that((select count(*) = 1 from profiles), 'stranger sees only themselves');
select refused(format('select join_couple(%L)', :'code'), 'a third person cannot join');
select refused('select join_couple(''NOPE0000'')', 'a wrong code is refused');
select refused(format('insert into items (couple_id, kind, data) select couple_id, ''task'', ''{}'' from (values (%L::uuid)) v(couple_id)',
  '00000000-0000-0000-0000-000000000001'), 'cannot write into another space');
update items set data = '{"title":"hacked"}';
delete from items;
reset role;
select check_that((select count(*) = 3 from items where data->>'title' in ('a','b','watch')), 'stranger cannot change or delete items');
set role anon;
select refused('select * from items', 'signed-out visitors get nothing');
select refused('select ensure_profile(''x'')', 'signed-out visitors cannot create a space');
