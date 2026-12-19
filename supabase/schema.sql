create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
create schema if not exists fy;
grant usage on schema fy to anon, authenticated;

-- 1. Tables ----------------------------------------------------------------
create table if not exists fy.league (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  public_badges boolean not null default true,
  auto_confirm_days int not null default 14,
  created_at timestamptz not null default now()
);

create table if not exists fy.member (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  nickname text not null check (char_length(btrim(nickname)) between 1 and 24),
  avatar text not null default 'hen',
  user_id uuid unique references auth.users(id) on delete set null,
  discord_id text,
  role text not null default 'member' check (role in ('leader','member')),
  chesscom_username text,
  created_at timestamptz not null default now(),
  revolut_url text,   -- fy.me() builds a fy.member row by position: new columns go after this one, in this order
  avatar_url text,    -- a logo from fy.member_logo (New User Set-up / Profile); null = the avatar key above
  setup_at timestamptz,  -- when the member finished New User Set-up; null sends them there first
  birth_day smallint check (birth_day between 1 and 31),     -- birthday, day of the month; null = not given
  birth_month smallint check (birth_month between 1 and 12), -- birthday, month; null = not given
  tagline text,  -- profile card one-liner; check + grants live in section 8 (slice 1)
  unique (league_id, nickname)
);
alter table fy.member add column if not exists revolut_url text;
alter table fy.member add column if not exists avatar_url text;
alter table fy.member add column if not exists setup_at timestamptz;
alter table fy.member add column if not exists birth_day smallint;
alter table fy.member add column if not exists birth_month smallint;
alter table fy.member add column if not exists tagline text;  -- before fy.me(), which selects it
-- Invite-only gate (section 9). Lower-cased by the member_contact_norm trigger; matched at sign-in.
alter table fy.member add column if not exists invite_email text;      -- lower(auth email) must equal this
alter table fy.member add column if not exists discord_username text;  -- lower(Discord global_name / user_name / preferred_username)
alter table fy.member add column if not exists mobile text;            -- contact only, never used for login
alter table fy.member add column if not exists claimed boolean not null default false;
-- Members claimed before New User Set-up existed are not sent through it.
update fy.member set setup_at = coalesce(setup_at, created_at) where user_id is not null and setup_at is null;

-- Re-run safety: "create table if not exists" skips an existing table, so add the nickname check there too.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'member_nickname_check' and conrelid = 'fy.member'::regclass) then
    alter table fy.member add constraint member_nickname_check check (char_length(btrim(nickname)) between 1 and 24);
  end if;
  -- Revolut pay-me link: https only, revolut.me only (it ends up in an href).
  alter table fy.member drop constraint if exists member_revolut_url_check;
  begin
    alter table fy.member add constraint member_revolut_url_check
      check (revolut_url is null or revolut_url ~ '^https://revolut\.me/[A-Za-z0-9._-]+$');
  end;
  -- Logo URL ends up in a CSS url(): https only, no quotes, brackets or spaces.
  alter table fy.member drop constraint if exists member_avatar_url_check;
  alter table fy.member add constraint member_avatar_url_check
    check (avatar_url is null or avatar_url ~ '^https://[^\s"''<>()]+$');
  -- Birthday (day and month only). Named as "create table" names them, so a fresh build skips these.
  if not exists (select 1 from pg_constraint where conname = 'member_birth_day_check' and conrelid = 'fy.member'::regclass) then
    alter table fy.member add constraint member_birth_day_check check (birth_day between 1 and 31);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'member_birth_month_check' and conrelid = 'fy.member'::regclass) then
    alter table fy.member add constraint member_birth_month_check check (birth_month between 1 and 12);
  end if;
end $$;

-- Pre-made logos: RAY sets up to 8 per member (Supabase Storage public URLs); the member picks one.
create table if not exists fy.member_logo (
  member_id uuid not null references fy.member(id) on delete cascade,
  slot int not null check (slot between 1 and 8),
  name text not null check (char_length(btrim(name)) between 1 and 24),
  url text not null check (url ~ '^https://[^\s"''<>()]+$'),
  primary key (member_id, slot)
);

-- Claim tokens live apart from member so no page can ever read them.
create table if not exists fy.claim_link (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  league_id uuid not null references fy.league(id),
  member_id uuid not null references fy.member(id),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  expires_at timestamptz  -- null = never (pre-slice-1 links)
);
alter table fy.claim_link add column if not exists expires_at timestamptz;

create table if not exists fy.event_type (
  key text not null,
  league_id uuid not null references fy.league(id),
  label text not null,
  points_rule jsonb not null default '{"rule":"winner_takes_all"}',
  overall_weight numeric not null default 1,
  primary key (league_id, key)
);

create table if not exists fy.event (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  type_key text not null,
  played_at timestamptz not null default now(),
  entered_by uuid references fy.member(id),
  note text,
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (league_id, type_key) references fy.event_type(league_id, key)
);

create table if not exists fy.score_entry (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  event_id uuid references fy.event(id),
  member_id uuid not null references fy.member(id),
  points int not null,
  reason text not null check (reason in ('result','correction','claim')),
  created_at timestamptz not null default now()
);

create table if not exists fy.settlement (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  member_a uuid not null references fy.member(id),
  member_b uuid not null references fy.member(id),
  settled_at timestamptz not null default now(),
  recorded_by uuid references fy.member(id)
);

create table if not exists fy.iou (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  event_id uuid references fy.event(id),
  payer_id uuid not null references fy.member(id),
  payee_id uuid not null references fy.member(id),
  amount int not null check (amount > 0),
  state text not null default 'open'
    check (state in ('open','marked_paid','confirmed','disputed','settled')),
  state_changed_at timestamptz not null default now(),
  settlement_id uuid references fy.settlement(id),
  created_at timestamptz not null default now(),
  check (payer_id <> payee_id)
);

