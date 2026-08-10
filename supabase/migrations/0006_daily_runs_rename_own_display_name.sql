-- Leaderboard rename, retroactive part.
--
-- Players can already update their own players.display_name (policy players_update_own in
-- 0001), which future submissions copy from. But the leaderboard views display the snapshot
-- on daily_runs.display_name, so without this migration a rename only shows up from the next
-- submission onward and rows already on the board keep the old pseudonym.
--
-- This grants the narrowest possible retro-update: authenticated users may update ONLY the
-- display_name column, ONLY on their own runs, and only to a sanely-sized value. Everything
-- else about daily_runs stays service-role-only.

-- Supabase's default privileges grant broad table rights to client roles; RLS (no update
-- policy) is all that has been blocking client updates so far. Once we add a policy below,
-- the table grant becomes load-bearing: revoke the broad one first, then allow ONLY the
-- display_name column. Without this order a player could PATCH score_ms on their own rows.
revoke update on public.daily_runs from anon, authenticated;
grant update (display_name) on public.daily_runs to authenticated;

drop policy if exists "daily_runs_update_own_display_name" on public.daily_runs;
create policy "daily_runs_update_own_display_name"
on public.daily_runs
for update
to authenticated
using (
  exists (
    select 1 from public.players p
    where p.id = daily_runs.player_id and p.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.players p
    where p.id = daily_runs.player_id and p.user_id = auth.uid()
  )
  and char_length(daily_runs.display_name) between 2 and 40
);
