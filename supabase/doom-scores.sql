-- doom-scores.sql: the Doom room (RAY, 15 Dec). One transaction, safe to re-run.
-- Run once: node tools/db.mjs supabase/doom-scores.sql
--
-- One Freedoom map a week from a 24-map rota, worked out from the date: no scheduled job, nothing to press.
-- Weekly board = each member's best run this week. Monthly board = placement points over four weeks.
-- Its own tables, not fy.event / fy.score_entry, so nothing here touches poker, Worms or the league table.
--
-- It also re-creates fy.admin_delete_member with a Doom check added, the same body as schema.sql section 9.
-- If the live copy may differ, look first:  select pg_get_functiondef('fy.admin_delete_member(uuid)'::regprocedure);

begin;

-- doom-scores:start (the block from here to doom-scores:end is also section 11 of schema.sql, word for word)
-- The map rota: one map a week, in slot order, round and round. Reorder or swap maps by editing slots
-- (lowest slot first). Changing the list mid-week can change this week's map, so do it on a Monday.
create table if not exists fy.doom_map (
  slot int primary key check (slot >= 0),
  episode int not null check (episode between 1 and 4),
  map int not null check (map between 1 and 9),
  name text not null
);
-- The briefing shown to players before they press GO: plain text, blank lines start a new paragraph. Leave it null to use the
-- page's standard briefing (goal, scoring, tip). Edit it in the Supabase table editor, or: update fy.doom_map set briefing = '...' where slot = 3;
-- If the objective changes, the scoring may need changing too: the score is worked out in fy.record_doom_run, the order of the
-- board in fy._doom_places, and the wording in doom-room.js.
alter table fy.doom_map add column if not exists briefing text;
alter table fy.doom_map enable row level security;
revoke all on fy.doom_map from public, anon, authenticated;
-- 24 Freedoom Phase 1 maps: no boss maps (M8), no giants (E2M9, E3M9, E4M2, E4M7, E4M9), no tiny ones
-- (E1M1, E2M2, E3M1). Each four-week month mixes episode 4, an easy one, a hard one and a middling one.
-- on conflict do nothing: re-running this file never undoes an edit to the rota.
insert into fy.doom_map (slot, episode, map, name) values
  (1, 4, 3, 'Central Computing'), (2, 1, 2, 'Communications Center'), (3, 3, 4, 'Oblation Temple'), (4, 2, 5, 'Underground Hub'),
  (5, 4, 5, 'Engineering Station'), (6, 1, 3, 'Waste Disposal'), (7, 3, 3, 'Sacrificial Bastion'), (8, 2, 3, 'Reclaimed Facilities'),
  (9, 4, 4, 'Hydroponic Facility'), (10, 1, 9, 'Nutrient Recycling'), (11, 3, 5, 'Infernal Hallows'), (12, 2, 1, 'Elemental Gate'),
  (13, 4, 1, 'Maintenance Area'), (14, 1, 5, 'Armory'), (15, 3, 7, 'No Regrets'), (16, 2, 4, 'Flooded Installation'),
  (17, 4, 6, 'Command Center'), (18, 1, 4, 'Supply Depot'), (19, 3, 6, 'Igneous Intrusion'), (20, 2, 6, 'Hidden Sector'),
  (21, 1, 6, 'Training Facility'), (22, 1, 7, 'Xenobiotic Materials Lab'), (23, 3, 2, 'Geothermal Tunnels'), (24, 2, 7, 'Control Complex')
on conflict (slot) do nothing;

-- Every run is kept, raw stats and all, so the scoring can be changed later and old runs recalculated.
-- Objective (RAY, 16 Dec): kill the most monsters before dying or the clock running out. Score = kills, nothing else;
-- on a tie the most health left at the end wins (dead = 0), then whoever posted first. The stats
-- come from the page and are taken as sent (RAY, 15 Dec: no anti-cheat); the score is worked out here from the kills.
create table if not exists fy.doom_run (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  member_id uuid not null references fy.member(id),
  week_start date not null,
  episode int not null, map int not null, skill int not null,
  ended text not null check (ended in ('finish', 'death', 'time')),
  secs numeric(8,2) not null check (secs >= 0),
  kills int not null check (kills >= 0), max_kills int not null check (max_kills >= 0),
  items int not null check (items >= 0), max_items int not null check (max_items >= 0),
  secrets int not null check (secrets >= 0), max_secrets int not null check (max_secrets >= 0),
  score int not null check (score >= 0),
  created_at timestamptz not null default now()
);
-- Health left when the run ended (0 if dead; a soulsphere can take it past 100). It breaks ties on kills.
alter table fy.doom_run add column if not exists health int not null default 0 check (health between 0 and 200);
create index if not exists doom_run_week_idx on fy.doom_run (league_id, week_start, member_id);
create index if not exists doom_run_member_idx on fy.doom_run (member_id);
alter table fy.doom_run enable row level security;
revoke all on fy.doom_run from public, anon, authenticated;