create table if not exists fy.claim (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  member_id uuid not null references fy.member(id),
  payload jsonb not null,
  state text not null default 'pending' check (state in ('pending','approved','rejected')),
  decided_by uuid references fy.member(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- Seed: one league, three event types. Re-runnable.
insert into fy.league (slug, name) values ('farmyard', 'The Farmyard')
  on conflict (slug) do nothing;
insert into fy.event_type (league_id, key, label, overall_weight)
select l.id, v.key, v.label, v.w from fy.league l,
  (values ('poker','Poker',1), ('chess','Chess',1), ('super6','Super 6',0)) as v(key,label,w)
where l.slug = 'farmyard'
on conflict do nothing;

-- 2. Views -----------------------------------------------------------------
create or replace view fy.v_members_public as
  select id, league_id, nickname, avatar, avatar_url from fy.member;

-- Every score_entry has an event (decide_claim creates one for approved points claims),
-- so standings are a sum over events of each type.
create or replace view fy.v_standings as
  select m.league_id, t.key as type_key, m.id as member_id, m.nickname, m.avatar,
         coalesce((
           select sum(s.points) from fy.score_entry s
           join fy.event e on e.id = s.event_id
           where s.member_id = m.id and e.type_key = t.key and e.league_id = m.league_id
         ), 0)::int as points
  from fy.member m
  join fy.event_type t on t.league_id = m.league_id;

create or replace view fy.v_overall as
  select s.league_id, s.member_id, s.nickname, s.avatar,
         sum(s.points * t.overall_weight)::numeric(10,2) as points
  from fy.v_standings s
  join fy.event_type t on t.league_id = s.league_id and t.key = s.type_key
  group by s.league_id, s.member_id, s.nickname, s.avatar;

-- Live IOU = still counts against the payer.
create or replace view fy.v_live_iou as
  select * from fy.iou where state in ('open','marked_paid','disputed');

-- Both money views are tk-denominated: iou.amount is buy-ins on poker events (1 buy-in = 5 tk)
-- and plain tk on corrections/claims, so each row converts by its source before summing.
create or replace view fy.v_badges as
  select m.league_id, m.id as member_id,
         coalesce((select sum(i.amount * case when e.type_key = 'poker' then 5 else 1 end)
                   from fy.v_live_iou i left join fy.event e on e.id = i.event_id
                   where i.payer_id = m.id), 0)::int as owes,
         coalesce((select sum(i.amount * case when e.type_key = 'poker' then 5 else 1 end)
                   from fy.v_live_iou i left join fy.event e on e.id = i.event_id
                   where i.payee_id = m.id), 0)::int as owed
  from fy.member m
  join fy.league l on l.id = m.league_id
  where l.public_badges;

create or replace view fy.v_netting as
  select i.league_id,
         least(i.payer_id, i.payee_id) as member_a,
         greatest(i.payer_id, i.payee_id) as member_b,
         sum((case when i.payer_id < i.payee_id then i.amount else -i.amount end)
             * case when e.type_key = 'poker' then 5 else 1 end)::int as net
  from fy.v_live_iou i left join fy.event e on e.id = i.event_id
  group by i.league_id, least(i.payer_id, i.payee_id), greatest(i.payer_id, i.payee_id);
-- net > 0 means member_a owes member_b that many tk; net < 0 the other way.

grant select on fy.v_members_public, fy.v_standings, fy.v_overall, fy.v_badges to anon, authenticated;
-- v_netting and v_live_iou are deliberately NOT granted: views run as their owner and would
-- bypass the iou row-level security. The leader reads netting through fy.netting() (Task 4).

-- 3. Functions ---------------------------------------------------------------
-- Every write goes through here. All are security definer and check the caller.

create or replace function fy.me() returns fy.member
language sql stable security definer set search_path = fy, public as $$
  select id, league_id, nickname, avatar, user_id, null::text, role, chesscom_username, created_at, revolut_url, avatar_url, setup_at,
         birth_day, birth_month, tagline, invite_email, discord_username, mobile, claimed
  from fy.member where user_id = auth.uid() limit 1;
$$;

create or replace function fy.is_leader() returns boolean
language sql stable security definer set search_path = fy, public as $$
  select exists (select 1 from fy.member where user_id = auth.uid() and role = 'leader');
$$;

-- Used by the member read policy: a policy on fy.member cannot query fy.member itself
-- (infinite recursion), so the check lives in a security-definer function.
create or replace function fy.is_member() returns boolean
language sql stable security definer set search_path = fy, public as $$
  select exists (select 1 from fy.member where user_id = auth.uid());
$$;

create or replace function fy._league() returns uuid
language sql stable set search_path = fy, public as $$
  select id from fy.league where slug = 'farmyard';
$$;

create or replace function fy._require_leader() returns fy.member
language plpgsql stable security definer set search_path = fy, public as $$
declare m fy.member;
begin
  select * into m from fy.member where user_id = auth.uid() and role = 'leader';
  if m.id is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return m;
end $$;

-- Invite-only: a new member carries the email and/or Discord username their sign-in must match.
-- Drop the old 2-arg signature so the defaulted parameters never leave two overloads behind.
drop function if exists fy.create_member(text, text);
create or replace function fy.create_member(p_nickname text, p_avatar text,
                                            p_invite_email text default null,
                                            p_discord_username text default null,
                                            p_mobile text default null) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_id uuid;
begin
  perform fy._require_leader();
  if nullif(btrim(coalesce(p_invite_email, '')), '') is null
     and nullif(btrim(coalesce(p_discord_username, '')), '') is null then
    raise exception 'give an invite email or a Discord username (at least one)' using errcode = '23514';
  end if;
  insert into fy.member (league_id, nickname, avatar, invite_email, discord_username, mobile)
  values (fy._league(), btrim(p_nickname), coalesce(p_avatar,'hen'), p_invite_email, p_discord_username, p_mobile)
  returning id into v_id;
  return v_id;
end $$;

-- Slice 1: links now expire (default 14 days). Drop the old 1-arg signature so the
-- defaulted parameter never leaves two overloads behind on a live re-run.
drop function if exists fy.issue_claim_link(uuid);
create or replace function fy.issue_claim_link(p_member_id uuid, p_days int default 14) returns text
language plpgsql security definer set search_path = fy, public as $$
declare v_token text;
begin
  perform fy._require_leader();
  -- A new link burns any older unused one for the same member.
  update fy.claim_link set used_at = now() where member_id = p_member_id and used_at is null;
  insert into fy.claim_link (member_id, league_id, expires_at)
  select id, league_id, now() + make_interval(days => p_days) from fy.member where id = p_member_id
  returning token into v_token;
  if v_token is null then raise exception 'unknown member' using errcode = 'P0002'; end if;
  return v_token;
end $$;

create or replace function fy.claim_profile(p_token text) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_member uuid; v_discord text; n int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if exists (select 1 from fy.member where user_id = auth.uid()) then
    raise exception 'already claimed a profile' using errcode = '23505';
  end if;
  -- Burn the token first, in one statement: two accounts racing on the same link cannot both pass.
  update fy.claim_link set used_at = now()
  where token = p_token and used_at is null and (expires_at is null or expires_at > now())
  returning member_id into v_member;
  if v_member is null then
    if exists (select 1 from fy.claim_link where token = p_token and used_at is null and expires_at <= now()) then
      raise exception 'link expired' using errcode = 'P0002';
    end if;
    raise exception 'link used or unknown' using errcode = 'P0002';
  end if;
  -- The Discord user id lives in auth.identities, not in the JWT.
  select provider_id into v_discord from auth.identities
  where user_id = auth.uid() and provider = 'discord' limit 1;
  update fy.member set user_id = auth.uid(), discord_id = v_discord
  where id = v_member and user_id is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'link used or unknown' using errcode = 'P0002'; end if;
  return v_member;
end $$;

-- Invite Door: the name on an unused invite, so the page can say "Welcome, <name>". Anyone holding the
-- token may read it (the token is the secret); a used or unknown token returns null.
create or replace function fy.claim_peek(p_token text) returns text
language sql stable security definer set search_path = fy, public as $$
  select m.nickname from fy.claim_link c join fy.member m on m.id = c.member_id
  where c.token = p_token and c.used_at is null and m.user_id is null
    and (c.expires_at is null or c.expires_at > now());
$$;

-- Leader replaces a member's logo palette. p_logos = [{"slot":1,"name":"Hank","url":"https://..."}, ...] (max 8).
create or replace function fy.set_member_logos(p_member uuid, p_logos jsonb) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  if not exists (select 1 from fy.member where id = p_member) then raise exception 'unknown member' using errcode = 'P0002'; end if;
  if jsonb_typeof(p_logos) <> 'array' or jsonb_array_length(p_logos) > 8 then raise exception 'up to 8 logos'; end if;
  delete from fy.member_logo where member_id = p_member;
  insert into fy.member_logo (member_id, slot, name, url)
  select p_member, (x->>'slot')::int, btrim(x->>'name'), btrim(x->>'url') from jsonb_array_elements(p_logos) x;
  -- A member whose chosen logo was removed falls back to their avatar key.
  update fy.member set avatar_url = null where id = p_member
    and avatar_url is not null and not exists (select 1 from fy.member_logo l where l.member_id = p_member and l.url = fy.member.avatar_url);
end $$;

-- Internal: no caller check. The public wrappers (void_event, poker_undo_docket) decide who may call it.
create or replace function fy._void_event(p_event uuid, p_note text default null) returns void
language plpgsql security definer set search_path = fy, public as $$
declare e fy.event;
begin
  select * into e from fy.event where id = p_event for update;
  if e.id is null then raise exception 'no such event' using errcode = 'P0002'; end if;
  if e.voided_at is not null then raise exception 'already voided'; end if;
  insert into fy.score_entry (league_id, event_id, member_id, points, reason)
  select league_id, event_id, member_id, -points, 'correction' from fy.score_entry where event_id = p_event;
  update fy.iou set state = 'settled', state_changed_at = now()
  where event_id = p_event and state in ('open','marked_paid','disputed');
  update fy.event set voided_at = now(), note = coalesce(note || ' · ', '') || 'voided' || coalesce(': ' || p_note, '')
  where id = p_event;
end $$;

create or replace function fy.void_event(p_event uuid, p_note text default null) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  perform fy._void_event(p_event, p_note);
end $$;

create or replace function fy.netting() returns setof fy.v_netting
language sql stable security definer set search_path = fy, public as $$
  select * from fy.v_netting where fy.is_leader();
$$;

create or replace function fy.recent_events(p_limit int default 10) returns setof fy.event
language sql stable security definer set search_path = fy, public as $$
  select * from fy.event where fy.is_leader() order by played_at desc limit p_limit;
$$;

-- Internal: no caller check; p_actor is recorded as entered_by. Public wrappers: record_poker_result
-- (leader only) and poker_file_docket (table initiator or leader).
create or replace function fy._record_poker_result(
  p_actor uuid, p_players jsonb, p_winner uuid, p_played_at timestamptz default now(), p_note text default null
) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_event uuid; v_total int := 0; p record; v_winner_present boolean := false;
begin
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) < 2 then
    raise exception 'need at least two players';
  end if;
  -- Checked before the duplicate count: count(distinct) skips nulls, so a missing member_id would be miscounted.
  if exists (select 1 from jsonb_array_elements(p_players) x
             where x->>'member_id' is null or x->>'buy_ins' is null) then
    raise exception 'each player needs member_id and buy_ins';
  end if;
  if (select count(distinct x->>'member_id') from jsonb_array_elements(p_players) x) <> jsonb_array_length(p_players) then
    raise exception 'a player is listed twice';
  end if;
  for p in select (x->>'member_id')::uuid as member_id, (x->>'buy_ins')::int as buy_ins
           from jsonb_array_elements(p_players) x loop
    if p.buy_ins is null or p.buy_ins <= 0 then raise exception 'buy-ins must be at least 1'; end if;
    if not exists (select 1 from fy.member where id = p.member_id and league_id = fy._league()) then
      raise exception 'unknown player %', p.member_id;
    end if;
    if p.member_id = p_winner then v_winner_present := true; end if;
    v_total := v_total + p.buy_ins;
  end loop;
  if not v_winner_present then raise exception 'winner must be one of the players'; end if;

  insert into fy.event (league_id, type_key, played_at, entered_by, note)
  values (fy._league(), 'poker', coalesce(p_played_at, now()), p_actor, p_note) returning id into v_event;

  insert into fy.score_entry (league_id, event_id, member_id, points, reason)
  values (fy._league(), v_event, p_winner, v_total, 'result');

  insert into fy.iou (league_id, event_id, payer_id, payee_id, amount)
  select fy._league(), v_event, (x->>'member_id')::uuid, p_winner, (x->>'buy_ins')::int
  from jsonb_array_elements(p_players) x
  where (x->>'member_id')::uuid <> p_winner;

  return v_event;
end $$;

create or replace function fy.record_poker_result(
  p_players jsonb, p_winner uuid, p_played_at timestamptz default now(), p_note text default null
) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member;
begin
  leader := fy._require_leader();
  return fy._record_poker_result(leader.id, p_players, p_winner, p_played_at, p_note);
end $$;

create or replace function fy.iou_transition(p_iou uuid, p_to text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; i fy.iou; ok boolean := false;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into i from fy.iou where id = p_iou for update;
  if i.id is null then raise exception 'no such IOU' using errcode = 'P0002'; end if;
  if i.state in ('confirmed','settled') then raise exception 'already closed'; end if;

  if me.role = 'leader' then
    ok := p_to in ('open','marked_paid','confirmed','disputed');
  elsif me.id = i.payer_id then
    ok := (i.state = 'open' and p_to = 'marked_paid');
  elsif me.id = i.payee_id then
    -- The payee may confirm receipt from any live state (cash changes hands in person
    -- before anyone taps Paid), but may dispute only what the payer claims to have paid.
    ok := (p_to = 'confirmed' and i.state in ('open','marked_paid','disputed'))
       or (p_to = 'disputed' and i.state = 'marked_paid');
  end if;
  if not ok then raise exception 'not allowed' using errcode = '42501'; end if;

  update fy.iou set state = p_to, state_changed_at = now() where id = p_iou;
end $$;

create or replace function fy.settle_pair(p_a uuid, p_b uuid) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_id uuid; n int;
begin
  leader := fy._require_leader();
  if p_a = p_b then raise exception 'pick two different members'; end if;
  select count(*) into n from fy.iou
  where state in ('open','marked_paid','disputed')
    and ((payer_id = p_a and payee_id = p_b) or (payer_id = p_b and payee_id = p_a));
  if n = 0 then raise exception 'nothing to square'; end if;
  insert into fy.settlement (league_id, member_a, member_b, recorded_by)
  values (fy._league(), p_a, p_b, leader.id) returning id into v_id;
  update fy.iou set state = 'settled', settlement_id = v_id, state_changed_at = now()
  where state in ('open','marked_paid','disputed')
    and ((payer_id = p_a and payee_id = p_b) or (payer_id = p_b and payee_id = p_a));
  return v_id;
end $$;

create or replace function fy.raise_claim(p_payload jsonb) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if coalesce(p_payload->>'type', '') not in ('points','iou','bug') then raise exception 'claim type must be points, iou or bug'; end if;
  if p_payload->>'type' = 'bug' and length(btrim(coalesce(p_payload->>'note', ''))) = 0 then raise exception 'say what went wrong'; end if;
  if p_payload->>'type' = 'points' and coalesce(p_payload->>'points', '') !~ '^[1-9][0-9]{0,3}$' then raise exception 'points must be a whole number, 1 to 9999'; end if;
  if p_payload->>'type' = 'iou' and coalesce(p_payload->>'amount', '') !~ '^[1-9][0-9]{0,3}$' then raise exception 'amount must be a whole number, 1 to 9999'; end if;
  insert into fy.claim (league_id, member_id, payload) values (fy._league(), me.id, p_payload) returning id into v_id;
  return v_id;
end $$;

create or replace function fy.decide_claim(p_claim uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; c fy.claim; v_event uuid;
begin
  leader := fy._require_leader();
  select * into c from fy.claim where id = p_claim and state = 'pending' for update;
  if c.id is null then raise exception 'no pending claim' using errcode = 'P0002'; end if;
  if p_approve then
    if c.payload->>'type' = 'points' then
      insert into fy.event (league_id, type_key, entered_by, note)
      values (fy._league(), c.payload->>'type_key', leader.id, 'claim ' || c.id) returning id into v_event;
      insert into fy.score_entry (league_id, event_id, member_id, points, reason)
      values (fy._league(), v_event, c.member_id, (c.payload->>'points')::int, 'claim');
    elsif c.payload->>'type' = 'iou' then
      insert into fy.iou (league_id, payer_id, payee_id, amount)
      values (fy._league(), (c.payload->>'payer_id')::uuid, (c.payload->>'payee_id')::uuid, (c.payload->>'amount')::int);
    end if;   -- a site bug report scores nothing: approving it just marks it done
  end if;
  update fy.claim set state = case when p_approve then 'approved' else 'rejected' end,
                      decided_by = leader.id, decided_at = now() where id = p_claim;
end $$;

create or replace function fy.set_league(p_public_badges boolean, p_auto_confirm_days int) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  update fy.league set public_badges = coalesce(p_public_badges, public_badges),
                      auto_confirm_days = coalesce(p_auto_confirm_days, auto_confirm_days)
  where id = fy._league();
end $$;

create or replace function fy.set_weight(p_key text, p_weight numeric) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  update fy.event_type set overall_weight = p_weight where league_id = fy._league() and key = p_key;
end $$;

create or replace function fy.auto_confirm_ious() returns int
language plpgsql security definer set search_path = fy, public as $$
declare n int;
begin
  update fy.iou i set state = 'confirmed', state_changed_at = now()
  from fy.league l
  where i.league_id = l.id and i.state = 'marked_paid'
    and i.state_changed_at < now() - make_interval(days => l.auto_confirm_days);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function fy.my_ious() returns setof fy.iou
language sql stable security definer set search_path = fy, public as $$
  select i.* from fy.iou i join fy.member m on m.user_id = auth.uid()
  where i.payer_id = m.id or i.payee_id = m.id or m.role = 'leader'
  order by i.created_at desc;
$$;

-- Expose RPCs. PostgREST only sees functions in exposed schemas; RAY adds fy to
-- API → Exposed schemas in the dashboard (Task 6).
grant execute on function fy.me, fy.is_leader, fy.is_member, fy.claim_profile, fy.claim_peek, fy.iou_transition, fy.raise_claim, fy.my_ious to authenticated;
grant execute on function fy.is_leader, fy.is_member, fy.me, fy.claim_peek to anon;
grant execute on function fy.create_member, fy.issue_claim_link, fy.set_member_logos, fy.record_poker_result, fy.void_event, fy.netting, fy.recent_events,
  fy.settle_pair, fy.decide_claim, fy.set_league, fy.set_weight to authenticated;
revoke all on function fy.auto_confirm_ious from public;

-- Nightly auto-confirm at 00:10 UTC. pg_cron upserts by job name, so this is re-runnable.
select cron.schedule('fy_auto_confirm', '10 0 * * *', $$select fy.auto_confirm_ious()$$);

-- 4. Row-level security -------------------------------------------------------
alter table fy.league enable row level security;
alter table fy.member enable row level security;
alter table fy.claim_link enable row level security;   -- no policies: nobody reads it directly
alter table fy.event_type enable row level security;
alter table fy.event enable row level security;
alter table fy.score_entry enable row level security;
alter table fy.iou enable row level security;
alter table fy.settlement enable row level security;
alter table fy.claim enable row level security;

-- Anon reads the league, event types and the views only; raw events and scores are for members.
grant select on fy.league, fy.event_type to anon, authenticated;
revoke select on fy.event, fy.score_entry from anon;
grant select on fy.event, fy.score_entry to authenticated;
grant select on fy.iou, fy.settlement, fy.claim to authenticated;
-- Column-level: every member column except discord_id, which only the leader's SQL editor sees.
-- Revoke first: a re-run over an old table-wide grant must end with the column grant only.
revoke select on fy.member from authenticated;
grant select (id, league_id, nickname, avatar, user_id, role, chesscom_username, created_at, revolut_url, avatar_url, setup_at,
  birth_day, birth_month) on fy.member to authenticated;
grant update (nickname, avatar, chesscom_username, revolut_url, avatar_url, setup_at, birth_day, birth_month) on fy.member to authenticated;
alter table fy.member_logo enable row level security;
grant select on fy.member_logo to authenticated;
drop policy if exists member_logo_read on fy.member_logo;
create policy member_logo_read on fy.member_logo for select to authenticated using (fy.is_member() or fy.is_leader());

drop policy if exists league_read on fy.league;
create policy league_read on fy.league for select using (true);
drop policy if exists event_type_read on fy.event_type;
create policy event_type_read on fy.event_type for select using (true);
drop policy if exists event_read on fy.event;
create policy event_read on fy.event for select using (true);
drop policy if exists score_read on fy.score_entry;
create policy score_read on fy.score_entry for select using (true);

-- Only people with a claimed profile (or the leader) see member rows. "authenticated" alone is
-- any Discord account on the internet, not the crew.
drop policy if exists member_read on fy.member;
create policy member_read on fy.member for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists member_update_self on fy.member;
create policy member_update_self on fy.member for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists iou_read_party on fy.iou;
create policy iou_read_party on fy.iou for select to authenticated using (
  fy.is_leader() or exists (
    select 1 from fy.member m where m.user_id = auth.uid() and (m.id = payer_id or m.id = payee_id)));

drop policy if exists settlement_read_party on fy.settlement;
create policy settlement_read_party on fy.settlement for select to authenticated using (
  fy.is_leader() or exists (
    select 1 from fy.member m where m.user_id = auth.uid() and (m.id = member_a or m.id = member_b)));

drop policy if exists claim_read_own on fy.claim;
create policy claim_read_own on fy.claim for select to authenticated using (
  fy.is_leader() or exists (select 1 from fy.member m where m.user_id = auth.uid() and m.id = member_id));
-- No insert/update/delete policies anywhere: writes happen only inside security-definer functions.

-- 5. Poker room ---------------------------------------------------------------
create table if not exists fy.poker_table (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  started_by uuid not null references fy.member(id),
  pokernow_url text,                       -- null until the initiator confirms the game link
  status text not null default 'starting'  -- starting | open | closed
    check (status in ('starting','open','closed')),
  event_id uuid references fy.event(id),   -- set when the docket is filed
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create table if not exists fy.poker_seat (
  table_id uuid not null references fy.poker_table(id) on delete cascade,
  seat_no int not null check (seat_no between 1 and 10),
  member_id uuid not null references fy.member(id),
  table_name text not null check (char_length(btrim(table_name)) between 1 and 24),
  taken_at timestamptz not null default now(),
  primary key (table_id, seat_no),
  unique (table_id, member_id)             -- one seat per member
);
-- One live table per league.
create unique index if not exists poker_one_live_table on fy.poker_table (league_id) where status <> 'closed';
-- A seat someone has picked but not yet confirmed: "HELD · name" on every screen. Short-lived; one per member.
create table if not exists fy.poker_hold (
  table_id uuid not null references fy.poker_table(id) on delete cascade,
  member_id uuid not null references fy.member(id),
  seat_no int not null check (seat_no between 1 and 10),
  expires_at timestamptz not null,
  primary key (table_id, member_id)
);

alter table fy.poker_table enable row level security;
alter table fy.poker_seat enable row level security;
alter table fy.poker_hold enable row level security;
grant select on fy.poker_table, fy.poker_seat, fy.poker_hold to authenticated;
drop policy if exists poker_hold_read on fy.poker_hold;
create policy poker_hold_read on fy.poker_hold for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists poker_table_read on fy.poker_table;
create policy poker_table_read on fy.poker_table for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists poker_seat_read on fy.poker_seat;
create policy poker_seat_read on fy.poker_seat for select to authenticated using (fy.is_member() or fy.is_leader());
-- No write policies: writes happen only inside the security-definer functions below.

-- Realtime: seats and table status fill in live. Full replica identity so DELETEs (leave seat) carry the row.
alter table fy.poker_table replica identity full;
alter table fy.poker_seat replica identity full;
alter table fy.poker_hold replica identity full;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename = 'poker_table') then
      alter publication supabase_realtime add table fy.poker_table;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename = 'poker_seat') then
      alter publication supabase_realtime add table fy.poker_seat;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename = 'poker_hold') then
      alter publication supabase_realtime add table fy.poker_hold;
    end if;
  end if;
end $$;

create or replace function fy._require_member() returns fy.member
language plpgsql stable security definer set search_path = fy, public as $$
declare m fy.member;
begin
  select * into m from fy.member where user_id = auth.uid();
  if m.id is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return m;
end $$;

-- Any member opens a table. A table left over from more than 12 hours ago is closed first.
create or replace function fy.poker_start() returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid;
begin
  me := fy._require_member();
  update fy.poker_table set status = 'closed', closed_at = now()
  where league_id = me.league_id and status <> 'closed' and created_at < now() - interval '12 hours';
  begin
    insert into fy.poker_table (league_id, started_by) values (me.league_id, me.id) returning id into v_id;
  exception when unique_violation then
    raise exception 'a table is already open' using errcode = '23505';
  end;
  return v_id;
end $$;

create or replace function fy.poker_set_link(p_table uuid, p_url text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table; v_url text := btrim(coalesce(p_url, ''));
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.started_by <> me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  if t.status = 'closed' then raise exception 'table is closed'; end if;
  -- The link is opened in members' browsers: only a real PokerNow game address gets through.
  if v_url !~ '^https://(www\.)?pokernow\.(com|club)/games/[A-Za-z0-9_-]+([/?#].*)?$' then
    raise exception 'that is not a PokerNow game link';
  end if;
  update fy.poker_table set pokernow_url = v_url, status = 'open' where id = p_table;
  -- Opening seats nobody: the initiator takes a seat through the TAKE THE SEAT card (poker_take_seat) like every member.
end $$;

-- Reserves the seat at once (so two members cannot take it); the client opens the returned link after its countdown.
create or replace function fy.poker_take_seat(p_table uuid, p_seat int, p_table_name text) returns text
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table; v_name text := btrim(coalesce(p_table_name, ''));
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.status <> 'open' then raise exception 'table is not open'; end if;
  if p_seat is null or p_seat not between 1 and 10 then raise exception 'seats run 1 to 10'; end if;
  if char_length(v_name) not between 1 and 24 then raise exception 'table name must be 1 to 24 characters'; end if;
  if exists (select 1 from fy.poker_seat where table_id = p_table and member_id = me.id) then
    raise exception 'you already have a seat';
  end if;
  if exists (select 1 from fy.poker_seat where table_id = p_table and seat_no = p_seat) then
    raise exception 'that seat is taken';
  end if;
  if exists (select 1 from fy.poker_hold where table_id = p_table and seat_no = p_seat and member_id <> me.id and expires_at > now()) then
    raise exception 'that seat is held';
  end if;
  insert into fy.poker_seat (table_id, seat_no, member_id, table_name) values (p_table, p_seat, me.id, v_name);
  delete from fy.poker_hold where table_id = p_table and member_id = me.id;
  return t.pokernow_url;
end $$;

-- Picking a seat (opening the TAKE THE SEAT card) holds it for 45 seconds; picking another seat moves the hold.
create or replace function fy.poker_hold_seat(p_table uuid, p_seat int) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table;
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.status <> 'open' then raise exception 'table is not open'; end if;
  if p_seat is null or p_seat not between 1 and 10 then raise exception 'seats run 1 to 10'; end if;
  if exists (select 1 from fy.poker_seat where table_id = p_table and member_id = me.id) then raise exception 'you already have a seat'; end if;
  if exists (select 1 from fy.poker_seat where table_id = p_table and seat_no = p_seat) then raise exception 'that seat is taken'; end if;
  if exists (select 1 from fy.poker_hold where table_id = p_table and seat_no = p_seat and member_id <> me.id and expires_at > now()) then
    raise exception 'that seat is held';
  end if;
  delete from fy.poker_hold where table_id = p_table and expires_at <= now();
  insert into fy.poker_hold (table_id, member_id, seat_no, expires_at) values (p_table, me.id, p_seat, now() + interval '45 seconds')
  on conflict (table_id, member_id) do update set seat_no = excluded.seat_no, expires_at = excluded.expires_at;
end $$;

create or replace function fy.poker_release_hold(p_table uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  delete from fy.poker_hold where table_id = p_table and member_id = me.id;
end $$;

create or replace function fy.poker_leave_seat(p_table uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  delete from fy.poker_seat where table_id = p_table and member_id = me.id;
end $$;

-- One game at a time, and any member may CLOSE it. If two or more players sat down, the docket must be
-- filed first (the leader may still close an unfiled table to unstick a night). A table with one player
-- or none closes freely: there is no game to record (RAY, 17 Nov).
create or replace function fy.poker_close(p_table uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table; v_filed boolean;
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.status = 'closed' then return; end if;
  select exists (select 1 from fy.event e where e.id = t.event_id and e.voided_at is null) into v_filed;
  if not v_filed and me.role <> 'leader' and (select count(*) from fy.poker_seat where table_id = p_table) > 1 then
    raise exception 'file the docket before closing the game';
  end if;
  -- Seat rows stay as the night's record; a closed table simply stops being the live one.
  update fy.poker_table set status = 'closed', closed_at = coalesce(closed_at, now()) where id = p_table;
  delete from fy.poker_hold where table_id = p_table;
end $$;

create or replace function fy.poker_file_docket(p_table uuid, p_players jsonb, p_winner uuid) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table; v_event uuid; v_live boolean;
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.started_by <> me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  if t.status <> 'open' then raise exception 'table is not open'; end if;
  if t.event_id is not null then
    select voided_at is null into v_live from fy.event where id = t.event_id;
    if v_live then raise exception 'docket already filed'; end if;
  end if;
  if jsonb_typeof(p_players) <> 'array' then raise exception 'need at least two players'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_players) x
    where not exists (select 1 from fy.poker_seat s where s.table_id = p_table and s.member_id::text = x->>'member_id')
  ) then raise exception 'every player must be seated at this table'; end if;
  v_event := fy._record_poker_result(me.id, p_players, p_winner, now(), 'poker night');
  update fy.poker_table set event_id = v_event where id = p_table;
  return v_event;
end $$;

-- Filer or leader, within 15 minutes of filing. Edit = undo + file again.
create or replace function fy.poker_undo_docket(p_table uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; t fy.poker_table; e fy.event;
begin
  me := fy._require_member();
  select * into t from fy.poker_table where id = p_table for update;
  if t.id is null then raise exception 'no such table' using errcode = 'P0002'; end if;
  if t.event_id is null then raise exception 'no docket filed'; end if;
  select * into e from fy.event where id = t.event_id;
  if e.entered_by is distinct from me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  if e.voided_at is null then
    if e.created_at < now() - interval '15 minutes' then raise exception 'the 15 minutes to change this docket are up'; end if;
    perform fy._void_event(e.id, 'docket undone');
  end if;
  update fy.poker_table set event_id = null where id = p_table;
end $$;

-- The live table and its seats, or null. Joined here so the page needs one call (and one refetch per Realtime ping).
create or replace function fy.poker_current() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare t fy.poker_table;
begin
  if not (fy.is_member() or fy.is_leader()) then return null; end if;
  select * into t from fy.poker_table
  where league_id = fy._league() and status <> 'closed' and created_at > now() - interval '12 hours'
  order by created_at desc limit 1;
  if t.id is null then return null; end if;
  return jsonb_build_object(
    'id', t.id, 'status', t.status, 'started_by', t.started_by, 'pokernow_url', t.pokernow_url,
    'event_id', t.event_id, 'created_at', t.created_at,
    'seats', coalesce((
      select jsonb_agg(jsonb_build_object('seat_no', s.seat_no, 'member_id', s.member_id, 'table_name', s.table_name,
                                          'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url) order by s.seat_no)
      from fy.poker_seat s join fy.member m on m.id = s.member_id where s.table_id = t.id), '[]'::jsonb),
    'holds', coalesce((
      select jsonb_agg(jsonb_build_object('seat_no', h.seat_no, 'member_id', h.member_id, 'nickname', m.nickname, 'expires_at', h.expires_at) order by h.seat_no)
      from fy.poker_hold h join fy.member m on m.id = h.member_id where h.table_id = t.id and h.expires_at > now()), '[]'::jsonb));
end $$;

-- League ranking for a season window. p_skip drops one event (to rank "before the latest night").
-- Units are buy-ins; the client multiplies by the £ per buy-in.
create or replace function fy._poker_ranking(p_from timestamptz, p_to timestamptz, p_skip uuid)
returns table (member_id uuid, played int, won int, buyins int, points int, net int, rank int)
language sql stable security definer set search_path = fy, public as $$
  with nights as (
    select e.id, sc.member_id as winner, sc.points as pot,
           coalesce((select sum(i.amount) from fy.iou i where i.event_id = e.id), 0)::int as paid_in
    from fy.event e
    join fy.score_entry sc on sc.event_id = e.id and sc.reason = 'result'
    where e.league_id = fy._league() and e.type_key = 'poker' and e.voided_at is null
      and e.played_at >= p_from and e.played_at < p_to and e.id is distinct from p_skip
  ), lines as (
    select i.payer_id as mid, i.amount as bi, false as w, -i.amount as nt, 0 as pts
    from nights n join fy.iou i on i.event_id = n.id
    union all
    select n.winner, n.pot - n.paid_in, true, n.paid_in, n.pot from nights n
  ), agg as (
    select l.mid, count(*)::int as g_played, (count(*) filter (where l.w))::int as g_won,
           sum(l.bi)::int as g_buyins, sum(l.pts)::int as g_points, sum(l.nt)::int as g_net
    from lines l group by l.mid
  )
  select a.mid, a.g_played, a.g_won, a.g_buyins, a.g_points, a.g_net,
         (row_number() over (order by case when a.g_won > 0 then a.g_buyins::numeric / a.g_won end asc nulls last,
                                      a.g_won desc, a.g_buyins asc, a.g_net desc, m.nickname))::int
  from agg a join fy.member m on m.id = a.mid;
$$;

-- Poker League Board, plus the caller's fileable dockets from the last 15 minutes (for Edit / Undo).
-- The season window defaults to Season 1, Oct to Dec 2026 (hard-coded for now; tests pass their own).
create or replace function fy.poker_board(p_from timestamptz default '2026-10-01', p_to timestamptz default '2027-01-01') returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; v_from timestamptz := p_from; v_to timestamptz := p_to;
        v_latest uuid; v_games int; v_rows jsonb; v_recent jsonb;
begin
  if not (fy.is_member() or fy.is_leader()) then return null; end if;
  select * into me from fy.member where user_id = auth.uid();
  select e.id into v_latest from fy.event e
  join fy.score_entry sc on sc.event_id = e.id and sc.reason = 'result'
  where e.league_id = fy._league() and e.type_key = 'poker' and e.voided_at is null and e.played_at >= v_from and e.played_at < v_to
  order by e.played_at desc, e.created_at desc limit 1;
  select count(*)::int into v_games from fy.event e
  join fy.score_entry sc on sc.event_id = e.id and sc.reason = 'result'
  where e.league_id = fy._league() and e.type_key = 'poker' and e.voided_at is null and e.played_at >= v_from and e.played_at < v_to;

  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', r.member_id, 'nickname', m.nickname, 'avatar', m.avatar, 'played', r.played, 'won', r.won,
           'buyins', r.buyins, 'points', r.points, 'net', r.net, 'rank', r.rank, 'prev_rank', p.rank) order by r.rank), '[]'::jsonb)
  into v_rows
  from fy._poker_ranking(v_from, v_to, null) r
  join fy.member m on m.id = r.member_id
  left join fy._poker_ranking(v_from, v_to, v_latest) p on p.member_id = r.member_id;

  select coalesce(jsonb_agg(q.x order by q.x->>'filed_at' desc), '[]'::jsonb) into v_recent from (
    select jsonb_build_object(
      'event_id', e.id, 'table_id', pt.id, 'filed_at', e.created_at,
      'left_secs', floor(extract(epoch from e.created_at + interval '15 minutes' - now()))::int,
      'winner_id', sc.member_id, 'winner', wm.nickname,
      'others', coalesce((select string_agg(m2.nickname, ', ' order by m2.nickname)
                          from fy.iou i join fy.member m2 on m2.id = i.payer_id where i.event_id = e.id), ''),
      'picks', (select jsonb_object_agg(l.mid, l.bi) from (
                  select i.payer_id as mid, i.amount as bi from fy.iou i where i.event_id = e.id
                  union all
                  select sc.member_id, sc.points - coalesce((select sum(i.amount) from fy.iou i where i.event_id = e.id), 0)::int) l)
    ) as x
    from fy.event e
    join fy.poker_table pt on pt.event_id = e.id
    join fy.score_entry sc on sc.event_id = e.id and sc.reason = 'result'
    join fy.member wm on wm.id = sc.member_id
    where e.voided_at is null and e.created_at > now() - interval '15 minutes'
      and (e.entered_by = me.id or me.role = 'leader')
  ) q;

  return jsonb_build_object('games', v_games,
    'buyins', coalesce((select sum((x->>'buyins')::int) from jsonb_array_elements(v_rows) x), 0),
    'rows', v_rows, 'recent', v_recent);
end $$;

-- Who owes whom across the league, from live poker IOUs (amounts in buy-ins). With badges switched off
-- a member sees only their own debts; the leader always sees all.
create or replace function fy.poker_debts() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; v_public boolean;
begin
  if not (fy.is_member() or fy.is_leader()) then return null; end if;
  select * into me from fy.member where user_id = auth.uid();
  select public_badges into v_public from fy.league where id = fy._league();
  return coalesce((
    select jsonb_agg(z.d order by (z.d->>'total')::int desc, z.d->>'nickname') from (
      select jsonb_build_object('payer_id', g.payer_id, 'nickname', pm.nickname, 'total', sum(g.amt)::int,
               'to', jsonb_agg(jsonb_build_object('payee_id', g.payee_id, 'nickname', qm.nickname, 'amount', g.amt) order by qm.nickname)) as d
      from (
        select i.payer_id, i.payee_id, sum(i.amount)::int as amt
        from fy.v_live_iou i
        join fy.event e on e.id = i.event_id and e.type_key = 'poker'
        where i.league_id = fy._league() and (v_public or me.role = 'leader' or i.payer_id = me.id)
        group by i.payer_id, i.payee_id
      ) g
      join fy.member pm on pm.id = g.payer_id
      join fy.member qm on qm.id = g.payee_id
      group by g.payer_id, pm.nickname
    ) z), '[]'::jsonb);
end $$;

-- Poker Room feeds. Rows are written by the poker-feeds Edge Function (service role, daily); members read them.
-- Scandal Sheet: five controversy / bad-behaviour stories, each with the article's own og:image (hotlinked).
create table if not exists fy.poker_news (
  league_id uuid not null references fy.league(id),
  rank int not null check (rank between 1 and 5),
  title text not null,
  note text,
  about text,
  source text not null,
  url text not null check (url ~ '^https://[^\s"''<>()]+$'),
  image_url text check (image_url is null or image_url ~ '^https://[^\s"''<>()]+$'),
  published_on date,
  fetched_at timestamptz not null default now(),
  primary key (league_id, rank)
);
-- Poker School: five YouTube videos of five minutes or less, ranked by views.
create table if not exists fy.poker_video (
  league_id uuid not null references fy.league(id),
  rank int not null check (rank between 1 and 5),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null,
  channel text,
  tag text,
  duration_secs int check (duration_secs is null or duration_secs between 1 and 300),
  views bigint,
  fetched_at timestamptz not null default now(),
  primary key (league_id, rank)
);
alter table fy.poker_news enable row level security;
alter table fy.poker_video enable row level security;
grant select on fy.poker_news, fy.poker_video to authenticated;
drop policy if exists poker_news_read on fy.poker_news;
create policy poker_news_read on fy.poker_news for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists poker_video_read on fy.poker_video;
create policy poker_video_read on fy.poker_video for select to authenticated using (fy.is_member() or fy.is_leader());

-- Day-one content (from the 11 Oct design) so the modules are never empty. The function overwrites it.
insert into fy.poker_news (league_id, rank, title, note, about, source, url, image_url, published_on)
select fy._league(), v.* from (values
  (1, 'Superuser scandal: hacked poker tools let a cheat see high-stakes hole cards', 'Jurojin, one of two compromised apps, apologises and explains how its updates were tampered with.', 'Jurojin & IntuitiveTables · high-stakes online', 'PokerNews', 'https://www.pokernews.com/news/2026/10/jurojin-speaks-after-superuser-scandal-52575.htm', null::text, date '2026-10-09'),
  (2, 'Paul Gregg accused of using malware to read opponents'' cards', 'CoinPoker says it banned the account and confiscated over $100k. Nothing has been proven.', 'Paul Gregg · CoinPoker', 'Card Player', 'https://www.cardplayer.com/poker-news/1755297-canadian-high-stakes-online-poker-player-accused-of-cheating', null, date '2026-10-04'),
  (3, 'Poker sites were warned about the suspect account, reports say', 'Two sites had been alerted before the scandal went public, according to new reporting.', 'Superuser scandal · online sites', 'PokerNews', 'https://www.pokernews.com/news/2026/10/poker-sites-warned-about-superuser-account-52532.htm', null, date '2026-10-02'),
  (4, 'ACR boss Phil Nagy responds, launches "Screen Shield"', 'New feature hides tables from screen-capture tools like those used in the attack.', 'Phil Nagy · ACR Poker / WPN', 'Poker.org', 'https://www.poker.org/latest-news/acr-poker-ceo-issues-statement-on-cheating-scandal-unveils-screen-shield-a83tR4U7T3p2/', null, date '2026-10-02'),
  (5, 'Ren Lin made WPT Global ambassador after RTA ghosting case', 'Chip Race hosts Dara O''Kearney and David Lappin quit their WPT Global roles in protest.', 'Ren Lin · WPT Global', 'VIP Grinders', 'https://www.vip-grinders.com/news/top-poker-cheating-scandals/', null, date '2026-01-15')
) as v(rank, title, note, about, source, url, image_url, published_on)
on conflict (league_id, rank) do nothing;
insert into fy.poker_video (league_id, rank, youtube_id, title, channel, tag)
select fy._league(), v.* from (values
  (1, '8Tj7jJyOiU0', 'The Most Controversial Poker Hand I''ve Ever Seen!', 'APT High Roller · dealer mistake', 'Controversial'),
  (2, 'LcSksyrTQzU', '6 Intermediate Poker Leaks (+ Fixes!)', '', 'Intermediate'),
  (3, 'GMGwQMQCAu0', 'The Craziest Poker Hand Ever????', 'Rob Yong vs Ryan Feldman', 'Crazy hand'),
  (4, '3JfDDf3hOK8', '8 Advanced Poker Tips for Preflop', '', 'Intermediate'),
  (5, 'hs8xW-c0bgA', 'Most Hilarious Poker Hands · EPT Monte Carlo 2019', 'PokerStars', 'Funny')
) as v(rank, youtube_id, title, channel, tag)
on conflict (league_id, rank) do nothing;

create or replace function fy.poker_feeds() returns jsonb
language sql stable security definer set search_path = fy, public as $$
  select case when fy.is_member() or fy.is_leader() then jsonb_build_object(
    'news', coalesce((select jsonb_agg(to_jsonb(n) - 'league_id' order by n.rank) from fy.poker_news n where n.league_id = fy._league()), '[]'::jsonb),
    'videos', coalesce((select jsonb_agg(to_jsonb(v) - 'league_id' order by v.rank) from fy.poker_video v where v.league_id = fy._league()), '[]'::jsonb))
  end;
$$;

grant execute on function fy.poker_start, fy.poker_set_link, fy.poker_take_seat, fy.poker_hold_seat, fy.poker_release_hold, fy.poker_leave_seat, fy.poker_close,
  fy.poker_file_docket, fy.poker_undo_docket, fy.poker_current, fy.poker_board, fy.poker_debts, fy.poker_feeds to authenticated;
-- Internals: callable only from the security-definer wrappers above.
revoke all on function fy._record_poker_result, fy._void_event, fy._poker_ranking, fy._require_member from public;

-- 6. The Humidor -------------------------------------------------------------
-- The members' cigar club. A round: members send their taste (collecting) -> the leader posts three
-- options (ranking) -> members rank them 3/2/1 -> the leader closes the ranking (paying) -> members pay
-- their share -> the leader places the order (closed, and the round moves to the archive).
-- Contract: handoff/2026-10-24-humidor (README + design/humidor-club.js). Pages poll humidor_current()
-- every 5 s, so there is no Realtime publication and no table grants: reads go through the two read RPCs.

-- Landing-page stage pin, league-wide: null follows the round, otherwise card 0-4. Survives new rounds.
alter table fy.league add column if not exists humidor_stage smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'league_humidor_stage_check' and conrelid = 'fy.league'::regclass) then
    alter table fy.league add constraint league_humidor_stage_check check (humidor_stage between 0 and 4);
  end if;
end $$;

create table if not exists fy.humidor_round (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  n int not null,                                   -- round number, per league
  status text not null default 'collecting' check (status in ('collecting','ranking','paying','closed')),
  options jsonb not null default '[]' check (jsonb_typeof(options) = 'array'),
                                                    -- [{name,size,price,shop,url,note,img,origin,wrapper,strength,notes}] x3
  winner int,                                       -- index into options
  share_gbp numeric(6,2),
  revolut_url text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
-- One open round per league.
create unique index if not exists humidor_round_one_open on fy.humidor_round (league_id) where status <> 'closed';
-- A member's taste for the round ("votes" in the prototype).
create table if not exists fy.humidor_pref (
  round_id uuid references fy.humidor_round(id) on delete cascade,
  member_id uuid references fy.member(id),
  prefs jsonb not null,   -- {size,time,strength,wr:[from,to],flavour:[],origin,budget,sizePrefs:{minR,maxR,maxT,shape}}
  at timestamptz not null default now(),
  primary key (round_id, member_id)
);
create table if not exists fy.humidor_ballot (
  round_id uuid references fy.humidor_round(id) on delete cascade,
  member_id uuid references fy.member(id),
  rank int[] not null,    -- option indexes, best first
  at timestamptz not null default now(),
  primary key (round_id, member_id)
);
-- Member says sent (pending), leader confirms. No row = not paid, so not in the order.
create table if not exists fy.humidor_pay (
  round_id uuid references fy.humidor_round(id) on delete cascade,
  member_id uuid references fy.member(id),
  state text not null check (state in ('pending','confirmed')),
  at timestamptz not null default now(),
  primary key (round_id, member_id)
);

alter table fy.humidor_round enable row level security;
alter table fy.humidor_pref enable row level security;
alter table fy.humidor_ballot enable row level security;
alter table fy.humidor_pay enable row level security;
-- No grants and no policies: nobody reads or writes these tables directly.
revoke all on fy.humidor_round, fy.humidor_pref, fy.humidor_ballot, fy.humidor_pay from anon, authenticated;

-- Internal: the first price in a free-text price ("£12.50", "10-15", "£ 9"), or null ("ask").
create or replace function fy._gbp(p text) returns numeric
language sql immutable set search_path = fy, public as $$
  select substring(btrim(p) from '^£?\s*(\d+(?:\.\d{1,2})?)')::numeric;
$$;

-- Internal: the league's open round, locked, if its status is one the caller allows; otherwise "not now".
create or replace function fy._humidor_round(p_league uuid, p_need text[]) returns fy.humidor_round
language plpgsql security definer set search_path = fy, public as $$
declare r fy.humidor_round;
begin
  select * into r from fy.humidor_round where league_id = p_league and status <> 'closed' for update;
  if r.id is null or not (r.status = any (p_need)) then
    raise exception 'not now' using errcode = '55000';
  end if;
  return r;
end $$;

-- Internal: points per option for a round. 1st = 3, 2nd = 2, 3rd = 1; firsts counts the 1st places.
-- Every option index appears, with 0 when nobody ranked it.
create or replace function fy._humidor_points(p_round uuid)
returns table (opt int, pts int, firsts int)
language sql stable security definer set search_path = fy, public as $$
  select g.i, coalesce(s.p, 0), coalesce(s.f, 0)
  from fy.humidor_round r
  cross join lateral generate_series(0, jsonb_array_length(r.options) - 1) g(i)
  left join (
    select e.o, sum(4 - e.pos)::int as p, (count(*) filter (where e.pos = 1))::int as f
    from fy.humidor_ballot b
    cross join lateral unnest(b.rank) with ordinality e(o, pos)
    where b.round_id = p_round
    group by e.o
  ) s on s.o = g.i
  where r.id = p_round;
$$;

-- Leader: open the next round. Its number is the league's highest so far plus one.
create or replace function fy.humidor_open_round() returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid;
begin
  me := fy._require_leader();
  begin
    insert into fy.humidor_round (league_id, n)
    select me.league_id, coalesce(max(n), 0) + 1 from fy.humidor_round where league_id = me.league_id
    returning id into v_id;
  exception when unique_violation then
    raise exception 'a round is already open' using errcode = '23505';
  end;
  return v_id;
end $$;

-- Member: send or replace my taste for the round. Only while collecting.
create or replace function fy.humidor_submit_prefs(p_prefs jsonb) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_member();
  r := fy._humidor_round(me.league_id, array['collecting']);
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' or octet_length(p_prefs::text) >= 4096 then
    raise exception 'your taste must be a JSON object under 4 KB' using errcode = '22023';
  end if;
  insert into fy.humidor_pref (round_id, member_id, prefs) values (r.id, me.id, p_prefs)
  on conflict (round_id, member_id) do update set prefs = excluded.prefs, at = now();
end $$;

-- Leader: post the three options. Moves the round to ranking and clears its ballots (they ranked other options).
-- Names and notes are stored as given (the pages escape them); url and img end up in href / src, so they
-- must be empty or https with no quotes, brackets or spaces.
create or replace function fy.humidor_post_options(p_options jsonb) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['collecting', 'ranking']);
  if p_options is null or jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) <> 3 then
    raise exception 'post exactly three options' using errcode = '22023';
  end if;
  if octet_length(p_options::text) >= 16384 then
    raise exception 'the three options must be under 16 KB' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_options) x
             where jsonb_typeof(x) <> 'object' or coalesce(btrim(x->>'name'), '') = '') then
    raise exception 'every option needs a name' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_options) x
             where coalesce(x->>'url', '') !~ '^(https://[^\s"''<>()]+)?$'
                or coalesce(x->>'img', '') !~ '^(https://[^\s"''<>()]+)?$') then
    raise exception 'links and photos must be https addresses' using errcode = '22023';
  end if;
  update fy.humidor_round set options = p_options, status = 'ranking', winner = null where id = r.id;
  delete from fy.humidor_ballot where round_id = r.id;
