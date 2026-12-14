-- worms-scores.sql: the Score Card on the Worms page (RAY, 13 Dec). One transaction, safe to re-run.
-- Run once: node tools/db.mjs supabase/worms-scores.sql
--
-- Its own tables, not fy.event / fy.score_entry: a new event type there would feed fy.v_standings and
-- fy.v_overall and change the overall scores. Nothing here touches poker, IOUs or the league table.
--
-- It also re-creates fy.admin_delete_member, with the Worms checks added to the body in schema.sql. If the live copy
-- may differ from that body, look first:  select pg_get_functiondef('fy.admin_delete_member(uuid)'::regprocedure);

begin;

-- worms-scores:start (the block from here to worms-scores:end is also section 10 of schema.sql, word for word)
create table if not exists fy.worms_game (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  entered_by uuid references fy.member(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,  -- undone: the row stays, every read skips it
  voided_by uuid references fy.member(id) on delete set null
);
create index if not exists worms_game_recent_idx on fy.worms_game (league_id, created_at desc) where voided_at is null;

-- One row per player. The winner is a flag here, so a winner who did not play cannot be stored.
create table if not exists fy.worms_player (
  game_id uuid not null references fy.worms_game(id) on delete cascade,
  member_id uuid not null references fy.member(id),
  won boolean not null default false,
  primary key (game_id, member_id)
);
create unique index if not exists worms_player_one_winner on fy.worms_player (game_id) where won;
create index if not exists worms_player_member_idx on fy.worms_player (member_id);

-- No policies and no grants: pages reach these tables only through the three functions below.
alter table fy.worms_game enable row level security;
alter table fy.worms_player enable row level security;
revoke all on fy.worms_game, fy.worms_player from public, anon, authenticated;

-- Any member who played enters a result; an admin enters any. To make it admin only, change the one line marked WHO.
create or replace function fy.record_worms_game(p_players uuid[], p_winner uuid) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid;
begin
  me := fy._require_member();
  if p_players is null or array_position(p_players, null) is not null or cardinality(p_players) < 2 then
    raise exception 'need at least two players';
  end if;
  if (select count(distinct x) from unnest(p_players) x) <> cardinality(p_players) then
    raise exception 'a player is listed twice';
  end if;
  if exists (select 1 from unnest(p_players) x
             where not exists (select 1 from fy.member m where m.id = x and m.league_id = me.league_id)) then
    raise exception 'unknown player';
  end if;
  if p_winner is null or not (p_winner = any(p_players)) then raise exception 'winner must be one of the players'; end if;
  if me.role <> 'leader' and not (me.id = any(p_players)) then  -- WHO
    raise exception 'you can only add games you played' using errcode = '42501';
  end if;
  insert into fy.worms_game (league_id, entered_by) values (me.league_id, me.id) returning id into v_id;
  insert into fy.worms_player (game_id, member_id, won) select v_id, x, x = p_winner from unnest(p_players) x;
  return v_id;
end $$;

-- Whoever entered it, within 15 minutes; an admin at any time.
create or replace function fy.record_worms_undo(p_game uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; g fy.worms_game;
begin
  me := fy._require_member();
  select * into g from fy.worms_game where id = p_game and league_id = me.league_id for update;
  if g.id is null then raise exception 'no such game' using errcode = 'P0002'; end if;
  if me.role <> 'leader' then
    if g.entered_by is distinct from me.id then raise exception 'not allowed' using errcode = '42501'; end if;
    if g.created_at < now() - interval '15 minutes' then raise exception 'the 15 minutes to undo this result are up'; end if;
  end if;
  if g.voided_at is not null then raise exception 'already undone'; end if;
  update fy.worms_game set voided_at = now(), voided_by = me.id where id = p_game;
end $$;

-- The Score Card in one call: the board and the last five results. Null for anyone who is not a member.
-- Most wins, then fewest played, then name. Level on both wins and played = the same position.
create or replace function fy.worms_board() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; v_rows jsonb; v_recent jsonb; v_games int;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  select count(*)::int into v_games from fy.worms_game where league_id = me.league_id and voided_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
           'pos', r.pos, 'member_id', r.member_id, 'nickname', r.nickname, 'avatar', r.avatar, 'avatar_url', r.avatar_url,
           'played', r.played, 'won', r.won) order by r.won desc, r.played, lower(r.nickname), r.member_id), '[]'::jsonb)
  into v_rows from (
    select a.*, m.nickname, m.avatar, m.avatar_url, rank() over (order by a.won desc, a.played) as pos
    from (select p.member_id, count(*)::int as played, (count(*) filter (where p.won))::int as won
          from fy.worms_player p join fy.worms_game g on g.id = p.game_id
          where g.league_id = me.league_id and g.voided_at is null group by p.member_id) a
    join fy.member m on m.id = a.member_id) r;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'at', g.created_at, 'entered_by', g.entered_by,
           'left_secs', greatest(0, floor(extract(epoch from g.created_at + interval '15 minutes' - now())))::int,
           'winner', (select m.nickname from fy.worms_player p join fy.member m on m.id = p.member_id where p.game_id = g.id and p.won),
           'others', (select coalesce(jsonb_agg(m.nickname order by lower(m.nickname)), '[]'::jsonb)
                      from fy.worms_player p join fy.member m on m.id = p.member_id where p.game_id = g.id and not p.won)
         ) order by g.created_at desc, g.id), '[]'::jsonb)
  into v_recent from (
    select * from fy.worms_game where league_id = me.league_id and voided_at is null
    order by created_at desc, id limit 5) g;

  return jsonb_build_object('games', v_games, 'rows', v_rows, 'recent', v_recent);