-- The settings in one place. Week 0 starts Monday 14 Dec 2026, midnight UK time, on slot 1 (E4M3).
-- skill 2 = Hurt me plenty (0 = I'm too young to die ... 4 = Nightmare). limit_secs ends a run.
-- Placement points for a week: 1st 10, 2nd 7, 3rd 5, 4th 3, 5th 2, anyone else who played 1.
create or replace function fy._doom_cfg() returns jsonb
language sql immutable as $$
  select '{"epoch": "2026-12-14", "tz": "Europe/London", "skill": 2, "limit_secs": 300, "points": [10, 7, 5, 3, 2], "points_rest": 1}'::jsonb;
$$;

-- Which week a moment falls in (0 = the first), and that week's map. Weeks before the epoch count as week 0.
create or replace function fy._doom_week(p_at timestamptz,
  out week_no int, out week_start date, out starts_at timestamptz, out ends_at timestamptz,
  out episode int, out map int, out name text)
language plpgsql stable security definer set search_path = fy, public as $$
declare c jsonb := fy._doom_cfg(); e date := (c->>'epoch')::date; tz text := c->>'tz'; n int;
begin
  week_no := greatest(0, floor(((p_at at time zone tz)::date - e) / 7.0))::int;
  week_start := e + week_no * 7;
  starts_at := week_start::timestamp at time zone tz;
  ends_at := (week_start + 7)::timestamp at time zone tz;
  select count(*) into n from fy.doom_map;
  if n = 0 then return; end if;
  select d.episode, d.map, d.name into episode, map, name from fy.doom_map d order by d.slot offset week_no % n limit 1;
end $$;

-- Save a finished run for the signed-in member. There is no member argument: a run can only be saved under your own name.
-- It counts for the week whose map it was played on: this week, or last week for a run that straddled the changeover.
drop function if exists fy.record_doom_run(int, int, int, text, numeric, int, int, int, int, int, int, int);
create or replace function fy.record_doom_run(p_episode int, p_map int, p_skill int, p_ended text, p_secs numeric,
  p_kills int, p_max_kills int, p_items int, p_max_items int, p_secrets int, p_max_secrets int, p_score int,
  p_health int default 0) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; c jsonb := fy._doom_cfg(); w record; v_week date; v_id uuid;
begin
  -- p_score is ignored (the page still sends one): the score is the kills, worked out here so there is one formula.
  me := fy._require_member();
  if p_skill is distinct from (c->>'skill')::int then raise exception 'not scored: wrong skill level'; end if;
  select * into w from fy._doom_week(now());
  if w.episode = p_episode and w.map = p_map then
    v_week := w.week_start;
  else
    select * into w from fy._doom_week(now() - make_interval(secs => (c->>'limit_secs')::int + 600));
    if w.episode = p_episode and w.map = p_map then v_week := w.week_start;
    else raise exception 'not scored: that is not this week''s map'; end if;
  end if;
  insert into fy.doom_run (league_id, member_id, week_start, episode, map, skill, ended, secs,
                           kills, max_kills, items, max_items, secrets, max_secrets, score, health)
  values (me.league_id, me.id, v_week, p_episode, p_map, p_skill, p_ended, p_secs,
          p_kills, p_max_kills, p_items, p_max_items, p_secrets, p_max_secrets, p_kills, least(greatest(coalesce(p_health, 0), 0), 200))
  returning id into v_id;
  return v_id;
end $$;

-- Each member's best run in each week, placed, with that week's placement points.
drop function if exists fy._doom_places(uuid);
create or replace function fy._doom_places(p_league uuid) returns table (week_no int, member_id uuid, pos int, score int, secs numeric,
  health int, ended text, kills int, max_kills int, secrets int, max_secrets int, runs int, pts int)
language sql stable security definer set search_path = fy, public as $$
  select b.week_no, b.member_id, b.pos, b.score, b.secs, b.health, b.ended, b.kills, b.max_kills, b.secrets, b.max_secrets, b.runs,
         coalesce((fy._doom_cfg()->'points'->>(b.pos - 1))::int, (fy._doom_cfg()->>'points_rest')::int)
  from (select x.*, row_number() over (partition by x.week_no order by x.score desc, x.health desc, x.created_at, x.member_id)::int as pos
        from (select distinct on (r.week_start, r.member_id) ((r.week_start - (fy._doom_cfg()->>'epoch')::date) / 7) as week_no,
                     r.member_id, r.score, r.secs, r.health, r.ended, r.kills, r.max_kills, r.secrets, r.max_secrets, r.created_at,
                     (count(*) over (partition by r.week_start, r.member_id))::int as runs
              from fy.doom_run r where r.league_id = p_league
              order by r.week_start, r.member_id, r.score desc, r.health desc, r.created_at) x) b;
$$;

-- Everything the room shows, in one call. Null for anyone who is not a member.
-- Week: each member's best run (most kills; on a tie, the most health left at the end, dead = 0; then who posted first). Month: four weeks from the
-- epoch, placement points summed, live for the week in play. Champions: the winner of each finished month.
create or replace function fy.doom_board() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; c jsonb := fy._doom_cfg(); e date := (c->>'epoch')::date; w record; nx record; m0 int;
        v_week jsonb; v_month jsonb; v_champs jsonb; v_mine jsonb; v_brief text;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  select * into w from fy._doom_week(now());
  select * into nx from fy._doom_week(w.ends_at);
  m0 := (w.week_no / 4) * 4;   -- first week of this month
  select d.briefing into v_brief from fy.doom_map d order by d.slot offset w.week_no % (select count(*) from fy.doom_map) limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('pos', p.pos, 'member_id', p.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
           'avatar_url', m.avatar_url, 'score', p.score, 'secs', p.secs, 'health', p.health, 'ended', p.ended, 'kills', p.kills, 'max_kills', p.max_kills,
           'secrets', p.secrets, 'max_secrets', p.max_secrets, 'runs', p.runs) order by p.pos), '[]'::jsonb)
  into v_week from fy._doom_places(me.league_id) p join fy.member m on m.id = p.member_id where p.week_no = w.week_no;

  select coalesce(jsonb_agg(jsonb_build_object('pos', t.pos, 'member_id', t.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
           'avatar_url', m.avatar_url, 'points', t.points, 'wins', t.wins, 'weeks', t.weeks) order by t.pos, lower(m.nickname)), '[]'::jsonb)
  into v_month from (
    select a.*, rank() over (order by a.points desc, a.wins desc)::int as pos
    from (select member_id, sum(pts)::int as points, (count(*) filter (where pos = 1))::int as wins, count(*)::int as weeks
          from fy._doom_places(me.league_id) where week_no between m0 and w.week_no group by member_id) a) t
  join fy.member m on m.id = t.member_id;

  -- One line per finished month that had any runs; level on points and wins = joint champions.
  select coalesce(jsonb_agg(jsonb_build_object('month_start', e + k.mo * 28, 'names', k.names) order by k.mo desc), '[]'::jsonb)
  into v_champs from (
    select s.mo, jsonb_agg(m.nickname order by lower(m.nickname)) as names
    from (select a.*, rank() over (partition by a.mo order by a.points desc, a.wins desc) as rk
          from (select week_no / 4 as mo, member_id, sum(pts) as points, count(*) filter (where pos = 1) as wins
                from fy._doom_places(me.league_id) where week_no < m0 group by 1, 2) a) s
    join fy.member m on m.id = s.member_id where s.rk = 1 group by s.mo order by s.mo desc limit 12) k;

  select jsonb_build_object('runs', count(*), 'best', max(score)) into v_mine
  from fy.doom_run where member_id = me.id and week_start = w.week_start;

  return jsonb_build_object(
    'week', jsonb_build_object('no', w.week_no, 'in_month', w.week_no - m0 + 1, 'starts_at', w.starts_at, 'ends_at', w.ends_at,
                               'episode', w.episode, 'map', w.map, 'name', w.name, 'briefing', v_brief,
                               'skill', (c->>'skill')::int, 'limit_secs', (c->>'limit_secs')::int,
                               'next', jsonb_build_object('episode', nx.episode, 'map', nx.map, 'name', nx.name)),
    'month_ends_at', ((e + (m0 + 4) * 7)::timestamp at time zone (c->>'tz')),
    'weekly', v_week, 'monthly', v_month, 'champions', v_champs, 'mine', v_mine);