end $$;

-- Leader: back from ranking to collecting (to take more tastes before posting again).
create or replace function fy.humidor_reopen_collect() returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['ranking']);
  update fy.humidor_round set status = 'collecting' where id = r.id;
end $$;

-- Member who sent a taste this round: rank the options, best first, as a permutation of 0..n-1. Editable until closed.
create or replace function fy.humidor_cast_ranking(p_rank int[]) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round; v_n int;
begin
  me := fy._require_member();
  r := fy._humidor_round(me.league_id, array['ranking']);
  if not exists (select 1 from fy.humidor_pref where round_id = r.id and member_id = me.id) then
    raise exception 'only members who sent their taste this round can rank' using errcode = '42501';
  end if;
  v_n := jsonb_array_length(r.options);
  if p_rank is null or array_ndims(p_rank) is distinct from 1 or cardinality(p_rank) <> v_n
     or (select array_agg(x order by x) from unnest(p_rank) x)
        is distinct from (select array_agg(i order by i) from generate_series(0, v_n - 1) i) then
    raise exception 'rank each option exactly once' using errcode = '22023';
  end if;
  insert into fy.humidor_ballot (round_id, member_id, rank) values (r.id, me.id, p_rank)
  on conflict (round_id, member_id) do update set rank = excluded.rank, at = now();
