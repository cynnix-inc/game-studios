-- Send feedback by email: somebody the owner adds with their address has the button wherever they are
-- signed in to the game with it. Private links (0008) stay, for players without an account.
--
-- Every function takes a key as before, or null from a player who is signed in. Then it goes by the
-- address of their account, and only when they have shown it's theirs.

alter table public.sudoku_feedback_people
  alter column key_hashes set default '{}',
  add column email text check (email = lower(email) and char_length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$');
create unique index sudoku_feedback_people_by_email on public.sudoku_feedback_people (email) where removed_at is null;

-- ---- Inside only ----

-- The address of whoever is signed in.
create function public.sudoku_feedback_email()
returns text
language sql stable security definer set search_path = ''
as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null;
$$;

-- Whose key or account this is, when they have one of these roles. Everything starts here.
create or replace function public.sudoku_feedback_person(p_key text, p_roles text[])
returns public.sudoku_feedback_people
language plpgsql stable security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people%rowtype;
begin
  if p_key is null then
    select * into person from public.sudoku_feedback_people
      where removed_at is null and role = any(p_roles) and email = public.sudoku_feedback_email();
  else
    select * into person from public.sudoku_feedback_people
      where removed_at is null and role = any(p_roles)
        and sha256(convert_to(p_key, 'UTF8')) = any(key_hashes);
  end if;
  -- PostgREST answers PTxyz with HTTP status xyz.
  if person.id is null then raise sqlstate 'PT403' using message = 'No access'; end if;
  return person;
end;
$$;

-- ---- For the players who have it ----

-- Asked when the game opens: do they have it, and is there an answer to read? newest is one of those.
-- first: nobody has opened the game with this before, so it can show them the button.
create or replace function public.sudoku_feedback_hello(p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people%rowtype;
begin
  -- Every signed-in player's game asks. Not being on the list is an ordinary answer to that.
  if p_key is null and auth.uid() is not null and not exists (
    select from public.sudoku_feedback_people where removed_at is null and email = public.sudoku_feedback_email()
  ) then
    return null;
  end if;
  person := public.sudoku_feedback_person(p_key, '{player,owner}');
  perform public.sudoku_feedback_tidy();
  update public.sudoku_feedback_people set opened_at = now() where id = person.id and opened_at is null;
  return (
    select jsonb_build_object(
      'name', person.name,
      'owner', person.role = 'owner',
      'first', person.opened_at is null,
      'unread', count(*) filter (where status in ('question', 'testing', 'closed') and status_at > seen_at),
      'newest', max(id) filter (where status in ('question', 'testing', 'closed') and status_at > seen_at),
      'waiting', count(*) filter (where status in ('question', 'testing')))
    from public.sudoku_feedback where person_id = person.id
  );
end;
$$;

-- ---- Who has it ----

create or replace function public.sudoku_feedback_people_list(p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'email', p.email, 'owner', p.role = 'owner', 'you', p.id = person.id, 'opened_at', p.opened_at,
      'sent', (select count(*) from public.sudoku_feedback i where i.person_id = p.id)) order by p.created_at, p.name), '[]'::jsonb)
    from public.sudoku_feedback_people p where p.removed_at is null and p.role <> 'desk'
  );
end;
$$;

-- For somebody new (p_name), or one more way in for somebody who has it (p_person). With p_email it's
-- their address. Without it's a private link, and its key is in the answer this once: after that,
-- only its SHA-256 is known.
drop function public.sudoku_feedback_invite(text, text, uuid);
create function public.sudoku_feedback_invite(p_key text, p_name text default null, p_person uuid default null, p_email text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
  name_ text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  email_ text := lower(btrim(p_email));
  key_ text := case when p_email is null then replace(gen_random_uuid()::text, '-', '') end;
  hashes_ bytea[] := case when key_ is null then '{}' else array[sha256(convert_to(key_, 'UTF8'))] end;
  given public.sudoku_feedback_people%rowtype;
begin
  if email_ !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(email_) > 254 then
    raise sqlstate 'PT400' using message = 'Give an email';
  end if;
  -- One at a time, so two taps can't make the same person twice.
  perform pg_advisory_xact_lock(hashtext('sudoku_feedback_people'));
  if exists (select from public.sudoku_feedback_people where removed_at is null and email = email_ and id is distinct from p_person) then
    raise sqlstate 'PT409' using message = 'That email is taken';
  end if;
  if p_person is not null then
    -- The newest eight links keep working. An owner's way in is theirs, or the desk's, to change.
    update public.sudoku_feedback_people set key_hashes = (hashes_ || key_hashes)[1:8], email = coalesce(email_, email)
      where id = p_person and removed_at is null and role <> 'desk'
        and (role = 'player' or id = person.id or person.role = 'desk')
      returning * into given;
    if given.id is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  else
    if char_length(name_) not between 1 and 40 then raise sqlstate 'PT400' using message = 'Give a name'; end if;
    if exists (select from public.sudoku_feedback_people where removed_at is null and lower(name) = lower(name_)) then
      raise sqlstate 'PT409' using message = 'That name is taken';
    end if;
    if (select count(*) >= 100 from public.sudoku_feedback_people where removed_at is null) then
      raise sqlstate 'PT429' using message = 'Too many people';
    end if;
    insert into public.sudoku_feedback_people (name, key_hashes, email) values (name_, hashes_, email_) returning * into given;
  end if;
  return jsonb_build_object('id', given.id, 'name', given.name, 'email', given.email, 'key', key_);
end;
$$;

-- Their links and their account stop working at once. What they sent stays, and their address goes.
create or replace function public.sudoku_feedback_remove(p_key text, p_person uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.sudoku_feedback_people := public.sudoku_feedback_person(p_key, '{owner,desk}');
  removed uuid;
begin
  update public.sudoku_feedback_people set removed_at = now(), key_hashes = '{}', email = null
    where id = p_person and removed_at is null and role = 'player'
    returning id into removed;
  if removed is null then raise sqlstate 'PT404' using message = 'Not found'; end if;
  return jsonb_build_object('id', removed);
end;
$$;

-- Players ask signed in, or with their key and no account. The desk only has a key.
revoke all on function public.sudoku_feedback_email(), public.sudoku_feedback_invite(text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.sudoku_feedback_invite(text, text, uuid, text) to anon;
grant execute on function
  public.sudoku_feedback_hello(text), public.sudoku_feedback_send(text, uuid, text, text, text, jsonb, jsonb),
  public.sudoku_feedback_list(text), public.sudoku_feedback_item(text, bigint),
  public.sudoku_feedback_reply(text, bigint, text, text), public.sudoku_feedback_people_list(text),
  public.sudoku_feedback_invite(text, text, uuid, text), public.sudoku_feedback_remove(text, uuid)
  to authenticated;
