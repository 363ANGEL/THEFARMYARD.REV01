-- wall-of-doom-6.sql: an admin cannot add a player once joining has closed (RAY ruling, 19 Dec: "2 NO").
-- Run once, after wall-of-doom-5.sql: node tools/db.mjs supabase/wall-of-doom-6.sql   One transaction, safe to re-run.
--
-- Replaces fy.admin_add_doom_wager_player from wall-of-doom-5.sql: the same rules, plus the member joining deadline
-- (fy.doom_wager.closes_at: Sunday 9 PM UK before the week, or Monday 9 PM if opened on its Monday).
-- Taking a player out (fy.admin_remove_doom_wager_player) is unchanged: still allowed until the wager's week ends.
-- Run this AFTER wall-of-doom-5.sql, never before: 5 defines the older, looser version of the add function.

begin;

create or replace function fy.admin_add_doom_wager_player(p_id uuid, p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; m fy.member; n int;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can take new players'; end if;
  if now() >= w.closes_at then raise exception 'joining has closed'; end if;
  select * into m from fy.member where id = p_member and league_id = leader.league_id;
  if m.id is null then raise exception 'unknown member'; end if;
  if exists (select 1 from fy.doom_wager_player where wager_id = w.id and member_id = m.id) then raise exception '% is already in', m.nickname; end if;
  select count(*) into n from fy.doom_wager_player where wager_id = w.id;
  if n >= 10 then raise exception 'the wager is full (10 players)'; end if;
  insert into fy.doom_wager_player (wager_id, member_id) values (w.id, m.id);
  insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'player added', null, m.nickname);
end $$;

revoke all on function fy.admin_add_doom_wager_player(uuid, uuid) from public, anon;
grant execute on function fy.admin_add_doom_wager_player(uuid, uuid) to authenticated;

commit;