end $$;

-- Leader: close the ranking. Winner = most points, then most firsts, then the lowest option index
-- (as leader() in humidor-club.js). The share defaults to the winner's price. Returns the winner.
create or replace function fy.humidor_close_ranking() returns int
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round; v_win int; v_share numeric;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['ranking']);
  select p.opt into v_win from fy._humidor_points(r.id) p order by p.pts desc, p.firsts desc, p.opt asc limit 1;
  v_share := fy._gbp(r.options -> v_win ->> 'price');
  if v_share >= 10000 then v_share := null; end if;   -- does not fit numeric(6,2): the leader sets it by hand
  update fy.humidor_round set winner = v_win, share_gbp = v_share, status = 'paying' where id = r.id;
  return v_win;
end $$;

-- Leader: the share per member and the Revolut link members pay to. Null clears either.
create or replace function fy.humidor_set_pay(p_share numeric, p_url text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['paying']);
  if p_share is not null and round(p_share, 2) not between 0 and 9999.99 then
    raise exception 'the share must be £0 to £9999.99' using errcode = '22023';
  end if;
  if p_url is not null and p_url !~ '^https://revolut\.me/[A-Za-z0-9._-]+$' then
    raise exception 'that is not a revolut.me link' using errcode = '22023';
  end if;
  update fy.humidor_round set share_gbp = round(p_share, 2), revolut_url = p_url where id = r.id;