end $$;

revoke all on function fy.record_worms_game(uuid[], uuid), fy.record_worms_undo(uuid), fy.worms_board() from public, anon;
grant execute on function fy.record_worms_game(uuid[], uuid), fy.record_worms_undo(uuid), fy.worms_board() to authenticated;
-- worms-scores:end

-- Deleting a member follows poker: a member with a standing result keeps their row, with the same plain message.
-- A result that was undone does not hold them: only their line in it goes, and the voided game itself stays.
-- Same body as schema.sql section 9.
create or replace function fy.admin_delete_member(p_member uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; m fy.member;
begin
  leader := fy._require_leader();
  select * into m from fy.member where id = p_member;
  if m.id is null then raise exception 'unknown member' using errcode = 'P0002'; end if;
  if m.user_id is not null or m.claimed then
    raise exception '% has claimed their profile - keep the row', m.nickname using errcode = 'P0001';
  end if;
  if m.role = 'leader' then
    raise exception 'a leader row cannot be deleted' using errcode = 'P0001';
  end if;
  if exists (select 1 from fy.iou where payer_id = p_member or payee_id = p_member)
     or exists (select 1 from fy.score_entry where member_id = p_member)
     or exists (select 1 from fy.settlement where member_a = p_member or member_b = p_member or recorded_by = p_member)
     or exists (select 1 from fy.claim where member_id = p_member or decided_by = p_member)
     or exists (select 1 from fy.event where entered_by = p_member)
     or exists (select 1 from fy.poker_table where started_by = p_member)
     or exists (select 1 from fy.poker_seat where member_id = p_member)
     or exists (select 1 from fy.poker_hold where member_id = p_member)
     or exists (select 1 from fy.pool_call where member_id = p_member)
     or exists (select 1 from fy.worms_player p join fy.worms_game g on g.id = p.game_id where p.member_id = p_member and g.voided_at is null)
     or exists (select 1 from fy.humidor_pref where member_id = p_member)
     or exists (select 1 from fy.humidor_ballot where member_id = p_member)
     or exists (select 1 from fy.humidor_pay where member_id = p_member) then
    raise exception '% has poker, Worms, token or league history - keep the row instead of deleting it', m.nickname using errcode = 'P0001';
  end if;
  delete from fy.worms_player where member_id = p_member;  -- only lines in undone results are left by here
  delete from fy.claim_link where member_id = p_member;   -- member_logo cascades with the row
  delete from fy.member where id = p_member;
  perform fy._admin_log(leader.id, 'member', p_member::text, 'delete', m.nickname, null);
end $$;
grant execute on function fy.admin_delete_member(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
