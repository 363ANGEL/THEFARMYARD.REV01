-- wall-of-doom-4.sql: the Doom wager (RAY, 18 Dec). One transaction, safe to re-run.
-- Run once, after doom-scores.sql and wall-of-doom-3.sql: node tools/db.mjs supabase/wall-of-doom-4.sql
--
-- A member bets 1 to 10 IOUs (whole tokens, 1 token = 1 tk) that they will top the Doom board in one Monday to Sunday week.
-- Up to 10 players in all (the opener counts), everyone stakes the same amount. One wager per week for the whole site.
--   Joining closes at 9 PM UK time on the Sunday before the week starts. A wager opened on the week's own Monday
--   (the only day the current week can be picked) closes at 9 PM that Monday. One place to change this: fy._wager_closes().
--   The opener can cancel until a second player joins. After that only an admin can cancel it.
--   Fewer than 2 players with a run in the week: the wager never happened, nothing is owed.
--   2 players: the winner takes the pot. 3 or more: first gets 70% of the pot rounded up, second gets the rest.
--   Ranking: the same as the board, most kills, then most health at the end, then whoever posted first. Only wager players are ranked.
--   A player who joined and never posted a run ranks last and loses the stake.
-- The money: the site holds no balance. When the week is over (worked out once, on the first page open after it), the losers'
-- shortfalls are written as ordinary rows in fy.iou (room 'doom', source_ref = the wager id), so the dashboard, the profile
-- ledger, the netting and the Revo flow all pick them up. The row amount is whole tokens, in the plain-tk unit (no event attached).
-- Admin edits: fy.admin_set_doom_wager changes the stake and the week while the wager is still open (joiners follow the new stake);
-- every change is logged in fy.doom_wager_edit. A settled wager is not edited here: fix its IOU rows in the admin IOU editor.
--   fy.doom_wager()               what the page shows: open wagers, taken weeks, the last result
--   fy.create_doom_wager()        open a wager (you are the first player)
--   fy.create_doom_wager_player() join an open wager
--   fy.delete_doom_wager()        cancel (opener until someone joins; an admin any time while open)
--   fy.settle_doom_wagers()       void or settle every wager that is due; safe to call on every page open
--   fy.admin_doom_wagers()        every wager with players, result and edit log (admin)
--   fy.admin_set_doom_wager()     change stake and/or week of an open wager (admin)

begin;

-- Already on the live table (humidor uses them); added here only so a fresh database works too.
alter table fy.iou add column if not exists room text;
alter table fy.iou add column if not exists source_ref text;

create table if not exists fy.doom_wager (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  week_start date not null check (extract(isodow from week_start) = 1),
  stake int not null check (stake between 1 and 10),
  opener_id uuid not null references fy.member(id),
  state text not null default 'open' check (state in ('open', 'cancelled', 'void', 'settled')),
  closes_at timestamptz not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  result jsonb
);
-- One wager per week for the whole site. A cancelled wager frees its week.
create unique index if not exists doom_wager_week_uq on fy.doom_wager (league_id, week_start) where state <> 'cancelled';
alter table fy.doom_wager enable row level security;
revoke all on fy.doom_wager from public, anon, authenticated;

create table if not exists fy.doom_wager_player (
  wager_id uuid not null references fy.doom_wager(id) on delete cascade,
  member_id uuid not null references fy.member(id),
  joined_at timestamptz not null default clock_timestamp(),
  primary key (wager_id, member_id)
);
alter table fy.doom_wager_player enable row level security;
revoke all on fy.doom_wager_player from public, anon, authenticated;

create table if not exists fy.doom_wager_edit (
  id uuid primary key default gen_random_uuid(),
  wager_id uuid not null references fy.doom_wager(id) on delete cascade,
  by_member uuid not null references fy.member(id),
  at timestamptz not null default now(),
  what text not null,
  old text,
  new text
);
alter table fy.doom_wager_edit enable row level security;
revoke all on fy.doom_wager_edit from public, anon, authenticated;

-- UK today, and the Monday of the week a date falls in.
create or replace function fy._wager_today() returns date
language sql stable as $$ select (now() at time zone (fy._doom_cfg()->>'tz'))::date $$;
create or replace function fy._wager_monday(p date) returns date
language sql immutable as $$ select p - (extract(isodow from p)::int - 1) $$;

