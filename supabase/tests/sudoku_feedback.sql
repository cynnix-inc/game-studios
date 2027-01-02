-- Disposable test database only, after migrations. No real users or services.
-- The test transaction is rolled back, including its made-up people.
begin;
insert into public.sudoku_feedback_people (name, role, key_hashes, created_at) values
  ('Olive', 'owner', array[sha256('owner-key')], now() - interval '1 day'),
  ('Desk', 'desk', array[sha256('desk-key')], now() - interval '1 day');

-- From here on, only what the website can do.
set local role anon;
create function pg_temp.refused(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'allowed';
exception when others then return sqlstate;
end $$;

do $$
declare
  jpeg constant text := '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
  ref_ constant uuid := '00000000-0000-4000-a000-000000000001';
  picture constant jsonb := jsonb_build_object('jpeg', jpeg, 'small', jpeg, 'mark', '[10,20,30,40]'::jsonb);
  anna jsonb; ben jsonb; item bigint; other bigint; said jsonb;
begin
  -- The tables are shut, and so are the functions that are for inside only.
  assert pg_temp.refused('select from public.sudoku_feedback') = '42501';
  assert pg_temp.refused('select from public.sudoku_feedback_people') = '42501';
  assert pg_temp.refused('select from public.sudoku_feedback_replies') = '42501';
  assert pg_temp.refused($q$select public.sudoku_feedback_person('owner-key', '{owner}')$q$) = '42501';
  assert pg_temp.refused('select public.sudoku_feedback_tidy()') = '42501';

  -- No key, a wrong key, or a fingerprint instead of the key: no access.
  assert pg_temp.refused('select public.sudoku_feedback_hello(null)') = 'PT403';
  assert pg_temp.refused($q$select public.sudoku_feedback_hello('')$q$) = 'PT403';
  assert pg_temp.refused($q$select public.sudoku_feedback_hello('wrong')$q$) = 'PT403';
  assert pg_temp.refused(format('select public.sudoku_feedback_hello(%L)', encode(sha256('owner-key'), 'hex'))) = 'PT403';

  -- The owner picks who has it. Each of them gets a key of their own, shown once.
  assert public.sudoku_feedback_hello('owner-key') = '{"name":"Olive","owner":true,"first":true,"unread":0,"newest":null,"waiting":0}';
  assert public.sudoku_feedback_hello('owner-key') ->> 'first' = 'false';
  anna := public.sudoku_feedback_invite('owner-key', '  Anna   B ');
  ben := public.sudoku_feedback_invite('owner-key', 'Ben');
  assert anna ->> 'name' = 'Anna B' and anna ->> 'key' ~ '^[0-9a-f]{32}$' and anna ->> 'key' <> ben ->> 'key';
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', 'anna b')$q$) = 'PT409';
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', '   ')$q$) = 'PT400';
  assert pg_temp.refused(format('select public.sudoku_feedback_invite(%L, %L)', anna ->> 'key', 'Carl')) = 'PT403', 'Only the owner picks';
  assert pg_temp.refused(format('select public.sudoku_feedback_people_list(%L)', anna ->> 'key')) = 'PT403';
  assert pg_temp.refused(format('select public.sudoku_feedback_desk(%L)', anna ->> 'key')) = 'PT403';
  assert pg_temp.refused($q$select public.sudoku_feedback_desk('owner-key')$q$) = 'PT403';
  assert public.sudoku_feedback_people_list('owner-key') #>> '{1,opened_at}' is null;
  assert public.sudoku_feedback_hello(anna ->> 'key') ->> 'owner' = 'false';
  assert public.sudoku_feedback_people_list('owner-key') #>> '{1,opened_at}' is not null, 'The link was opened';

  -- A link for a second phone keeps the first one working.
  said := public.sudoku_feedback_invite('owner-key', null, (anna ->> 'id')::uuid);
  assert said ->> 'name' = 'Anna B' and said ->> 'key' <> anna ->> 'key';
  assert public.sudoku_feedback_hello(said ->> 'key') ->> 'name' = 'Anna B';
  assert public.sudoku_feedback_hello(anna ->> 'key') ->> 'name' = 'Anna B';

  -- Sending. The same one sent again is kept once.
  item := (public.sudoku_feedback_send(anna ->> 'key', ref_, 'test', 'Classic Sudoku', E' Bigger notes\r\nplease ', '{"screen":"412 x 892"}', picture) ->> 'id')::bigint;
  assert (public.sudoku_feedback_send(anna ->> 'key', ref_, 'test', 'Classic Sudoku', 'Again', '{}', null) ->> 'id')::bigint = item;
  assert jsonb_array_length(public.sudoku_feedback_list(anna ->> 'key')) = 1;
  assert public.sudoku_feedback_list(anna ->> 'key') #>> '{0,words}' = E'Bigger notes\nplease';
  assert public.sudoku_feedback_list(anna ->> 'key') #>> '{0,small}' = jpeg;
  other := (public.sudoku_feedback_send(ben ->> 'key', gen_random_uuid(), 'live', 'Home', 'Words only', '{}', null) ->> 'id')::bigint;
  -- Nothing circled and nothing said, no such site, or a picture that isn't one.
  assert pg_temp.refused(format('select public.sudoku_feedback_send(%L, gen_random_uuid(), %L, %L, %L, %L, %L)', anna ->> 'key', 'test', 'Home', ' ', '{}', picture - 'mark')) = '23514';
  assert pg_temp.refused(format('select public.sudoku_feedback_send(%L, gen_random_uuid(), %L, %L, %L, %L, null)', anna ->> 'key', 'else', 'Home', 'x', '{}')) = '23514';
  assert pg_temp.refused(format('select public.sudoku_feedback_send(%L, gen_random_uuid(), %L, %L, %L, %L, %L)', anna ->> 'key', 'test', 'Home', 'x', '{}', jsonb_build_object('jpeg', encode('<script>', 'base64')))) = '23514';
  assert pg_temp.refused(format('select public.sudoku_feedback_send(%L, gen_random_uuid(), %L, %L, %L, %L, null)', anna ->> 'key', 'test', 'Home', repeat('x', 2001), '{}')) = '23514';
  assert pg_temp.refused(format('select public.sudoku_feedback_send(%L, gen_random_uuid(), %L, %L, %L, %L, null)', 'desk-key', 'test', 'Home', 'x', '{}')) = 'PT403';

  -- Everyone sees their own. The owner sees everyone's.
  assert jsonb_array_length(public.sudoku_feedback_list(ben ->> 'key')) = 1;
  assert pg_temp.refused(format('select public.sudoku_feedback_item(%L, %s)', ben ->> 'key', item)) = 'PT404';
  assert pg_temp.refused(format('select public.sudoku_feedback_reply(%L, %s, %L, %L)', ben ->> 'key', item, 'good', '')) = 'PT404';
  assert jsonb_array_length(public.sudoku_feedback_list('owner-key')) = 2;
  assert public.sudoku_feedback_list('owner-key') #>> '{0,mine}' = 'false';
  said := public.sudoku_feedback_item('owner-key', item);
  assert said ->> 'by' = 'Anna B' and said ->> 'picture' = jpeg;

  -- The desk reads it all and answers. An answer is unread until its sender opens it.
  said := public.sudoku_feedback_desk('desk-key');
  assert jsonb_array_length(said) = 2 and said #>> '{0,details,screen}' = '412 x 892' and said #> '{0,mark}' = '[10,20,30,40]' and said #>> '{1,pictured}' = 'false';
  assert pg_temp.refused(format('select public.sudoku_feedback_answer(%L, %s, %L, %L)', 'owner-key', item, 'testing', 'x')) = 'PT403';
  assert pg_temp.refused(format('select public.sudoku_feedback_answer(%L, %s, %L, %L)', 'desk-key', item, 'testing', ' ')) = 'PT400';
  assert pg_temp.refused(format('select public.sudoku_feedback_answer(%L, %s, %L, %L)', 'desk-key', item, 'good', 'x')) = 'PT400';
  assert pg_temp.refused('select public.sudoku_feedback_answer(''desk-key'', 0, ''testing'', ''x'')') = 'PT404';
  assert public.sudoku_feedback_answer('desk-key', item, 'note', 'For us') ->> 'status' = 'new';
  assert jsonb_array_length(public.sudoku_feedback_item(anna ->> 'key', item) -> 'replies') = 0, 'A note stays with the owner and the desk';
  assert public.sudoku_feedback_answer('desk-key', item, 'question', 'On which screen?') = '{"status":"question","by":"Anna B"}';
end $$;

-- now() stands still inside a transaction, so what was seen is moved back to a minute ago.
reset role;
update public.sudoku_feedback set seen_at = seen_at - interval '1 minute';
set local role anon;
do $$
declare
  anna text; item bigint; people jsonb;
begin
  people := public.sudoku_feedback_people_list('owner-key');
  anna := public.sudoku_feedback_invite('owner-key', null, (people #>> '{1,id}')::uuid) ->> 'key';
  item := (public.sudoku_feedback_list(anna) #>> '{0,id}')::bigint;
  assert public.sudoku_feedback_hello(anna) = jsonb_build_object('name', 'Anna B', 'owner', false, 'first', false, 'unread', 1, 'newest', item, 'waiting', 1);
  assert public.sudoku_feedback_list(anna) #>> '{0,unread}' = 'true';
  perform public.sudoku_feedback_item('owner-key', item);
  assert public.sudoku_feedback_hello(anna) ->> 'unread' = '1', 'The owner looking at it doesn’t count';
  perform public.sudoku_feedback_item(anna, item);
  assert public.sudoku_feedback_hello(anna) = '{"name":"Anna B","owner":false,"first":false,"unread":0,"newest":null,"waiting":1}';

  -- Only what fits where the item stands, and words where they're needed.
  assert pg_temp.refused(format('select public.sudoku_feedback_reply(%L, %s, %L, %L)', anna, item, 'good', '')) = 'PT409';
  assert pg_temp.refused(format('select public.sudoku_feedback_reply(%L, %s, %L, %L)', anna, item, 'answer', ' ')) = 'PT400';
  assert pg_temp.refused(format('select public.sudoku_feedback_reply(%L, %s, %L, %L)', anna, item, 'testing', 'x')) = 'PT409';
  assert public.sudoku_feedback_reply(anna, item, 'answer', 'In the game') ->> 'status' = 'new';
  perform public.sudoku_feedback_answer('desk-key', item, 'testing', 'Try it now.');
  assert pg_temp.refused(format('select public.sudoku_feedback_reply(%L, %s, %L, %L)', anna, item, 'not_yet', '')) = 'PT400';
  assert public.sudoku_feedback_reply(anna, item, 'not_yet', 'Still small') ->> 'status' = 'new';
  perform public.sudoku_feedback_answer('desk-key', item, 'testing', 'And now?');
  assert public.sudoku_feedback_reply('owner-key', item, 'good', '') ->> 'status' = 'good', 'The owner can say it too';
  assert (select array_agg(r ->> 'kind') from jsonb_array_elements(public.sudoku_feedback_item(anna, item) -> 'replies') r)
    = '{question,answer,testing,not_yet,testing,good}';
  perform public.sudoku_feedback_answer('desk-key', item, 'live', '');
  assert jsonb_array_length(public.sudoku_feedback_desk('desk-key')) = 1 and jsonb_array_length(public.sudoku_feedback_desk('desk-key', true)) = 2;

  -- Taking it away stops every link at once and keeps what was sent. Nobody takes it from the owner.
  assert pg_temp.refused(format('select public.sudoku_feedback_remove(%L, %L)', 'owner-key', people #>> '{0,id}')) = 'PT404';
  perform public.sudoku_feedback_remove('owner-key', (people #>> '{1,id}')::uuid);
  assert pg_temp.refused(format('select public.sudoku_feedback_hello(%L)', anna)) = 'PT403';
  assert pg_temp.refused(format('select public.sudoku_feedback_invite(%L, null, %L)', 'owner-key', people #>> '{1,id}')) = 'PT404';
  assert jsonb_array_length(public.sudoku_feedback_list('owner-key')) = 2;
  assert jsonb_array_length(public.sudoku_feedback_people_list('owner-key')) = 2;
  assert public.sudoku_feedback_invite('desk-key', 'Anna B') ->> 'name' = 'Anna B', 'The name is free again, and the desk can add people';
  -- Only the desk makes a new link for an owner who lost theirs.
  assert public.sudoku_feedback_invite('desk-key', null, (people #>> '{0,id}')::uuid) ->> 'name' = 'Olive';
end $$;

-- By email: whoever is signed in with an address on the list has it, without a key.
reset role;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-a000-000000000021', 'Cleo@Example.invalid', now()),
  ('00000000-0000-4000-a000-000000000022', 'uma@example.invalid', null),
  ('00000000-0000-4000-a000-000000000023', 'olive@example.invalid', now());
set local role anon;
do $$
declare
  given jsonb;
begin
  given := public.sudoku_feedback_invite('owner-key', 'Cleo', null, ' CLEO@example.invalid ');
  assert given ->> 'email' = 'cleo@example.invalid' and given -> 'key' = 'null', 'There is no link to pass on';
  perform public.sudoku_feedback_invite('owner-key', 'Uma', null, 'uma@example.invalid');
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', 'Carl', null, 'cleo@Example.invalid')$q$) = 'PT409';
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', 'Cleo', null, 'other@example.invalid')$q$) = 'PT409';
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', 'Carl', null, 'carl')$q$) = 'PT400';
  assert pg_temp.refused($q$select public.sudoku_feedback_invite('owner-key', 'Carl', null, '')$q$) = 'PT400';
  assert pg_temp.refused('select public.sudoku_feedback_hello(null)') = 'PT403', 'Nobody is signed in';
  assert pg_temp.refused('select public.sudoku_feedback_email()') = '42501';
end $$;

set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000021';
do $$ begin
  assert public.sudoku_feedback_hello(null) = '{"name":"Cleo","owner":false,"first":true,"unread":0,"newest":null,"waiting":0}';
  assert public.sudoku_feedback_hello(null) ->> 'first' = 'false';
  perform public.sudoku_feedback_send(null, gen_random_uuid(), 'live', 'Home', 'By email', '{}', null);
  assert public.sudoku_feedback_list(null) #>> '{0,words}' = 'By email' and jsonb_array_length(public.sudoku_feedback_list(null)) = 1;
  assert pg_temp.refused('select public.sudoku_feedback_people_list(null)') = 'PT403', 'Only the owner picks';
  assert pg_temp.refused('select public.sudoku_feedback_desk(null)') = '42501';
  assert pg_temp.refused('select public.sudoku_feedback_email()') = '42501';
  -- A private link says who it is, whoever is signed in.
  assert public.sudoku_feedback_hello('owner-key') ->> 'name' = 'Olive';
  assert pg_temp.refused($q$select public.sudoku_feedback_hello('wrong')$q$) = 'PT403';
end $$;
-- An address nobody has shown to be theirs opens nothing. Neither does one that isn't on the list.
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000022';
do $$ begin
  assert public.sudoku_feedback_hello(null) is null;
  assert pg_temp.refused('select public.sudoku_feedback_list(null)') = 'PT403';
end $$;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000023';
do $$
declare
  olive uuid := (public.sudoku_feedback_people_list('owner-key') #>> '{0,id}')::uuid;
  cleo jsonb;
begin
  assert public.sudoku_feedback_hello(null) is null;
  -- The owner adds their own, and then doesn't need the link.
  perform public.sudoku_feedback_invite('owner-key', null, olive, 'olive@example.invalid');
  assert public.sudoku_feedback_hello(null) ->> 'owner' = 'true' and public.sudoku_feedback_hello('owner-key') ->> 'owner' = 'true';
  select value into cleo from jsonb_array_elements(public.sudoku_feedback_people_list(null)) where value ->> 'name' = 'Cleo';
  assert cleo ->> 'email' = 'cleo@example.invalid' and cleo ->> 'sent' = '1' and cleo ->> 'opened_at' is not null;
  assert pg_temp.refused(format('select public.sudoku_feedback_invite(null, null, %L, %L)', olive, 'cleo@example.invalid')) = 'PT409';
  -- One more way in for somebody who has it: a link, and then another address.
  assert public.sudoku_feedback_hello(public.sudoku_feedback_invite(null, null, (cleo ->> 'id')::uuid) ->> 'key') ->> 'name' = 'Cleo';
  perform public.sudoku_feedback_invite(null, null, (cleo ->> 'id')::uuid, 'cleo.new@example.invalid');
end $$;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000021';
do $$
declare
  cleo uuid;
begin
  assert public.sudoku_feedback_hello(null) is null, 'The address was changed';
  select (value ->> 'id')::uuid into cleo from jsonb_array_elements(public.sudoku_feedback_people_list('owner-key')) where value ->> 'name' = 'Cleo';
  perform public.sudoku_feedback_invite('owner-key', null, cleo, 'cleo@example.invalid');
  assert public.sudoku_feedback_hello(null) ->> 'name' = 'Cleo';
  perform public.sudoku_feedback_remove('owner-key', cleo);
  assert public.sudoku_feedback_hello(null) is null;
  assert pg_temp.refused('select public.sudoku_feedback_list(null)') = 'PT403';
  assert public.sudoku_feedback_invite('owner-key', 'Cleo', null, 'cleo@example.invalid') ->> 'id' <> cleo::text, 'The address is free again';
end $$;

-- Pictures go 30 days after an item is done. A day of 40 is the most.
reset role;
do $$ begin
  assert (select count(*) from public.sudoku_feedback where picture is not null) = 1;
  perform public.sudoku_feedback_hello('owner-key');
  assert (select count(*) from public.sudoku_feedback where picture is not null) = 1;
  update public.sudoku_feedback set status_at = now() - interval '31 days';
  perform public.sudoku_feedback_hello('owner-key');
  assert (select count(*) from public.sudoku_feedback where picture is not null or small is not null) = 0;
  for i in 1..40 loop
    perform public.sudoku_feedback_send('owner-key', gen_random_uuid(), 'test', 'Home', 'x', '{}', null);
  end loop;
  assert pg_temp.refused($q$select public.sudoku_feedback_send('owner-key', gen_random_uuid(), 'test', 'Home', 'x', '{}', null)$q$) = 'PT429';
end $$;
rollback;
