-- wall-of-doom-7.sql: an admin can add a player to the wager of the week that is running (RAY, 23 Dec).
-- Run once, after wall-of-doom-6.sql: node tools/db.mjs supabase/wall-of-doom-7.sql   One transaction, safe to re-run.
--
-- Replaces fy.admin_add_doom_wager_player from wall-of-doom-6.sql. That version stopped the admin at the member joining
-- deadline (fy.doom_wager.closes_at), so nobody could be added to the week in play. This one lets the admin add until the
-- wager's week ends (midnight Sunday UK), the same limit as taking a player out. Members still cannot join after closes_at.
-- Everything else is unchanged: admins only, open wagers only, up to 10 players, every add logged in fy.doom_wager_edit.
-- The member is not asked: adding someone puts them on the hook for the stake. Tell them.

begin;

create or replace function fy.admin_add_doom_wager_player(p_id uuid, p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; m fy.member; n int;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can take new players'; end if;
  if now() >= ((w.week_start + 7)::timestamp at time zone (fy._doom_cfg()->>'tz')) then raise exception 'that wager''s week is over'; end if;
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