-- When joining closes for a wager on week p_week that was opened at p_at.
-- Opened on or after the week's own Monday: 9 PM that Monday. Otherwise 9 PM on the Sunday before the week starts.
create or replace function fy._wager_closes(p_week date, p_at timestamptz) returns timestamptz
language sql stable as $$
  select case when (p_at at time zone (fy._doom_cfg()->>'tz'))::date >= p_week
              then (p_week::timestamp + interval '21 hours') at time zone (fy._doom_cfg()->>'tz')
              else ((p_week - 1)::timestamp + interval '21 hours') at time zone (fy._doom_cfg()->>'tz') end
$$;

-- Players of a wager as json, in the order they joined.
create or replace function fy._wager_players(p_wager uuid) returns jsonb
language sql stable security definer set search_path = fy, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url)
                            order by p.joined_at, m.id), '[]'::jsonb)
  from fy.doom_wager_player p join fy.member m on m.id = p.member_id where p.wager_id = p_wager
$$;
revoke all on function fy._wager_players from public, anon, authenticated;

-- Open a wager for a week (p_week = its Monday) at a stake of 1 to 10 IOUs. You are the first player.
create or replace function fy.create_doom_wager(p_week date, p_stake int) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; today date := fy._wager_today(); cur date := fy._wager_monday(fy._wager_today()); v_close timestamptz; v_id uuid;
begin
  me := fy._require_member();
  if p_week is null or extract(isodow from p_week) <> 1 then raise exception 'a wager runs Monday to Sunday: pick the week''s Monday'; end if;
  if p_stake is null or p_stake not between 1 and 10 then raise exception 'the stake is 1 to 10 IOUs'; end if;
  if p_week < cur then raise exception 'that week has already started'; end if;
  if p_week = cur and today <> cur then raise exception 'the current week can only be picked on its Monday'; end if;
  v_close := fy._wager_closes(p_week, now());
  if now() >= v_close then raise exception 'joining for that week has closed'; end if;
  if exists (select 1 from fy.doom_wager w where w.league_id = me.league_id and w.week_start = p_week and w.state <> 'cancelled') then
    raise exception 'there is already a wager for that week';
  end if;
  begin
    insert into fy.doom_wager (league_id, week_start, stake, opener_id, closes_at)
    values (me.league_id, p_week, p_stake, me.id, v_close) returning id into v_id;
  exception when unique_violation then
    raise exception 'there is already a wager for that week';
  end;
  insert into fy.doom_wager_player (wager_id, member_id) values (v_id, me.id);
  return v_id;
end $$;

