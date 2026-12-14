-- Disposable test database only, after migrations. No real users or services.
-- The test transaction is rolled back, including its synthetic accounts.
begin;
insert into auth.users (id) values
 ('00000000-0000-4000-a000-000000000001'), ('00000000-0000-4000-a000-000000000002');
insert into public.players (id, user_id)
 values ('00000000-0000-4000-a000-000000000011','00000000-0000-4000-a000-000000000001');
insert into public.saves (player_id, game_key, slot, data) values
 ('00000000-0000-4000-a000-000000000011','sudoku','main','{"puzzle":"legacy"}'),
 ('00000000-0000-4000-a000-000000000011','sudoku','stats','{"completed":24}'),
 ('00000000-0000-4000-a000-000000000011','sudoku','pending_daily_submissions','{"guest":"private"}');
insert into public.daily_runs (player_id, utc_date, raw_time_ms, score_ms, ranked_submission) values
 ('00000000-0000-4000-a000-000000000011', '2026-01-01', 7000, 9000, true),
 ('00000000-0000-4000-a000-000000000011', '2026-01-01', 4000, 4000, false);

set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000001';
do $$
declare
  account jsonb := public.sudoku_v2_snapshot();
  saved jsonb;
begin
  assert account -> 'legacy' = '{"main":{"puzzle":"legacy"},"stats":{"completed":24}}'::jsonb;
  assert jsonb_array_length(account -> 'daily') = 1;
  assert account #>> '{daily,0,raw_time_ms}' = '7000';
  assert not has_table_privilege(current_user, 'public.sudoku_account_saves', 'insert,update,select');
  assert not has_function_privilege('anon', 'public.sudoku_v2_snapshot()', 'execute');
  assert not has_function_privilege('anon', 'public.sudoku_v2_cas(text,bigint,jsonb)', 'execute');
  saved := public.sudoku_v2_cas('free:killer', 0, '{"head":"phone"}');
  assert saved ->> 'revision' = '1' and saved ->> 'applied' = 'true';
  assert public.sudoku_v2_cas('free:killer', 0, '{"head":"stale"}') ->> 'applied' = 'false';
  saved := public.sudoku_v2_cas('free:killer', 1, '{"head":"computer","backup":"phone"}');
  assert saved ->> 'revision' = '2' and saved ->> 'applied' = 'true';
  assert public.sudoku_v2_cas('free:killer', 1, '{"head":"stale"}') ->> 'applied' = 'false';
  assert public.sudoku_v2_snapshot() #> '{slots,free:killer,value}' = '{"head":"computer","backup":"phone"}'::jsonb;
  assert public.sudoku_v2_cas('daily:' || (account ->> 'today'), 0, '{"daily":true}') ->> 'applied' = 'true';
  begin
    perform public.sudoku_v2_cas('daily:2000-01-01', 0, '{}');
    raise exception 'Archive should not sync';
  exception when others then
    assert sqlerrm = 'Invalid Sudoku save';
  end;
  begin
    perform public.sudoku_v2_cas('legacy', 1, '{}');
    raise exception 'Baseline must be immutable';
  exception when others then
    assert sqlerrm = 'Invalid Sudoku save';
  end;
end $$;

reset role;
update public.saves set data = '{"completed":99}' where slot = 'stats'
  and player_id = '00000000-0000-4000-a000-000000000011';
set local role authenticated;
do $$ begin
  assert public.sudoku_v2_snapshot() #>> '{legacy,stats,completed}' = '24';
end $$;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000002';
do $$
declare
  account jsonb := public.sudoku_v2_snapshot();
begin
  assert account -> 'legacy' = '{}'::jsonb;
  assert account -> 'slots' = '{}'::jsonb;
  assert account -> 'daily' = '[]'::jsonb;
  assert public.sudoku_v2_cas('free:killer', 0, '{"head":"second player"}') ->> 'applied' = 'true';
end $$;
set local "request.jwt.claim.sub" = '00000000-0000-4000-a000-000000000001';
do $$ begin
  assert public.sudoku_v2_snapshot() #>> '{slots,free:killer,value,head}' = 'computer';
end $$;
rollback;
