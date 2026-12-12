-- humidor-roll-prefs.sql — Humidor v2.0 "Bulk Buy" (humidor-roll.html): one saved taste per member,
-- independent of any fy.humidor_round. Run once: node tools/db.mjs supabase/humidor-roll-prefs.sql
-- (idempotent). Wires up "HAND IT TO HANK", which until now wrote nothing (humidor-roll.js plan 36
-- decision 3) — RAY, 12 Dec: members are using the page and Hank has no way to see their picks.

create table if not exists fy.humidor_roll_pref (
  member_id uuid primary key references fy.member(id) on delete cascade,
  prefs jsonb not null,   -- {level,budget,time,shape,strength,wrapper,flavour:[]} - the page's own words
  at timestamptz not null default now()
);
alter table fy.humidor_roll_pref enable row level security;
revoke all on fy.humidor_roll_pref from anon, authenticated;
-- No direct grants: read is the leader-only RPC below; a member's own row goes through the RPCs too.

-- Member: save or replace my taste. No round, no status gate - this page runs any time.
create or replace function fy.humidor_roll_submit(p_prefs jsonb) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' or octet_length(p_prefs::text) >= 4096 then
    raise exception 'your taste must be a JSON object under 4 KB' using errcode = '22023';
  end if;
  insert into fy.humidor_roll_pref (member_id, prefs) values (me.id, p_prefs)
  on conflict (member_id) do update set prefs = excluded.prefs, at = now();
end $$;

-- Leader: everyone's saved taste, newest first, for the admin panel on this page.
create or replace function fy.humidor_roll_list() returns table (member_id uuid, nickname text, prefs jsonb, at timestamptz)
language plpgsql security definer set search_path = fy, public as $$
begin
  perform fy._require_leader();
  return query select p.member_id, m.nickname, p.prefs, p.at
    from fy.humidor_roll_pref p join fy.member m on m.id = p.member_id
    order by p.at desc;
end $$;

grant execute on function fy.humidor_roll_submit(jsonb), fy.humidor_roll_list() to authenticated;