-- Join an open wager at its stake. Up to 10 players; joining stops when it closes.
create or replace function fy.create_doom_wager_player(p_id uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; w fy.doom_wager; n int;
begin
  me := fy._require_member();
  select * into w from fy.doom_wager where id = p_id and league_id = me.league_id for update;
  if w.id is null or w.state <> 'open' then raise exception 'that wager is not open'; end if;
  if now() >= w.closes_at then raise exception 'joining has closed'; end if;
  if exists (select 1 from fy.doom_wager_player where wager_id = w.id and member_id = me.id) then return; end if;
  select count(*) into n from fy.doom_wager_player where wager_id = w.id;
  if n >= 10 then raise exception 'the wager is full (10 players)'; end if;
  insert into fy.doom_wager_player (wager_id, member_id) values (w.id, me.id);
end $$;

-- Cancel an open wager: the opener until a second player joins, an admin any time.
create or replace function fy.delete_doom_wager(p_id uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; w fy.doom_wager; n int;
begin
  me := fy._require_member();
  select * into w from fy.doom_wager where id = p_id and league_id = me.league_id for update;
  if w.id is null or w.state <> 'open' then raise exception 'that wager is not open'; end if;
  select count(*) into n from fy.doom_wager_player where wager_id = w.id;
  if me.role = 'leader' then
    insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, me.id, 'cancelled', w.state, 'cancelled');
  elsif w.opener_id <> me.id then raise exception 'only the person who opened the wager can cancel it';
  elsif n > 1 then raise exception 'someone has joined: ask an admin to cancel it';
  end if;
  update fy.doom_wager set state = 'cancelled' where id = w.id;
end $$;

-- Void or settle every wager that is due. Takes no amounts from the caller: everything comes from the wager and the board.
-- Returns how many wagers it closed. Running it twice does nothing the second time (a closed wager is never touched again).
create or replace function fy.settle_doom_wagers() returns int
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; w record; n int; scored int; pot int; first_p int; second_p int; done int := 0; v_end timestamptz; res jsonb;
        pay record; rec record; need int; take int; payers jsonb; recvs jsonb; i int; j int;
begin
  me := fy._require_member();
  for w in select * from fy.doom_wager where league_id = me.league_id and state = 'open' order by week_start for update skip locked loop
    if now() < w.closes_at then continue; end if;
    select count(*) into n from fy.doom_wager_player where wager_id = w.id;
    v_end := ((w.week_start + 7)::timestamp) at time zone (fy._doom_cfg()->>'tz');
    if n < 2 then
      update fy.doom_wager set state = 'void', settled_at = now(), result = jsonb_build_object('why', 'fewer than 2 players') where id = w.id;
      done := done + 1; continue;
    end if;
    if now() < v_end then continue; end if;
    select count(distinct r.member_id) into scored from fy.doom_run r
      join fy.doom_wager_player p on p.member_id = r.member_id and p.wager_id = w.id
      where r.league_id = w.league_id and r.week_start = w.week_start;
    if scored < 2 then
      update fy.doom_wager set state = 'void', settled_at = now(), result = jsonb_build_object('why', 'fewer than 2 players posted a run') where id = w.id;
      done := done + 1; continue;
    end if;
    pot := w.stake * n;
    if n = 2 then first_p := pot; second_p := 0;
    else first_p := (pot * 7 + 9) / 10; second_p := pot - first_p; end if;
    -- Rank the players: kills, then health at the end, then the earliest post. No run ranks last.
    create temp table if not exists _wager_rank (member_id uuid, pos int, kills int, payout int, net int) on commit drop;
    delete from _wager_rank;
    insert into _wager_rank (member_id, pos, kills, payout, net)
    select q.member_id, q.pos::int, q.kills,
           case q.pos when 1 then first_p when 2 then second_p else 0 end,
           case q.pos when 1 then first_p when 2 then second_p else 0 end - w.stake
    from (select p.member_id, coalesce(b.score, 0) as kills,
                 row_number() over (order by coalesce(b.score, -1) desc, coalesce(b.health, -1) desc, b.created_at nulls last, p.member_id) as pos
          from fy.doom_wager_player p
          left join (select distinct on (r.member_id) r.member_id, r.score, r.health, r.created_at
                       from fy.doom_run r
                      where r.league_id = w.league_id and r.week_start = w.week_start
                        and r.member_id in (select member_id from fy.doom_wager_player where wager_id = w.id)
                      order by r.member_id, r.score desc, r.health desc, r.created_at) b on b.member_id = p.member_id
          where p.wager_id = w.id) q;
    -- Losers pay the winners, whole tokens, first place paid first. Total paid in = total paid out, so it adds up to the pot.
    for pay in select member_id, -net as owed from _wager_rank where net < 0 order by pos loop
      need := pay.owed;
      for rec in select member_id, net - coalesce((select sum(i.amount) from fy.iou i where i.source_ref = w.id::text and i.room = 'doom' and i.payee_id = _wager_rank.member_id), 0) as left_to_get
                   from _wager_rank where net > 0 order by pos loop
        exit when need <= 0;
        take := least(need, rec.left_to_get);
        if take > 0 then
          insert into fy.iou (league_id, payer_id, payee_id, amount, room, source_ref)
          values (w.league_id, pay.member_id, rec.member_id, take, 'doom', w.id::text);
          need := need - take;
        end if;
      end loop;
    end loop;
    select jsonb_build_object('pot', pot, 'players', n, 'stake', w.stake, 'places', jsonb_agg(jsonb_build_object(
             'member_id', r.member_id, 'nickname', m.nickname, 'pos', r.pos, 'kills', r.kills, 'payout', r.payout, 'net', r.net) order by r.pos))
      into res from _wager_rank r join fy.member m on m.id = r.member_id;
    update fy.doom_wager set state = 'settled', settled_at = now(), result = res where id = w.id;
    done := done + 1;
  end loop;
  return done;
end $$;

-- What the wall page needs. Null for anyone who is not a member.
--   wagers: every open wager (state open), soonest week first. can_join says whether you may join it right now.
--   taken: the weeks that already have a wager (cancelled ones are free again).
--   last: the most recent wager that ended (settled or void) with its result.
create or replace function fy.doom_wager() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; today date := fy._wager_today(); cur date := fy._wager_monday(fy._wager_today());
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  return jsonb_build_object(
    'me', me.id, 'today', today, 'current_week', cur, 'can_pick_current', today = cur,
    'taken', coalesce((select jsonb_agg(w.week_start order by w.week_start) from fy.doom_wager w
                        where w.league_id = me.league_id and w.state <> 'cancelled'), '[]'::jsonb),
    'wagers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id, 'week_start', w.week_start, 'stake', w.stake, 'closes_at', w.closes_at,
        'opener', w.opener_id,
        'players', fy._wager_players(w.id),
        'pot', w.stake * (select count(*) from fy.doom_wager_player p where p.wager_id = w.id),
        'joined', exists (select 1 from fy.doom_wager_player p where p.wager_id = w.id and p.member_id = me.id),
        'can_join', now() < w.closes_at and (select count(*) from fy.doom_wager_player p where p.wager_id = w.id) < 10
                    and not exists (select 1 from fy.doom_wager_player p where p.wager_id = w.id and p.member_id = me.id),
        'can_cancel', w.opener_id = me.id and (select count(*) from fy.doom_wager_player p where p.wager_id = w.id) = 1)
        order by w.week_start) from fy.doom_wager w where w.league_id = me.league_id and w.state = 'open'), '[]'::jsonb),
    'last', (select jsonb_build_object('week_start', w.week_start, 'stake', w.stake, 'state', w.state, 'result', w.result)
               from fy.doom_wager w where w.league_id = me.league_id and w.state in ('settled', 'void')
              order by w.week_start desc limit 1));
