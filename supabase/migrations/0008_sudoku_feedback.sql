-- Feedback on the game, from the players its owner picks: a picture of the screen with something
-- circled on it, what should change, and the answers that come back (src/ultimate/sendFeedback).
--
-- Nothing here is open to players. The tables have no policies and no grants, and every function
-- starts by checking a personal key. The key arrives in a private link and stays on that person's
-- device. Only its SHA-256 is kept, so neither this file nor the tables give anyone a way in.
-- The live and the test site share this database: each item says which one it came from.

create table public.sudoku_feedback_people (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  -- player: sends feedback and sees their own. owner: sees everyone's and picks who has it.
  -- desk: whoever works on the game. Reads everything, answers, and picks who has it.
  role text not null default 'player' check (role in ('player', 'owner', 'desk')),
  -- One for each private link made for them, so a link for a second device keeps the first one working.
  key_hashes bytea[] not null,
  created_at timestamptz not null default now(),
  opened_at timestamptz,
  removed_at timestamptz
);

create table public.sudoku_feedback (
  id bigint generated always as identity primary key,
  -- Made on the device, so sending again after a bad connection doesn't make a second one.
  ref uuid not null unique,
  person_id uuid not null references public.sudoku_feedback_people(id),
  site text not null check (site in ('live', 'test')),
  place text not null check (char_length(place) between 1 and 80),
  words text not null check (char_length(words) <= 2000),
  details jsonb not null check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 4000),
  picture bytea check (octet_length(picture) <= 1500000 and substring(picture from 1 for 3) = '\xffd8ff'),
  small bytea check (octet_length(small) <= 60000 and substring(small from 1 for 3) = '\xffd8ff'),
  -- What was circled: x, y, width and height on the picture.
  mark integer[] check (cardinality(mark) = 4 and array_position(mark, null) is null),
  -- new: to do. question and testing: waiting for the sender. good: waiting to go live.
  status text not null default 'new' check (status in ('new', 'question', 'testing', 'good', 'live', 'closed')),
  status_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (words <> '' or mark is not null)
);
create index sudoku_feedback_by_person on public.sudoku_feedback (person_id, created_at);

create table public.sudoku_feedback_replies (
  id bigint generated always as identity primary key,
  item_id bigint not null references public.sudoku_feedback(id) on delete cascade,
  -- The first five come from the desk, the last three from a player.
  kind text not null check (kind in ('question', 'testing', 'closed', 'live', 'note', 'good', 'not_yet', 'answer')),
  person_id uuid not null references public.sudoku_feedback_people(id),
  words text not null check (char_length(words) <= 2000),
  created_at timestamptz not null default now()
);
create index sudoku_feedback_replies_by_item on public.sudoku_feedback_replies (item_id, id);

alter table public.sudoku_feedback_people enable row level security;
alter table public.sudoku_feedback enable row level security;
alter table public.sudoku_feedback_replies enable row level security;
revoke all on public.sudoku_feedback_people, public.sudoku_feedback, public.sudoku_feedback_replies
  from public, anon, authenticated;

-- ---- Inside only ----

-- Whose key this is, when they have one of these roles. Everything below starts here.
create function public.sudoku_feedback_person(p_key text, p_roles text[])
returns public.sudoku_feedback_people
language plpgsql stable security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people%rowtype;
begin
  select * into person from public.sudoku_feedback_people
    where removed_at is null and role = any(p_roles)
      and sha256(convert_to(p_key, 'UTF8')) = any(key_hashes);
  -- PostgREST answers PTxyz with HTTP status xyz.
  if person.id is null then raise sqlstate 'PT403' using message = 'No access'; end if;
  return person;
end;
$$;

-- Pictures can show a player's name, so they go 30 days after their item is done. The words stay.
create function public.sudoku_feedback_tidy()
returns void
language sql security definer set search_path = ''
as $$
  update public.sudoku_feedback set picture = null, small = null
    where picture is not null and status in ('live', 'closed') and status_at < now() - interval '30 days';
