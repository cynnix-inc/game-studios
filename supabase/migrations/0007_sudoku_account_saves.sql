-- The v1 upsert function still serves older clients. It cannot overwrite v2
-- documents. V2 client writes go through the revision-checked RPC only.
create table public.sudoku_account_saves (
  owner_id uuid not null references auth.users(id) on delete cascade,
  slot text not null,
  revision bigint not null check (revision > 0),
  value jsonb not null,
  primary key (owner_id, slot)
);
alter table public.sudoku_account_saves enable row level security;
revoke all on public.sudoku_account_saves from public, anon, authenticated;

create function public.sudoku_v2_snapshot()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id_ uuid := auth.uid();
  today_ text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
  legacy_player uuid;
  legacy jsonb;
  daily jsonb;
  slots jsonb;
begin
  if owner_id_ is null then raise exception 'Sign in first'; end if;
  select id into legacy_player from public.players where user_id = owner_id_;
  -- Freeze the verified v1 baseline once. A later v1 write cannot inflate
  -- totals or reintroduce an old main slot after a v2 win or replacement.
  if not exists (
    select from public.sudoku_account_saves where owner_id = owner_id_ and slot = 'legacy'
  ) then
    insert into public.sudoku_account_saves (owner_id, slot, revision, value)
      select owner_id_, 'legacy', 1, coalesce(jsonb_object_agg(slot, data), '{}'::jsonb)
      from public.saves where player_id = legacy_player and game_key = 'sudoku'
        and slot in ('main', 'stats')
      on conflict do nothing;
  end if;
  select value into legacy from public.sudoku_account_saves
    where owner_id = owner_id_ and slot = 'legacy';
  select coalesce(jsonb_agg(to_jsonb(r) order by r.utc_date), '[]'::jsonb)
    into daily from (
      select distinct on (utc_date) utc_date, raw_time_ms, score_ms, created_at,
        mistakes_count, hints_used_count
      from public.daily_runs
      where player_id = legacy_player and ranked_submission
      order by utc_date, created_at, id
    ) as r;
  select coalesce(jsonb_object_agg(slot, jsonb_build_object('revision', revision, 'value', value)), '{}'::jsonb)
    into slots from public.sudoku_account_saves
    where owner_id = owner_id_ and slot <> 'legacy'
      and (slot not like 'daily:%' or slot = 'daily:' || today_);
  return jsonb_build_object('owner', owner_id_, 'today', today_, 'legacy', legacy,
                            'daily', daily, 'slots', slots);
end;
$$;

create function public.sudoku_v2_cas(p_slot text, p_revision bigint, p_value jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id_ uuid := auth.uid();
  stored public.sudoku_account_saves%rowtype;
begin
  if owner_id_ is null then raise exception 'Sign in first'; end if;
  if p_slot is null or p_revision is null or p_revision < 0
     or p_slot not in ('free:classic', 'free:sudoku-x', 'free:killer', 'free:even-odd',
                       'free:windoku', 'daily:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
                       'progress', 'results', 'bests', 'stats')
     or p_value is null or jsonb_typeof(p_value) <> 'object'
     or octet_length(p_value::text) > 6291456 then
    raise exception 'Invalid Sudoku save';
  end if;

  -- Concurrent creators cannot both win. The UPDATE rechecks its WHERE
  -- predicate after waiting for the previous writer's row lock.
  if p_revision = 0 then
    insert into public.sudoku_account_saves (owner_id, slot, revision, value)
      values (owner_id_, p_slot, 1, p_value) on conflict do nothing
      returning * into stored;
  else
    update public.sudoku_account_saves set value = p_value, revision = revision + 1
      where owner_id = owner_id_ and slot = p_slot and revision = p_revision
      returning * into stored;
  end if;
  if stored.owner_id is null then
    return jsonb_build_object('owner', owner_id_, 'slot', p_slot, 'applied', false);
  end if;
  return jsonb_build_object('owner', owner_id_, 'slot', stored.slot, 'applied', true,
                            'revision', stored.revision, 'value', stored.value);
end;
$$;

revoke all on function public.sudoku_v2_snapshot() from public, anon;
revoke all on function public.sudoku_v2_cas(text,bigint,jsonb) from public, anon;
grant execute on function public.sudoku_v2_snapshot() to authenticated;
grant execute on function public.sudoku_v2_cas(text,bigint,jsonb) to authenticated;