end $$;

-- Member who sent a taste this round: "I've paid". Pending until the leader confirms; never undoes a confirmation.
create or replace function fy.humidor_mark_paid() returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_member();
  r := fy._humidor_round(me.league_id, array['paying']);
  if not exists (select 1 from fy.humidor_pref where round_id = r.id and member_id = me.id) then
    raise exception 'only members who sent their taste this round can pay in' using errcode = '42501';
  end if;
  insert into fy.humidor_pay (round_id, member_id, state) values (r.id, me.id, 'pending')
  on conflict (round_id, member_id) do nothing;
end $$;

-- Leader: the money landed (true) or it did not (false: the member is back to not paid).
create or replace function fy.humidor_confirm_paid(p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['paying']);
  if p_on is null then raise exception 'say true or false' using errcode = '22023'; end if;
  if p_on then
    if not exists (select 1 from fy.member where id = p_member and league_id = me.league_id) then
      raise exception 'unknown member' using errcode = 'P0002';
    end if;
    insert into fy.humidor_pay (round_id, member_id, state) values (r.id, p_member, 'confirmed')
    on conflict (round_id, member_id) do update set state = 'confirmed', at = now();
  else
    delete from fy.humidor_pay where round_id = r.id and member_id = p_member;
  end if;
end $$;