$$;

create function public.sudoku_feedback_words(p_words text)
returns text
language sql immutable set search_path = ''
as $$
  select btrim(replace(replace(coalesce(p_words, ''), E'\r\n', E'\n'), E'\r', E'\n'), E' \n\t');
$$;

-- ---- For the players who have it ----

-- Asked when the game opens: is this key still good, and is there an answer to read? newest is one of those.
create function public.sudoku_feedback_hello(p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{player,owner}');
begin
  perform public.sudoku_feedback_tidy();
  update public.sudoku_feedback_people set opened_at = now() where id = person.id and opened_at is null;
  return (
    select jsonb_build_object(
      'name', person.name,
      'owner', person.role = 'owner',
      'unread', count(*) filter (where status in ('question', 'testing', 'closed') and status_at > seen_at),
      'newest', max(id) filter (where status in ('question', 'testing', 'closed') and status_at > seen_at),
      'waiting', count(*) filter (where status in ('question', 'testing')))
    from public.sudoku_feedback where person_id = person.id
  );
end;
$$;

-- p_picture: {"jpeg": base64, "small": base64, "mark": [x, y, width, height] or null}, or null when
-- the picture didn't work.
create function public.sudoku_feedback_send(
  p_key text, p_ref uuid, p_site text, p_place text, p_words text, p_details jsonb, p_picture jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{player,owner}');
  item_id_ bigint;
begin
  select id into item_id_ from public.sudoku_feedback where ref = p_ref and person_id = person.id;
  if item_id_ is null then
    if (select count(*) >= 40 from public.sudoku_feedback
        where person_id = person.id and created_at > now() - interval '1 day') then
      raise sqlstate 'PT429' using message = 'Too many today';
    end if;
    insert into public.sudoku_feedback (ref, person_id, site, place, words, details, picture, small, mark)
      values (
        p_ref, person.id, p_site, btrim(p_place), public.sudoku_feedback_words(p_words), p_details,
        decode(p_picture ->> 'jpeg', 'base64'), decode(p_picture ->> 'small', 'base64'),
        case when jsonb_typeof(p_picture -> 'mark') = 'array'
          then array(select value::integer from jsonb_array_elements_text(p_picture -> 'mark')) end
      )
      -- The same one, sent twice at the same moment.
      on conflict (ref) do nothing
      returning id into item_id_;
  end if;
  return jsonb_build_object('id', item_id_);
end;
$$;

-- Their own, newest first. Everyone's for the owner.
create function public.sudoku_feedback_list(p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{player,owner}');
begin
  return (
    select coalesce(jsonb_agg(row order by id desc), '[]'::jsonb) from (
      select i.id, jsonb_build_object(
        'id', i.id, 'status', i.status, 'status_at', i.status_at, 'created_at', i.created_at,
        'place', i.place, 'words', i.words, 'mine', i.person_id = person.id, 'by', p.name,
        'unread', i.person_id = person.id and i.status in ('question', 'testing', 'closed') and i.status_at > i.seen_at,
        'small', translate(encode(i.small, 'base64'), E'\n', '')) as row
      from public.sudoku_feedback i join public.sudoku_feedback_people p on p.id = i.person_id
      where person.role = 'owner' or i.person_id = person.id
      -- What's still open, and the last ones that are done.
      order by i.status in ('live', 'closed'), i.id desc limit 120
    ) as listed
  );
end;
$$;

-- One item with its picture and everything said about it. Opening your own one marks it as read.
create function public.sudoku_feedback_item(p_key text, p_id bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{player,owner,desk}');
  found_ jsonb;
begin
  select jsonb_build_object(
      'id', i.id, 'status', i.status, 'status_at', i.status_at, 'created_at', i.created_at, 'site', i.site,
      'place', i.place, 'words', i.words, 'mine', i.person_id = person.id, 'by', p.name,
      'picture', translate(encode(i.picture, 'base64'), E'\n', ''),
      'replies', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'kind', r.kind, 'words', r.words, 'created_at', r.created_at,
          'mine', r.person_id = person.id, 'by', q.name) order by r.id), '[]'::jsonb)
        from public.sudoku_feedback_replies r join public.sudoku_feedback_people q on q.id = r.person_id
        where r.item_id = i.id and (r.kind <> 'note' or person.role <> 'player')))
    into found_
    from public.sudoku_feedback i join public.sudoku_feedback_people p on p.id = i.person_id
    where i.id = p_id and (person.role <> 'player' or i.person_id = person.id);
  if found_ is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  update public.sudoku_feedback set seen_at = now() where id = p_id and person_id = person.id;
  return found_;
