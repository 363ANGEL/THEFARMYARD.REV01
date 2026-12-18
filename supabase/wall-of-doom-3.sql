-- wall-of-doom-3.sql: likes and comments on Wall of Doom posts (RAY, 18 Dec). One transaction, safe to re-run.
-- Run once, after wall-of-doom.sql and wall-of-doom-2.sql: node tools/db.mjs supabase/wall-of-doom-3.sql
--
-- fy.wall_like: one heart per member per post. fy.wall_comment: short comments (1 to 200 characters), newest last.
-- Both tables are closed to the browser; everything goes through the functions below.
--   fy.wall_feed()            same feed as before plus likes, comments and whether you liked it
--   fy.set_wall_like()        like or unlike a post (as yourself)
--   fy.wall_comments()        the comments on one post, oldest first
--   fy.create_wall_comment()  add a comment under your own name
--   fy.delete_wall_comment()  your own comment, a comment on your own post, or any comment for an admin
-- No notifications: nobody is told about a like or comment.

begin;

create table if not exists fy.wall_like (
  post_id uuid not null references fy.wall_post(id) on delete cascade,
  member_id uuid not null references fy.member(id),
  created_at timestamptz not null default now(),
  primary key (post_id, member_id)
);
alter table fy.wall_like enable row level security;
revoke all on fy.wall_like from public, anon, authenticated;

create table if not exists fy.wall_comment (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references fy.wall_post(id) on delete cascade,
  member_id uuid not null references fy.member(id),
  body text not null check (char_length(btrim(body)) between 1 and 200),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists wall_comment_post_idx on fy.wall_comment (post_id, created_at);
alter table fy.wall_comment enable row level security;
revoke all on fy.wall_comment from public, anon, authenticated;

-- The feed: as wall-of-doom-2.sql, plus likes, comments and liked (did you like it).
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
                   'note', p.note, 'cover_path', p.cover_path, 'media_path', p.media_path, 'media_kind', p.media_kind,
                   'created_at', p.created_at, 'member_id', p.member_id, 'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url,
                   'likes', (select count(*) from fy.wall_like l where l.post_id = p.id),
                   'comments', (select count(*) from fy.wall_comment c where c.post_id = p.id),
                   'liked', exists (select 1 from fy.wall_like l where l.post_id = p.id and l.member_id = me.id)) as j
          from fy.wall_post p join fy.member m on m.id = p.member_id
          where p.league_id = me.league_id
          order by p.created_at desc, p.id
          limit greatest(1, least(coalesce(p_limit, 400), 1000))) s), '[]'::jsonb);
end $$;

-- Like (p_on true) or unlike (p_on false) a post on your wall. Returns the new like count.
create or replace function fy.set_wall_like(p_post uuid, p_on boolean) returns int
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member;
begin
  me := fy._require_member();
  if not exists (select 1 from fy.wall_post where id = p_post and league_id = me.league_id) then raise exception 'that post is gone'; end if;
  if coalesce(p_on, true) then
    insert into fy.wall_like (post_id, member_id) values (p_post, me.id) on conflict do nothing;
  else
    delete from fy.wall_like where post_id = p_post and member_id = me.id;
  end if;
  return (select count(*)::int from fy.wall_like where post_id = p_post);
end $$;

-- The comments on one post, oldest first.
create or replace function fy.wall_comments(p_post uuid) returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
declare me fy.member;
begin
  select * into me from fy.member where user_id = auth.uid();
  if me.id is null then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at, 'member_id', c.member_id,
                       'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url) order by c.created_at, c.id)
    from fy.wall_comment c
    join fy.wall_post p on p.id = c.post_id and p.league_id = me.league_id
    join fy.member m on m.id = c.member_id
    where c.post_id = p_post), '[]'::jsonb);
end $$;

-- Add a comment under your own name. Returns the new comment's id.
create or replace function fy.create_wall_comment(p_post uuid, p_body text) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_body text := left(btrim(coalesce(p_body, '')), 200); v_id uuid;
begin
  me := fy._require_member();
  if v_body = '' then raise exception 'write a comment first'; end if;
  if not exists (select 1 from fy.wall_post where id = p_post and league_id = me.league_id) then raise exception 'that post is gone'; end if;
  insert into fy.wall_comment (post_id, member_id, body) values (p_post, me.id, v_body) returning id into v_id;
  return v_id;
end $$;

-- Remove a comment: your own, one on your own post, or any for an admin.
create or replace function fy.delete_wall_comment(p_id uuid) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; n int;
begin
  me := fy._require_member();
  delete from fy.wall_comment c using fy.wall_post p
   where c.id = p_id and p.id = c.post_id and p.league_id = me.league_id
     and (c.member_id = me.id or p.member_id = me.id or me.role = 'leader');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'that comment is not yours to remove'; end if;
end $$;

revoke all on function fy.wall_feed(int), fy.set_wall_like(uuid, boolean), fy.wall_comments(uuid), fy.create_wall_comment(uuid, text), fy.delete_wall_comment(uuid) from public, anon;
grant execute on function fy.wall_feed(int), fy.set_wall_like(uuid, boolean), fy.wall_comments(uuid), fy.create_wall_comment(uuid, text), fy.delete_wall_comment(uuid) to authenticated;

commit;