-- Leader: order placed. The round closes and moves to the archive; unpaid voters are simply not in it.
create or replace function fy.humidor_place_order() returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  me := fy._require_leader();
  r := fy._humidor_round(me.league_id, array['paying']);
  update fy.humidor_round set status = 'closed', closed_at = now() where id = r.id;
end $$;

-- Leader: pin the landing page's "How a round works" card (0-4), or null to follow the round. Any time.
create or replace function fy.humidor_set_stage(p_stage int) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_leader();
  if p_stage is not null and p_stage not between 0 and 4 then
    raise exception 'the stage runs 0 to 4' using errcode = '22023';
  end if;
  update fy.league set humidor_stage = p_stage where id = me.league_id;
end $$;

-- Members: { stage, round }. stage = the league pin (null = follow the round); round = the open round
-- with everyone's prefs, ballots and pays, or null. Null for anyone without a profile.
create or replace function fy.humidor_current() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; r fy.humidor_round;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  select * into r from fy.humidor_round where league_id = me.league_id and status <> 'closed' limit 1;
  return jsonb_build_object(
    'stage', (select l.humidor_stage from fy.league l where l.id = me.league_id),
    'round', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'n', r.n, 'status', r.status, 'options', r.options, 'winner', r.winner,
      'share_gbp', r.share_gbp, 'revolut_url', r.revolut_url, 'opened_at', r.opened_at,
      'prefs', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', p.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
                                            'avatar_url', m.avatar_url, 'prefs', p.prefs, 'at', p.at) order by p.at)
        from fy.humidor_pref p join fy.member m on m.id = p.member_id where p.round_id = r.id), '[]'::jsonb),
      'ballots', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', b.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
                                            'avatar_url', m.avatar_url, 'rank', to_jsonb(b.rank), 'at', b.at) order by b.at)
        from fy.humidor_ballot b join fy.member m on m.id = b.member_id where b.round_id = r.id), '[]'::jsonb),
      'pays', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', y.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
                                            'avatar_url', m.avatar_url, 'state', y.state, 'at', y.at) order by y.at)
        from fy.humidor_pay y join fy.member m on m.id = y.member_id where y.round_id = r.id), '[]'::jsonb)
    ) end);
end $$;

-- Members: closed rounds, newest first, with the final points per option. Null for anyone without a profile.
create or replace function fy.humidor_archive() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'n', r.n, 'closed_at', r.closed_at, 'options', r.options, 'winner', r.winner,
             'voters', (select count(*) from fy.humidor_pref p where p.round_id = r.id),
             'points', (select coalesce(jsonb_agg(x.pts order by x.opt), '[]'::jsonb) from fy._humidor_points(r.id) x)
           ) order by r.closed_at desc, r.n desc)
    from fy.humidor_round r where r.league_id = me.league_id and r.status = 'closed'), '[]'::jsonb);
end $$;

grant execute on function fy.humidor_open_round, fy.humidor_submit_prefs, fy.humidor_post_options, fy.humidor_reopen_collect,
  fy.humidor_cast_ranking, fy.humidor_close_ranking, fy.humidor_set_pay, fy.humidor_mark_paid, fy.humidor_confirm_paid,
  fy.humidor_place_order, fy.humidor_set_stage, fy.humidor_current, fy.humidor_archive to authenticated;
-- Internals: callable only from the security-definer functions above.
revoke all on function fy._gbp, fy._humidor_round, fy._humidor_points from public;

-- 8. Slice 1 — the spine ------------------------------------------------------

-- Tagline on the member card (Profile header). Self-set like nickname.
-- (Column added with the member alters in section 1, so fy.me() validates on a live re-run.)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'member_tagline_check' and conrelid = 'fy.member'::regclass) then
    alter table fy.member add constraint member_tagline_check check (tagline is null or char_length(btrim(tagline)) <= 80);
  end if;
end $$;
grant select (tagline) on fy.member to authenticated;
grant update (tagline) on fy.member to authenticated;

-- Linked accounts (0.2 New User Set-up / 3.0 Profile). Owner + leader read; writes via fy.set_my_links.
create table if not exists fy.member_link (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references fy.member(id) on delete cascade,
  provider text not null check (provider in ('discord','revolut','steam','chesscom','spotify')),
  handle text not null check (char_length(btrim(handle)) between 1 and 120),
  verified_at timestamptz,
  enabled boolean not null default true,
  unique (member_id, provider)
);
alter table fy.member_link enable row level security;
grant select on fy.member_link to authenticated;
drop policy if exists member_link_own on fy.member_link;
create policy member_link_own on fy.member_link for select to authenticated using (
  fy.is_leader() or exists (select 1 from fy.member m where m.user_id = auth.uid() and m.id = member_id));

-- A member replaces their own links in one call. The Revolut handle doubles as the pay-me URL.
create or replace function fy.set_my_links(p_links jsonb) returns void
language plpgsql security definer set search_path = fy, public as $$
declare v_me uuid; lnk jsonb;
begin
  select id into v_me from fy.member where user_id = auth.uid();
  if v_me is null then raise exception 'not a member' using errcode = '42501'; end if;
  if jsonb_typeof(p_links) <> 'array' or jsonb_array_length(p_links) > 8 then raise exception 'up to 8 links'; end if;
  for lnk in select * from jsonb_array_elements(p_links) loop
    if lnk->>'provider' not in ('discord','revolut','steam','chesscom','spotify') then
      raise exception 'unknown provider %', coalesce(lnk->>'provider', 'null');
    end if;
    if char_length(btrim(coalesce(lnk->>'handle', ''))) = 0 then raise exception 'empty handle'; end if;
  end loop;
  delete from fy.member_link where member_id = v_me;
  insert into fy.member_link (member_id, provider, handle, enabled)
  select v_me, x->>'provider', btrim(x->>'handle'), coalesce((x->>'enabled')::boolean, true)
  from jsonb_array_elements(p_links) x;
  update fy.member set revolut_url = (
    select l.handle from fy.member_link l
    where l.member_id = v_me and l.provider = 'revolut' and l.enabled limit 1)
  where id = v_me;
end $$;
grant execute on function fy.set_my_links to authenticated;

-- Rooms registry: drives the sidebar on every page. grp = nav group; parent_id = sub-nav rows.
-- status: ship = built page · stub = mounts room.html · later = hidden · live = external/legacy page · hidden = URL only.
create table if not exists fy.room (
  id text primary key,
  label text not null,
  path text not null,
  icon text not null,
  status text not null check (status in ('ship','stub','later','live','hidden')),
  grp text not null check (grp in ('home','leagues','beta','next')),
  parent_id text references fy.room(id),
  sort int not null default 0
);
alter table fy.room enable row level security;
grant select on fy.room to authenticated;
drop policy if exists room_read on fy.room;
create policy room_read on fy.room for select to authenticated using (fy.is_member() or fy.is_leader());

-- Seed. "do nothing" on conflict: RAY's later status edits survive a schema re-run.
insert into fy.room (id, label, path, icon, status, grp, parent_id, sort) values
  ('dashboard',       'Home',        'dashboard.html',          'ph ph-house',           'ship', 'home',    null,        10),
  ('calendar',        'Calendar',    'room.html?room=calendar', 'ph ph-calendar-blank',  'stub', 'home',    'dashboard', 11),
  ('wall',            'Yard wall',   'wall.html',               'ph ph-chats-circle',    'ship', 'home',    'dashboard', 12),
  ('poker',           'Poker',       'poker.html',              'ph ph-club',            'live', 'leagues', null,        20),  -- the old-rev poker room is live and maintained; 2.1 redesign lands in slice 2
  ('football',        'Football v1.0','football.html',          'ph ph-soccer-ball',     'live', 'beta',    null,        30),
  ('football-results','Results',     'football.html',           'ph ph-ranking',         'live', 'beta',    'football',  31),
  ('football-news',   'News',        'football.html',           'ph ph-newspaper',       'live', 'beta',    'football',  32),
  ('humidor',         'The Humidor v1.1', 'humidor.html',            'ph ph-cigarette',       'live', 'beta',    null,        40),
  ('humidor-vote',    'Vote',        'humidor-vote.html',       'ph ph-check-square',    'live', 'beta',    'humidor',   41),
  ('humidor-results', 'Results',     'humidor-results.html',    'ph ph-ranking',         'live', 'beta',    'humidor',   42),
  ('humidor-archive', 'Archive',     'humidor-archive.html',    'ph ph-archive',         'live', 'beta',    'humidor',   43),
  ('humidor-admin',   'Admin',       'humidor-admin.html',      'ph ph-gear-six',        'live', 'beta',    'humidor',   44),
  ('humidor-roll',    'The Humidor v2.0', 'humidor-roll.html', 'ph ph-cigarette',           'live', 'beta',    null,        50),
  ('arcade',          'Arcade',      'room.html?room=arcade',   'ph ph-game-controller', 'stub', 'next',    null,        50),
  ('movies',          'Movie night', 'room.html?room=movies',   'ph ph-film-slate',      'stub', 'next',    null,        51),
  ('jukebox',         'Jukebox',     'room.html?room=jukebox',  'ph ph-music-notes',     'stub', 'next',    null,        52),
  ('whisky',          'Whisky club', 'room.html?room=whisky',   'ph ph-brandy',          'stub', 'next',    null,        53),
  ('chess',           'Chess club',  'room.html?room=chess',    'ph ph-strategy',        'stub', 'next',    null,        54)
on conflict (id) do nothing;