end;
$$;

-- Looks good, Not yet, or the answer to a question.
create function public.sudoku_feedback_reply(p_key text, p_id bigint, p_say text, p_words text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{player,owner}');
  words_ text := public.sudoku_feedback_words(p_words);
  status_ text;
begin
  select status into status_ from public.sudoku_feedback
    where id = p_id and (person.role = 'owner' or person_id = person.id) for update;
  if status_ is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  if p_say is null or p_say not in ('good', 'not_yet', 'answer')
     or status_ <> (case p_say when 'answer' then 'question' else 'testing' end) then
    raise sqlstate 'PT409' using message = 'Changed since it was opened';
  end if;
  if words_ = '' and p_say <> 'good' then raise sqlstate 'PT400' using message = 'Words are missing'; end if;
  insert into public.sudoku_feedback_replies (item_id, kind, person_id, words) values (p_id, p_say, person.id, words_);
  status_ := case p_say when 'good' then 'good' else 'new' end;
  update public.sudoku_feedback set status = status_, status_at = now() where id = p_id;
  return jsonb_build_object('status', status_);
end;
$$;

-- ---- Who has it ----

create function public.sudoku_feedback_people_list(p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'owner', p.role = 'owner', 'you', p.id = person.id, 'opened_at', p.opened_at,
      'sent', (select count(*) from public.sudoku_feedback i where i.person_id = p.id)) order by p.created_at, p.name), '[]'::jsonb)
    from public.sudoku_feedback_people p where p.removed_at is null and p.role <> 'desk'
  );
end;
$$;

-- A private link for somebody new (p_name), or one more for somebody who has it (p_person). The key
-- is in the answer this once: after that, only its SHA-256 is known.
create function public.sudoku_feedback_invite(p_key text, p_name text default null, p_person uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
  name_ text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  key_ text := replace(gen_random_uuid()::text, '-', '');
  hash_ bytea := sha256(convert_to(key_, 'UTF8'));
  given public.sudoku_feedback_people%rowtype;
begin
  if p_person is not null then
    -- The newest eight links keep working. An owner's link is theirs, or the desk's, to make.
    update public.sudoku_feedback_people set key_hashes = (array_prepend(hash_, key_hashes))[1:8]
      where id = p_person and removed_at is null and role <> 'desk'
        and (role = 'player' or id = person.id or person.role = 'desk')
      returning * into given;
    if given.id is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  else
    if char_length(name_) not between 1 and 40 then raise sqlstate 'PT400' using message = 'Give a name'; end if;
    -- One at a time, so two taps can't make the same person twice.
    perform pg_advisory_xact_lock(hashtext('sudoku_feedback_people'));
    if exists (select from public.sudoku_feedback_people where removed_at is null and lower(name) = lower(name_)) then
      raise sqlstate 'PT409' using message = 'That name is taken';
    end if;
    if (select count(*) >= 100 from public.sudoku_feedback_people where removed_at is null) then
      raise sqlstate 'PT429' using message = 'Too many people';
    end if;
    insert into public.sudoku_feedback_people (name, key_hashes) values (name_, array[hash_]) returning * into given;
  end if;
  return jsonb_build_object('id', given.id, 'name', given.name, 'key', key_);
end;
$$;

-- Their links stop working at once. What they sent stays.
create function public.sudoku_feedback_remove(p_key text, p_person uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
  removed uuid;
begin
  update public.sudoku_feedback_people set removed_at = now(), key_hashes = '{}'
    where id = p_person and removed_at is null and role = 'player'
    returning id into removed;
  if removed is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  return jsonb_build_object('id', removed);
end;
$$;

-- ---- For whoever works on the game ----

-- Everything that's open, with what was said, without the pictures (sudoku_feedback_item has those).
create function public.sudoku_feedback_desk(p_key text, p_done boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{desk}');
begin
  perform public.sudoku_feedback_tidy();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'site', i.site, 'status', i.status, 'status_at', i.status_at, 'created_at', i.created_at,
      'by', p.name, 'place', i.place, 'words', i.words, 'details', i.details, 'mark', i.mark,
      'pictured', i.picture is not null,
      'replies', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'kind', r.kind, 'words', r.words, 'created_at', r.created_at, 'by', q.name) order by r.id), '[]'::jsonb)
        from public.sudoku_feedback_replies r join public.sudoku_feedback_people q on q.id = r.person_id
        where r.item_id = i.id)) order by i.id), '[]'::jsonb)
    from public.sudoku_feedback i join public.sudoku_feedback_people p on p.id = i.person_id
    where p_done or i.status not in ('live', 'closed')
  );
