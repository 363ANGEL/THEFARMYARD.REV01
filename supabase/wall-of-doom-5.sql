-- wall-of-doom-5.sql: an admin adds or removes players on an open Doom wager (RAY, 19 Dec). One transaction, safe to re-run.
-- Run once, after wall-of-doom-4.sql: node tools/db.mjs supabase/wall-of-doom-5.sql
--
-- Admin > Doom > Doom wagers: each open wager gets an Add player picker and a remove (×) on each player.
--   fy.admin_add_doom_wager_player(p_id, p_member)     put a member into an open wager at its stake
--   fy.admin_remove_doom_wager_player(p_id, p_member)  take one out
-- Rules: admins only; the wager must still be open (not settled, void or cancelled); up to 10 players.
-- The admin may add after joining has closed for members, but only until the wager's week ends: after that the board
-- is known, and the money is worked out on the next page open. The opener cannot be removed (cancel the wager instead).
-- Every add and remove is written to fy.doom_wager_edit, so it shows in the wager's edit log.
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

create or replace function fy.admin_remove_doom_wager_player(p_id uuid, p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; v_nick text;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can lose players; fix a settled one in the IOU editor'; end if;
  if now() >= ((w.week_start + 7)::timestamp at time zone (fy._doom_cfg()->>'tz')) then raise exception 'that wager''s week is over'; end if;
  if p_member = w.opener_id then raise exception 'the opener cannot be taken out: cancel the wager instead'; end if;
  select nickname into v_nick from fy.member where id = p_member;
  delete from fy.doom_wager_player where wager_id = w.id and member_id = p_member;
  if not found then raise exception 'not in this wager'; end if;
  insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'player removed', v_nick, null);
end $$;

revoke all on function fy.admin_add_doom_wager_player(uuid, uuid), fy.admin_remove_doom_wager_player(uuid, uuid) from public, anon;
grant execute on function fy.admin_add_doom_wager_player(uuid, uuid), fy.admin_remove_doom_wager_player(uuid, uuid) to authenticated;

commit;
