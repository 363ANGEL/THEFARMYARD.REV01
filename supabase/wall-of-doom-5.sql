-- WALL OF DOOM part 5: admin can add a member to, or take a member out of, an open Doom wager.
-- Run after wall-of-doom-4.sql:  node tools/db.mjs supabase/wall-of-doom-5.sql
-- Adding follows the same deadline as members (RAY 19 Dec: no adding after joining has closed), stops at 10 players and only works while the wager is open.
-- The opener cannot be removed (cancel the wager instead). Both changes are logged in fy.doom_wager_edit.
-- Safe to run twice.

begin;

create or replace function fy.admin_add_doom_wager_player(p_id uuid, p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; m fy.member; n int;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can be changed; fix a settled one in the IOU editor'; end if;
  if now() >= w.closes_at then raise exception 'joining has closed'; end if;
  select * into m from fy.member where id = p_member and league_id = leader.league_id;
  if m.id is null then raise exception 'no such member'; end if;
  if m.user_id is null then raise exception '% has not signed up yet, so cannot play', m.nickname; end if;
  if exists (select 1 from fy.doom_wager_player where wager_id = w.id and member_id = m.id) then return; end if;
  select count(*) into n from fy.doom_wager_player where wager_id = w.id;
  if n >= 10 then raise exception 'the wager is full (10 players)'; end if;
  insert into fy.doom_wager_player (wager_id, member_id) values (w.id, m.id);
  insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'player added', null, m.nickname);
end $$;

create or replace function fy.admin_remove_doom_wager_player(p_id uuid, p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; m fy.member;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can be changed; fix a settled one in the IOU editor'; end if;
  if p_member = w.opener_id then raise exception 'the person who opened the wager cannot be taken out: cancel the wager instead'; end if;
  select * into m from fy.member where id = p_member;
  delete from fy.doom_wager_player where wager_id = w.id and member_id = p_member;
  if found then
    insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'player removed', m.nickname, null);
  end if;
end $$;

revoke all on function fy.admin_add_doom_wager_player, fy.admin_remove_doom_wager_player from public, anon;
grant execute on function fy.admin_add_doom_wager_player, fy.admin_remove_doom_wager_player to authenticated;

commit;