end;
$$;

-- question, testing and closed show the sender a dot on the button. live and note don't.
create function public.sudoku_feedback_answer(p_key text, p_id bigint, p_say text, p_words text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{desk}');
  words_ text := public.sudoku_feedback_words(p_words);
  status_ text;
  by_ text;
begin
  if p_say is null or p_say not in ('question', 'testing', 'closed', 'live', 'note') then
    raise sqlstate 'PT400' using message = 'Say one of: question, testing, closed, live, note';
  end if;
  if words_ = '' and p_say <> 'live' then raise sqlstate 'PT400' using message = 'Words are missing'; end if;
  select i.status, p.name into status_, by_
    from public.sudoku_feedback i join public.sudoku_feedback_people p on p.id = i.person_id
    where i.id = p_id for update of i;
  if status_ is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  insert into public.sudoku_feedback_replies (item_id, kind, person_id, words) values (p_id, p_say, person.id, words_);
  if p_say <> 'note' then
    status_ := p_say;
    update public.sudoku_feedback set status = status_, status_at = now() where id = p_id;
  end if;
  return jsonb_build_object('status', status_, 'by', by_);
end;
$$;

-- The website asks without an account, whoever is signed in: the key says who it is.
revoke all on function
  public.sudoku_feedback_person(text, text[]), public.sudoku_feedback_tidy(), public.sudoku_feedback_words(text),
  public.sudoku_feedback_hello(text), public.sudoku_feedback_send(text, uuid, text, text, text, jsonb, jsonb),
  public.sudoku_feedback_list(text), public.sudoku_feedback_item(text, bigint),
  public.sudoku_feedback_reply(text, bigint, text, text), public.sudoku_feedback_people_list(text),
  public.sudoku_feedback_invite(text, text, uuid), public.sudoku_feedback_remove(text, uuid),
  public.sudoku_feedback_desk(text, boolean), public.sudoku_feedback_answer(text, bigint, text, text)
  from public, anon, authenticated;
grant execute on function
  public.sudoku_feedback_hello(text), public.sudoku_feedback_send(text, uuid, text, text, text, jsonb, jsonb),
  public.sudoku_feedback_list(text), public.sudoku_feedback_item(text, bigint),
  public.sudoku_feedback_reply(text, bigint, text, text), public.sudoku_feedback_people_list(text),
  public.sudoku_feedback_invite(text, text, uuid), public.sudoku_feedback_remove(text, uuid),
  public.sudoku_feedback_desk(text, boolean), public.sudoku_feedback_answer(text, bigint, text, text)
  to anon;