-- Page visibility (RAY, 17 Nov): each room is 'admin' (leaders only) or 'members'. Set from Admin > Pages.
-- Adds the column if missing, seeds the three Home sub-pages that were synthesised in barn.js,
-- and moves Football, The Humidor and What's Next under Home. Safe to re-run.
do $$
declare fresh boolean := not exists (select 1 from information_schema.columns where table_schema = 'fy' and table_name = 'room' and column_name = 'visibility');
begin
  -- The column may already exist (the older rooms-visibility.sql adds it); everything below is safe either way.
  alter table fy.room add column if not exists visibility text not null default 'admin';
  if not exists (select 1 from pg_constraint where conname = 'room_visibility_check' and conrelid = 'fy.room'::regclass) then
    alter table fy.room add constraint room_visibility_check check (visibility in ('admin','members'));
  end if;
  insert into fy.room (id, label, path, icon, status, grp, parent_id, sort) values
    ('about',      'About',          'about.html',      'ph ph-question',       'ship', 'home', 'dashboard', 13),
    ('admin',      'Admin',          'admin.html',      'ph ph-gear-six',       'ship', 'home', 'dashboard', 14),
    ('whats-next', 'What''s Next?',  'whats-next.html', 'ph ph-thought-bubble', 'ship', 'home', 'dashboard', 17)
  on conflict (id) do nothing;
  if fresh then update fy.room set visibility = 'members' where id in ('dashboard', 'poker'); end if;
  update fy.room set grp = 'beta', parent_id = null where id = 'football' and (grp is distinct from 'beta' or parent_id is not null);   -- BETA TESTING (RAY, 23 Nov)
  update fy.room set grp = 'beta', parent_id = null where id = 'humidor' and (grp is distinct from 'beta' or parent_id is not null);   -- BETA TESTING (RAY, 23 Nov)
end $$;

