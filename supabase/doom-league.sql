-- doom-league.sql: Doom weeks feed the league table (RAY, 18 Dec). One transaction, safe to re-run.
-- Run once, after doom-scores.sql: node tools/db.mjs supabase/doom-league.sql
--
-- Adds event type 'doom' (overall weight 0) and posts each finished Doom week's placement points as a league event.
-- Touches no tk, IOUs or other event types. To undo a week: void its event in Admin (points reversed, never reposted).
-- To take Doom out of the league: void every 'doom' event (Admin) so its points net to zero. The Doom tab on Tables stays,
-- because the event_type row is referenced by those events.

begin;

-- doom-league:start (the block from here to doom-league:end is also section 12 of schema.sql, word for word)
-- Doom joins the league table (RAY, 18 Dec): each finished week's placement points (10/7/5/3/2, then 1; fy._doom_cfg)
-- become one fy.event of type 'doom' with a fy.score_entry per player, so Doom gets its own tab in fy.v_standings.
-- overall_weight 0, like Super 6: fy.v_overall does not move. No tk and no IOUs: nobody owes anybody for a Doom week.
-- A week posts once it is over and its late-run window has shut (limit_secs + 10 min after Monday 00:00 UK), so a run
-- that straddles the changeover is always in. fy.doom_week_posted records each posted week, so a week is never
-- posted twice, even if a leader voids its event afterwards (voiding takes the points back; it does not repost).
insert into fy.event_type (league_id, key, label, overall_weight)
select l.id, 'doom', 'Doom', 0 from fy.league l where l.slug = 'farmyard'
on conflict do nothing;

create table if not exists fy.doom_week_posted (
  league_id uuid not null references fy.league(id),
  week_no int not null check (week_no >= 0),
  event_id uuid references fy.event(id),   -- null: the week had no runs, nothing to post
  posted_at timestamptz not null default now(),
  primary key (league_id, week_no)
);
alter table fy.doom_week_posted enable row level security;
revoke all on fy.doom_week_posted from public, anon, authenticated;

-- Post every finished, unposted week up to p_at. Returns how many weeks it posted. Safe to call any number of times:
-- a per-league lock queues callers, and doom_week_posted is checked under the lock.
create or replace function fy._post_doom_weeks(p_league uuid, p_at timestamptz) returns int
language plpgsql security definer set search_path = fy, public as $$
declare c jsonb := fy._doom_cfg(); w record; v_last int; k int; v_ev uuid; n int := 0; wk record;
begin
  perform pg_advisory_xact_lock(hashtext('fy.doom_league'), hashtext(p_league::text));
  -- The newest week whose late-run window has shut.
  select * into w from fy._doom_week(p_at - make_interval(secs => (c->>'limit_secs')::int + 600));
  v_last := w.week_no - 1;
  if v_last < 0 then return 0; end if;
  for k in select g from generate_series(0, v_last) g
           where not exists (select 1 from fy.doom_week_posted p where p.league_id = p_league and p.week_no = g) loop
    v_ev := null;
    if exists (select 1 from fy._doom_places(p_league) x where x.week_no = k) then
      select * into wk from fy._doom_week(((c->>'epoch')::date + k * 7)::timestamp at time zone (c->>'tz'));
      insert into fy.event (league_id, type_key, played_at, note)
      values (p_league, 'doom', wk.ends_at, format('Doom week %s: %s', k + 1, wk.name))
      returning id into v_ev;
      insert into fy.score_entry (league_id, event_id, member_id, points, reason)
      select p_league, v_ev, x.member_id, x.pts, 'result' from fy._doom_places(p_league) x where x.week_no = k;
      n := n + 1;
    end if;
    insert into fy.doom_week_posted (league_id, week_no, event_id) values (p_league, k, v_ev);
  end loop;
  return n;
end $$;

-- What the Doom page calls before reading its board. Any member may call it; it only ever posts finished weeks.
create or replace function fy.post_doom_weeks() returns int
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  return fy._post_doom_weeks(me.league_id, now());
end $$;

revoke all on function fy._post_doom_weeks(uuid, timestamptz), fy.post_doom_weeks() from public, anon;
grant execute on function fy.post_doom_weeks() to authenticated;
-- doom-league:end

commit;