end $$;

-- Admin: every wager with its players, result and edit log, newest week first.
create or replace function fy.admin_doom_wagers() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare leader fy.member;
begin
  leader := fy._require_leader();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', w.id, 'week_start', w.week_start, 'stake', w.stake, 'state', w.state, 'closes_at', w.closes_at,
      'created_at', w.created_at, 'settled_at', w.settled_at, 'result', w.result,
      'opener', (select m.nickname from fy.member m where m.id = w.opener_id),
      'players', fy._wager_players(w.id),
      'edits', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'by', m2.nickname, 'what', e.what, 'old', e.old, 'new', e.new) order by e.at)
                           from fy.doom_wager_edit e join fy.member m2 on m2.id = e.by_member where e.wager_id = w.id), '[]'::jsonb))
      order by w.week_start desc, w.created_at desc)
    from (select * from fy.doom_wager where league_id = leader.league_id order by week_start desc, created_at desc limit 60) w), '[]'::jsonb);
end $$;

-- Admin: change the stake and/or the week of an open wager. Players who joined follow the new stake.
create or replace function fy.admin_set_doom_wager(p_id uuid, p_week date, p_stake int) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; w fy.doom_wager; v_close timestamptz;
begin
  leader := fy._require_leader();
  select * into w from fy.doom_wager where id = p_id and league_id = leader.league_id for update;
  if w.id is null then raise exception 'no such wager'; end if;
  if w.state <> 'open' then raise exception 'only an open wager can be edited; fix a settled one in the IOU editor'; end if;
  if p_week is null or extract(isodow from p_week) <> 1 then raise exception 'pick the week''s Monday'; end if;
  if p_stake is null or p_stake not between 1 and 10 then raise exception 'the stake is 1 to 10 IOUs'; end if;
  if p_stake = w.stake and p_week = w.week_start then return; end if;
  v_close := fy._wager_closes(p_week, w.created_at);
  begin
    update fy.doom_wager set stake = p_stake, week_start = p_week, closes_at = v_close where id = w.id;
  exception when unique_violation then
    raise exception 'there is already a wager for that week';
  end;
  if p_stake <> w.stake then
    insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'stake', w.stake::text, p_stake::text);
  end if;
  if p_week <> w.week_start then
    insert into fy.doom_wager_edit (wager_id, by_member, what, old, new) values (w.id, leader.id, 'week', w.week_start::text, p_week::text);
  end if;
end $$;

revoke all on function fy.create_doom_wager, fy.create_doom_wager_player, fy.delete_doom_wager, fy.settle_doom_wagers,
  fy.doom_wager, fy.admin_doom_wagers, fy.admin_set_doom_wager, fy._wager_today, fy._wager_monday, fy._wager_closes from public, anon;
grant execute on function fy.create_doom_wager, fy.create_doom_wager_player, fy.delete_doom_wager, fy.settle_doom_wagers,
  fy.doom_wager, fy.admin_doom_wagers, fy.admin_set_doom_wager to authenticated;
revoke all on function fy._wager_today, fy._wager_monday, fy._wager_closes from authenticated;

commit;