-- Yard Wall (1.2): text-only posts, one reaction per member, Hank (the leader) pins.
create table if not exists fy.post (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references fy.member(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  pinned_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists fy.post_like (
  post_id uuid not null references fy.post(id) on delete cascade,
  member_id uuid not null references fy.member(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, member_id)
);
alter table fy.post enable row level security;
alter table fy.post_like enable row level security;
grant select on fy.post, fy.post_like to authenticated;
drop policy if exists post_read on fy.post;
create policy post_read on fy.post for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists post_like_read on fy.post_like;
create policy post_like_read on fy.post_like for select to authenticated using (fy.is_member() or fy.is_leader());

create or replace function fy.wall_post(p_body text) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_me uuid; v_id uuid;
begin
  select id into v_me from fy.member where user_id = auth.uid();
  if v_me is null then raise exception 'not a member' using errcode = '42501'; end if;
  insert into fy.post (member_id, body) values (v_me, p_body) returning id into v_id;
  return v_id;
end $$;

create or replace function fy.wall_delete(p_post uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare v_me fy.member;
begin
  select * into v_me from fy.member where user_id = auth.uid();
  if v_me.id is null then raise exception 'not a member' using errcode = '42501'; end if;
  if not exists (select 1 from fy.post where id = p_post and (member_id = v_me.id or v_me.role = 'leader')) then
    raise exception 'not your post' using errcode = '42501';
  end if;
  delete from fy.post where id = p_post;
end $$;

-- One reaction per member per post; p_on true likes (idempotent), false unlikes.
create or replace function fy.wall_like(p_post uuid, p_on boolean) returns void
language plpgsql security definer set search_path = fy, public as $$
declare v_me uuid;
begin
  select id into v_me from fy.member where user_id = auth.uid();
  if v_me is null then raise exception 'not a member' using errcode = '42501'; end if;
  if p_on then
    insert into fy.post_like (post_id, member_id) values (p_post, v_me) on conflict do nothing;
  else
    delete from fy.post_like where post_id = p_post and member_id = v_me;
  end if;
end $$;

create or replace function fy.pin_post(p_post uuid, p_on boolean) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  update fy.post set pinned_at = case when p_on then now() end where id = p_post;
end $$;

-- Suggestion box (1.4 What's Next). Own rows only; the leader reads the lot.
create table if not exists fy.suggestion (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references fy.member(id) on delete cascade,
  room_key text not null check (char_length(btrim(room_key)) between 1 and 40),
  body text not null check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);
alter table fy.suggestion enable row level security;
grant select on fy.suggestion to authenticated;
drop policy if exists suggestion_own on fy.suggestion;
create policy suggestion_own on fy.suggestion for select to authenticated using (
  fy.is_leader() or exists (select 1 from fy.member m where m.user_id = auth.uid() and m.id = member_id));

create or replace function fy.suggest(p_room text, p_body text) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_me uuid; v_id uuid;
begin
  select id into v_me from fy.member where user_id = auth.uid();
  if v_me is null then raise exception 'not a member' using errcode = '42501'; end if;
  insert into fy.suggestion (member_id, room_key, body) values (v_me, p_room, p_body) returning id into v_id;
  return v_id;
end $$;

grant execute on function fy.wall_post, fy.wall_delete, fy.wall_like, fy.pin_post, fy.suggest to authenticated;

-- Football pools and group events: tables now, UI later (slice 3 / PIGGY_ENABLED=false).
create table if not exists fy.pool (
  id uuid primary key default gen_random_uuid(),
  fixture text not null,
  kickoff timestamptz not null,
  result text,  -- null = open
  created_at timestamptz not null default now()
);
create table if not exists fy.pool_call (
  pool_id uuid not null references fy.pool(id) on delete cascade,
  member_id uuid not null references fy.member(id) on delete cascade,
  call text not null,
  stake int not null default 1 check (stake > 0),
  payout int not null default 0,
  primary key (pool_id, member_id)
);
create table if not exists fy.group_event (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  date date not null,
  cost int not null default 0,
  pot int not null default 0,
  created_at timestamptz not null default now()
);
alter table fy.pool enable row level security;
alter table fy.pool_call enable row level security;
alter table fy.group_event enable row level security;
grant select on fy.pool, fy.pool_call, fy.group_event to authenticated;
drop policy if exists pool_read on fy.pool;
create policy pool_read on fy.pool for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists pool_call_read on fy.pool_call;
create policy pool_call_read on fy.pool_call for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists group_event_read on fy.group_event;
create policy group_event_read on fy.group_event for select to authenticated using (fy.is_member() or fy.is_leader());

-- Audit log: one row per changed field on every admin edit. Leader-only, even for reads.
create table if not exists fy.admin_edit (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references fy.member(id),
  tbl text not null,
  row_id text not null,
  field text not null,
  old text,
  new text,
  created_at timestamptz not null default now()
);
alter table fy.admin_edit enable row level security;
drop policy if exists admin_edit_leader on fy.admin_edit;
create policy admin_edit_leader on fy.admin_edit for select to authenticated using (fy.is_leader());
grant select on fy.admin_edit to authenticated;  -- the leader policy filters everyone else to zero rows

-- Internal: write one audit row as the acting leader. No caller check; admin_* wrappers do that.
create or replace function fy._admin_log(p_admin uuid, p_tbl text, p_row text, p_field text, p_old text, p_new text) returns void
language sql security definer set search_path = fy, public as $$
  insert into fy.admin_edit (admin_id, tbl, row_id, field, old, new) values (p_admin, p_tbl, p_row, p_field, p_old, p_new);
$$;
revoke all on function fy._admin_log from public;

-- Profile/member corrections: whitelisted fields only.
create or replace function fy.admin_set_member(p_member uuid, p_field text, p_value text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old text; v_new text;
begin
  leader := fy._require_leader();
  if p_field not in ('nickname','tagline','revolut_url','avatar_url','avatar','role','invite_email','discord_username','mobile') then
    raise exception 'field not allowed: %', p_field;
  end if;
  -- The nullable fields clear on an empty string (their checks accept null, never '').
  v_new := case when p_field in ('tagline','revolut_url','avatar_url','invite_email','discord_username','mobile') then nullif(p_value, '') else p_value end;
  execute format('select %I::text from fy.member where id = $1', p_field) into v_old using p_member;
  if not exists (select 1 from fy.member where id = p_member) then raise exception 'unknown member' using errcode = 'P0002'; end if;
  update fy.member set
    nickname    = case when p_field = 'nickname'    then btrim(v_new) else nickname end,
    tagline     = case when p_field = 'tagline'     then v_new else tagline end,
    revolut_url = case when p_field = 'revolut_url' then v_new else revolut_url end,
    avatar      = case when p_field = 'avatar'      then v_new else avatar end,
    -- A stock-animal pick replaces any logo override, matching the member's own flow.
    avatar_url  = case when p_field = 'avatar_url' then v_new when p_field = 'avatar' then null else avatar_url end,
    role        = case when p_field = 'role'        then v_new else role end,
    invite_email     = case when p_field = 'invite_email'     then v_new else invite_email end,
    discord_username = case when p_field = 'discord_username' then v_new else discord_username end,
    mobile           = case when p_field = 'mobile'           then v_new else mobile end
  where id = p_member;
  perform fy._admin_log(leader.id, 'member', p_member::text, p_field, v_old, v_new);
end $$;

-- IOU corrections: add, resize, delete.
create or replace function fy.admin_add_iou(p_payer uuid, p_payee uuid, p_tk int, p_note text default null) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_id uuid;
begin
  leader := fy._require_leader();
  insert into fy.iou (league_id, payer_id, payee_id, amount) values (fy._league(), p_payer, p_payee, p_tk)
  returning id into v_id;
  perform fy._admin_log(leader.id, 'iou', v_id::text, 'add', null, p_tk::text || coalesce(' · ' || p_note, ''));
  return v_id;
end $$;

create or replace function fy.admin_set_iou(p_iou uuid, p_tk int) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old int;
begin
  leader := fy._require_leader();
  select amount into v_old from fy.iou where id = p_iou for update;
  if v_old is null then raise exception 'no such IOU' using errcode = 'P0002'; end if;
  update fy.iou set amount = p_tk where id = p_iou;
  perform fy._admin_log(leader.id, 'iou', p_iou::text, 'amount', v_old::text, p_tk::text);
end $$;

create or replace function fy.admin_delete_iou(p_iou uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old int;
begin
  leader := fy._require_leader();
  select amount into v_old from fy.iou where id = p_iou;
  if v_old is null then raise exception 'no such IOU' using errcode = 'P0002'; end if;
  delete from fy.iou where id = p_iou;
  perform fy._admin_log(leader.id, 'iou', p_iou::text, 'delete', v_old::text, null);
end $$;

-- Docket corrections: void the old event and refile with corrected players/winner.
create or replace function fy.admin_edit_docket(p_event uuid, p_players jsonb, p_winner uuid) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_new uuid; e fy.event;
begin
  leader := fy._require_leader();
  select * into e from fy.event where id = p_event;
  if e.id is null then raise exception 'no such event' using errcode = 'P0002'; end if;
  perform fy._void_event(p_event, 'edited by admin');
  v_new := fy._record_poker_result(leader.id, p_players, p_winner, e.played_at, coalesce(e.note, '') || ' · corrected');
  perform fy._admin_log(leader.id, 'event', p_event::text, 'edit', p_event::text, v_new::text);
  return v_new;
end $$;

create or replace function fy.admin_delete_docket(p_event uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member;
begin
  leader := fy._require_leader();
  perform fy._void_event(p_event, 'deleted by admin');
  perform fy._admin_log(leader.id, 'event', p_event::text, 'delete', null, null);
end $$;

-- Pool corrections (UI slice 3; the Admin League tab uses these now).
create or replace function fy.admin_set_pool(p_pool uuid, p_result text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old text;
begin
  leader := fy._require_leader();
  select result into v_old from fy.pool where id = p_pool for update;
  if not found then raise exception 'no such pool' using errcode = 'P0002'; end if;
  update fy.pool set result = p_result where id = p_pool;
  perform fy._admin_log(leader.id, 'pool', p_pool::text, 'result', v_old, p_result);
end $$;

create or replace function fy.admin_set_payout(p_pool uuid, p_member uuid, p_payout int) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old int;
begin
  leader := fy._require_leader();
  select payout into v_old from fy.pool_call where pool_id = p_pool and member_id = p_member for update;
  if v_old is null then raise exception 'no such call' using errcode = 'P0002'; end if;
  update fy.pool_call set payout = p_payout where pool_id = p_pool and member_id = p_member;
  perform fy._admin_log(leader.id, 'pool', p_pool::text, 'payout', v_old::text, p_payout::text);
end $$;

create or replace function fy.admin_delete_pool(p_pool uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old text;
begin
  leader := fy._require_leader();
  select fixture into v_old from fy.pool where id = p_pool;
  if v_old is null then raise exception 'no such pool' using errcode = 'P0002'; end if;
  delete from fy.pool where id = p_pool;
  perform fy._admin_log(leader.id, 'pool', p_pool::text, 'delete', v_old, null);
end $$;

-- Site tab: the leader flips a room's status (ship/stub/later/live/hidden), logged.
create or replace function fy.admin_set_room(p_room text, p_status text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old text;
begin
  leader := fy._require_leader();
  select status into v_old from fy.room where id = p_room for update;
  if v_old is null then raise exception 'no such room' using errcode = 'P0002'; end if;
  update fy.room set status = p_status where id = p_room;
  perform fy._admin_log(leader.id, 'room', p_room, 'status', v_old, p_status);
end $$;

grant execute on function fy.admin_set_member, fy.admin_add_iou, fy.admin_set_iou, fy.admin_delete_iou,
  fy.admin_edit_docket, fy.admin_delete_docket, fy.admin_set_pool, fy.admin_set_payout, fy.admin_delete_pool,
  fy.admin_set_room to authenticated;

-- Admin > Pages: the leader sets a page to admin-only or members. A page's own sub-pages follow it.
-- Home, Admin, Profile and Set-up are never switchable.
create or replace function fy.admin_set_room_visibility(p_room text, p_visibility text) returns void
language plpgsql security definer set search_path = fy, public as $$
declare leader fy.member; v_old text;
begin
  leader := fy._require_leader();
  if p_visibility not in ('admin', 'members') then raise exception 'visibility must be admin or members' using errcode = '22023'; end if;
  if p_room in ('dashboard', 'admin', 'profile', 'setup') then raise exception 'that page cannot be switched' using errcode = '22023'; end if;
  select visibility into v_old from fy.room where id = p_room for update;
  if v_old is null then raise exception 'no such room' using errcode = 'P0002'; end if;
  update fy.room set visibility = p_visibility where id = p_room or parent_id = p_room;
  perform fy._admin_log(leader.id, 'room', p_room, 'visibility', v_old, p_visibility);
end $$;
grant execute on function fy.admin_set_room_visibility to authenticated;

-- Realtime for the wall, same guard style as the poker tables.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename = 'post') then
      alter publication supabase_realtime add table fy.post;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename = 'post_like') then
      alter publication supabase_realtime add table fy.post_like;
    end if;
  end if;
end $$;

-- 9. Invite-only gate ---------------------------------------------------------
-- Nobody signs in unless an admin created their member row first, matched on
-- invite_email or discord_username at the moment auth.users gets the insert.

-- Lower-case the contact columns on every write; a linked row is always claimed.
create or replace function fy.member_contact_norm() returns trigger
language plpgsql as $$
begin
  new.invite_email     := nullif(lower(btrim(coalesce(new.invite_email, ''))), '');
  new.discord_username := nullif(lower(btrim(coalesce(new.discord_username, ''))), '');
  new.mobile           := nullif(btrim(coalesce(new.mobile, '')), '');
  if new.user_id is not null then new.claimed := true; end if;
  return new;
end $$;
drop trigger if exists member_contact_norm on fy.member;
create trigger member_contact_norm before insert or update on fy.member
  for each row execute function fy.member_contact_norm();

-- Backfill BEFORE the gate goes up: every already-claimed member (the leader included)
-- keeps working, and their row carries the email their Discord sign-in uses.
update fy.member set claimed = true where user_id is not null and not claimed;
update fy.member m set invite_email = lower(u.email)
from auth.users u
where m.user_id = u.id and m.invite_email is null and u.email is not null;

-- One member per invite address / username (per league), or the match is ambiguous.
create unique index if not exists member_invite_email_uq
  on fy.member (league_id, invite_email) where invite_email is not null;
create unique index if not exists member_discord_username_uq
  on fy.member (league_id, discord_username) where discord_username is not null;

-- The gate. BEFORE INSERT on auth.users: no matching unclaimed member row, no account.
-- Existing auth users are never inserts, so they are untouched. An email match outranks
-- a username match when both hit. On match the member row is linked and claimed.
create or replace function fy.gate_signup() returns trigger
language plpgsql security definer set search_path = fy, public as $$
declare
  v_email  text;
  v_name   text;
  v_member uuid;
begin
  v_email := nullif(lower(coalesce(new.email, '')), '');
  v_name  := nullif(lower(coalesce(
               new.raw_user_meta_data #>> '{custom_claims,global_name}',
               new.raw_user_meta_data ->> 'user_name',
               new.raw_user_meta_data ->> 'preferred_username',
               new.raw_user_meta_data ->> 'full_name',
               new.raw_user_meta_data ->> 'name', '')), '');
  select id into v_member from fy.member
  where user_id is null
    and ((invite_email is not null and invite_email = v_email)
      or (discord_username is not null and discord_username = v_name))
  order by (invite_email = v_email) desc nulls last
  limit 1;
  if v_member is null then
    raise exception 'Members only. Hank checks the door.' using errcode = 'P0001';
  end if;
  update fy.member set user_id = new.id, claimed = true where id = v_member;
  return new;
end $$;
drop trigger if exists fy_gate_signup on auth.users;
create trigger fy_gate_signup before insert on auth.users
  for each row execute function fy.gate_signup();

-- Data lock: RLS on every fy.* table, present and future re-runs alike.
do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = 'fy' loop
    execute format('alter table fy.%I enable row level security', r.tablename);
  end loop;
end $$;

-- Reads are members-only everywhere: tighten the four old "using (true)" policies
-- and drop the anon grants (sections 2 and 5 recreate them on a full re-run, so
-- this section must stay after them).
drop policy if exists league_read on fy.league;
create policy league_read on fy.league for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists event_type_read on fy.event_type;
create policy event_type_read on fy.event_type for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists event_read on fy.event;
create policy event_read on fy.event for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists score_read on fy.score_entry;
create policy score_read on fy.score_entry for select to authenticated using (fy.is_member() or fy.is_leader());
revoke select on fy.league, fy.event_type from anon;
revoke select on fy.v_members_public, fy.v_standings, fy.v_overall, fy.v_badges from anon;

-- Members can read the contact columns (rows are already member-gated); writes stay
-- with the leader through fy.create_member / fy.admin_set_member.
grant select (invite_email, discord_username, mobile, claimed) on fy.member to authenticated;
grant execute on function fy.create_member(text, text, text, text, text) to authenticated;

-- Remove an UNCLAIMED member row (bad invite, typo, changed mind). Refuses a claimed
-- member, a leader, or anyone with poker / Worms / token / league history: that row stays.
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

-- 7. Calendar events (calendar-events.sql) ----------------------------------------
-- Calendar events: any member creates, edits and deletes their own (admins any), everyone sees all, and every other
-- member gets a notice when one is created, changed or cancelled. A notice clears 5 days after its event date.
-- RAY, 18 Nov. Run: node tools/db.mjs calendar-events.sql   (safe to run twice)
create table if not exists fy.cal_event (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  created_by uuid not null references fy.member(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  event_date date not null,
  event_time time,
  note text check (note is null or char_length(note) <= 280),
  icon text not null default 'other' check (icon in ('poker','birthday','football','party','other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cal_event_date_idx on fy.cal_event (event_date);

-- A notice carries its own copy of the title and date, so a cancelled event can still be announced.
create table if not exists fy.cal_notice (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references fy.member(id) on delete cascade,
  event_id uuid,
  kind text not null check (kind in ('new','changed','cancelled')),
  title text not null,
  event_date date not null,
  event_time time,
  by_nickname text,
  created_at timestamptz not null default now()
);
create index if not exists cal_notice_member_idx on fy.cal_notice (member_id, event_date);

alter table fy.cal_event enable row level security;
alter table fy.cal_notice enable row level security;
grant select on fy.cal_event, fy.cal_notice to authenticated;
drop policy if exists cal_event_read on fy.cal_event;
create policy cal_event_read on fy.cal_event for select to authenticated using (fy.is_member() or fy.is_leader());
drop policy if exists cal_notice_read on fy.cal_notice;
create policy cal_notice_read on fy.cal_notice for select to authenticated
  using (member_id in (select id from fy.member where user_id = auth.uid()));

-- Internal: tell every other claimed member.
create or replace function fy._cal_notify(p_actor fy.member, p_kind text, p_event_id uuid, p_title text, p_date date, p_time time) returns void
language sql security definer set search_path = fy, public as $$
  insert into fy.cal_notice (member_id, event_id, kind, title, event_date, event_time, by_nickname)
  select m.id, p_event_id, p_kind, p_title, p_date, p_time, p_actor.nickname
  from fy.member m where m.league_id = p_actor.league_id and m.user_id is not null and m.id <> p_actor.id;
$$;

create or replace function fy.cal_create(p_title text, p_date date, p_time time default null, p_note text default null, p_icon text default 'other') returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid; v_title text := btrim(coalesce(p_title, ''));
begin
  me := fy._require_member();
  if char_length(v_title) not between 1 and 80 then raise exception 'give the event a title (up to 80 characters)'; end if;
  if p_date is null then raise exception 'pick a date'; end if;
  insert into fy.cal_event (league_id, created_by, title, event_date, event_time, note, icon)
  values (me.league_id, me.id, v_title, p_date, p_time, nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_icon, 'other')) returning id into v_id;
  perform fy._cal_notify(me, 'new', v_id, v_title, p_date, p_time);
  return v_id;
end $$;

create or replace function fy.cal_update(p_id uuid, p_title text, p_date date, p_time time default null, p_note text default null, p_icon text default 'other') returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; e fy.cal_event; v_title text := btrim(coalesce(p_title, ''));
begin
  me := fy._require_member();
  select * into e from fy.cal_event where id = p_id for update;
  if e.id is null then raise exception 'no such event' using errcode = 'P0002'; end if;
  if e.created_by <> me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(v_title) not between 1 and 80 then raise exception 'give the event a title (up to 80 characters)'; end if;
  if p_date is null then raise exception 'pick a date'; end if;
  update fy.cal_event set title = v_title, event_date = p_date, event_time = p_time,
    note = nullif(btrim(coalesce(p_note, '')), ''), icon = coalesce(p_icon, 'other'), updated_at = now() where id = p_id;
  perform fy._cal_notify(me, 'changed', p_id, v_title, p_date, p_time);
end $$;

create or replace function fy.cal_delete(p_id uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; e fy.cal_event;
begin
  me := fy._require_member();
  select * into e from fy.cal_event where id = p_id for update;
  if e.id is null then return; end if;
  if e.created_by <> me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from fy.cal_event where id = p_id;
  perform fy._cal_notify(me, 'cancelled', p_id, e.title, e.event_date, e.event_time);
end $$;

-- My notices. Clears every notice more than 5 days past its event first, so the list wipes itself.
create or replace function fy.cal_notices() returns setof fy.cal_notice
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  delete from fy.cal_notice where member_id = me.id and event_date < current_date - 5;
  return query select * from fy.cal_notice where member_id = me.id order by created_at desc;
end $$;

grant execute on function fy.cal_create, fy.cal_update, fy.cal_delete, fy.cal_notices to authenticated;
revoke all on function fy._cal_notify from public;

-- 10. Worms Score Card (worms-scores.sql) ------------------------------------------
-- Who played and who won each Worms game. Its own tables, not fy.event / fy.score_entry: a new event type there
-- would feed v_standings and v_overall. fy.admin_delete_member (section 9) keeps anyone with a standing result.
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

-- 11. Doom room (doom-scores.sql) -------------------------------------------------
-- One Freedoom map a week, every run kept with its raw stats. fy.admin_delete_member (section 9) keeps anyone with a run.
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

-- 12. Doom in the league (doom-league.sql) ------------------------------------------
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