end $$;

revoke all on function fy._doom_week(timestamptz), fy._doom_places(uuid), fy.record_doom_run(int, int, int, text, numeric, int, int, int, int, int, int, int, int),
  fy.doom_board() from public, anon;
grant execute on function fy.record_doom_run(int, int, int, text, numeric, int, int, int, int, int, int, int, int), fy.doom_board() to authenticated;
-- doom-scores:end

-- Deleting a member: anyone with a Doom run keeps their row, as with poker and Worms. Same body as schema.sql section 9.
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
     or exists (select 1 from fy.doom_run where member_id = p_member)
     or exists (select 1 from fy.humidor_pref where member_id = p_member)
     or exists (select 1 from fy.humidor_ballot where member_id = p_member)
     or exists (select 1 from fy.humidor_pay where member_id = p_member) then
    raise exception '% has poker, Worms, Doom, token or league history - keep the row instead of deleting it', m.nickname using errcode = 'P0001';
  end if;
  delete from fy.worms_player where member_id = p_member;  -- only lines in undone results are left by here
  delete from fy.claim_link where member_id = p_member;   -- member_logo cascades with the row
  delete from fy.member where id = p_member;
  perform fy._admin_log(leader.id, 'member', p_member::text, 'delete', m.nickname, null);
end $$;
grant execute on function fy.admin_delete_member(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
