-- wall-of-doom.sql: the Wall of Doom (RAY, 17 Dec). One transaction, safe to re-run.
-- Run once: node tools/db.mjs supabase/wall-of-doom.sql
--
-- 1. fy.wall_post: the links members pin to the wall. Any member, any number, no approval (RAY, 17 Dec).
--    Read through fy.wall_feed(); written through fy.create_wall_post(); removed through fy.delete_wall_post()
--    (your own post, or any post for an admin). The table itself is closed to the browser.
-- 2. fy.doom_year_board(): the "All time, last 12 months" board (each member's single highest run in the last
--    12 months) and the "heat ladder" (every joined member, banded by that same best score).
-- Touches nothing that exists: fy.doom_board, fy.doom_run and the rest of Doom are left as they are.

begin;

create table if not exists fy.wall_post (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references fy.league(id),
  member_id uuid not null references fy.member(id),
  url text not null check (char_length(url) <= 2000 and url ~* '^https?://[^\s"''<>]+$'),
  kind text not null check (kind in ('video', 'image', 'podcast', 'article', 'music', 'audio', 'other')),
  title text check (title is null or char_length(btrim(title)) between 1 and 140),
  image_url text check (image_url is null or (char_length(image_url) <= 2000 and image_url ~ '^https://[^\s"''<>]+$')),
  created_at timestamptz not null default now()
);
create index if not exists wall_post_feed_idx on fy.wall_post (league_id, created_at desc);
alter table fy.wall_post enable row level security;
revoke all on fy.wall_post from public, anon, authenticated;

-- The feed, newest first, with each poster's name and face. Null for anyone who is not a member.
create or replace function fy.wall_feed(p_limit int default 400) returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  return coalesce((
    select jsonb_agg(s.j order by s.created_at desc, s.id)
    from (select p.id, p.created_at,
                 jsonb_build_object('id', p.id, 'url', p.url, 'kind', p.kind, 'title', p.title, 'image_url', p.image_url,
                   'created_at', p.created_at, 'member_id', p.member_id, 'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url) as j
          from fy.wall_post p join fy.member m on m.id = p.member_id
          where p.league_id = me.league_id
          order by p.created_at desc, p.id
          limit greatest(1, least(coalesce(p_limit, 400), 1000))) s), '[]'::jsonb);
end $$;

-- Pin a link under your own name. There is no member argument. A picture that is not an https address is dropped, not refused.
create or replace function fy.create_wall_post(p_url text, p_kind text, p_title text default null, p_image text default null) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_url text := btrim(coalesce(p_url, '')); v_title text := left(nullif(btrim(coalesce(p_title, '')), ''), 140);
        v_image text; v_id uuid;
begin
  me := fy._require_member();
  if v_url !~* '^https?://[^\s"''<>]+$' or char_length(v_url) > 2000 then raise exception 'that does not look like a web link'; end if;
  if p_kind is null or p_kind not in ('video', 'image', 'podcast', 'article', 'music', 'audio', 'other') then raise exception 'pick a type'; end if;
  v_image := case when p_image ~ '^https://[^\s"''<>]+$' and char_length(p_image) <= 2000 then p_image end;
  insert into fy.wall_post (league_id, member_id, url, kind, title, image_url)
  values (me.league_id, me.id, v_url, p_kind, v_title, v_image) returning id into v_id;
  return v_id;
end $$;

-- Take a post off the wall: your own, or any post if you are an admin.
create or replace function fy.delete_wall_post(p_id uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; n int;
begin
  me := fy._require_member();
  delete from fy.wall_post where id = p_id and league_id = me.league_id and (member_id = me.id or me.role = 'leader');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'that post is not yours to remove'; end if;
end $$;

-- The last-12-months board and the heat ladder, in one call. Each member's single best run in the last 12 months: most kills; on a tie
-- the most health left (dead = 0), then the earliest run, the same order as the weekly board. "year" holds only members who played;
-- "heat" holds every member who has joined (signed in at least once), with 0 kills for those who have not played.
create or replace function fy.doom_year_board() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member; v jsonb;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;

  with best as (
    select distinct on (r.member_id) r.member_id, r.score, r.health, r.episode, r.map, r.created_at
    from fy.doom_run r
    where r.league_id = me.league_id and r.created_at >= now() - interval '12 months'
    order by r.member_id, r.score desc, r.health desc, r.created_at
  ), ranked as (
    select b.*, (row_number() over (order by b.score desc, b.health desc, b.created_at, b.member_id))::int as pos from best b
  )
  select jsonb_build_object(
    'year', coalesce((select jsonb_agg(jsonb_build_object('pos', t.pos, 'member_id', t.member_id, 'nickname', m.nickname, 'avatar', m.avatar,
                'avatar_url', m.avatar_url, 'kills', t.score, 'health', t.health, 'episode', t.episode, 'map', t.map, 'at', t.created_at) order by t.pos)
              from ranked t join fy.member m on m.id = t.member_id), '[]'::jsonb),
    'heat', coalesce((select jsonb_agg(jsonb_build_object('member_id', m.id, 'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url,
                'kills', coalesce(b.score, 0), 'played', b.member_id is not null) order by coalesce(b.score, 0) desc, lower(m.nickname))
              from fy.member m left join best b on b.member_id = m.id
              where m.league_id = me.league_id and (m.user_id is not null or b.member_id is not null)), '[]'::jsonb))
  into v;
  return v;
end $$;

revoke all on function fy.wall_feed(int), fy.create_wall_post(text, text, text, text), fy.delete_wall_post(uuid), fy.doom_year_board() from public, anon;
grant execute on function fy.wall_feed(int), fy.create_wall_post(text, text, text, text), fy.delete_wall_post(uuid), fy.doom_year_board() to authenticated;

commit;
