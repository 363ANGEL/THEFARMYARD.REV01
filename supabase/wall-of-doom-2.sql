-- wall-of-doom-2.sql: Wall of Doom, round 2 (RAY, 17 Dec). One transaction, safe to re-run. Run AFTER wall-of-doom.sql.
-- Run once: node tools/db.mjs supabase/wall-of-doom-2.sql
--
-- 1. Nine link types (adds Audiobook and Website to the seven).
-- 2. A post can now carry: a comment (30 characters), a custom cover picture, and a file shared from a phone
--    (photo, short video or song). Files live in the private storage bucket 'wall' (members read, each member
--    writes only into their own folder). A post made from a file alone has no link, so the link may now be empty.
-- 3. The Doom admin page's link type icons: table fy.wall_type_icon, public bucket 'wall-icons' (leaders write).
-- Touches nothing outside the Wall of Doom. Old posts keep working as they are.

begin;

-- ---- 1 and 2: the post table ----
alter table fy.wall_post drop constraint if exists wall_post_kind_check;
alter table fy.wall_post add constraint wall_post_kind_check check (kind in
  ('video', 'image', 'podcast', 'audiobook', 'article', 'website', 'music', 'audio', 'other'));

alter table fy.wall_post alter column url drop not null;
alter table fy.wall_post drop constraint if exists wall_post_url_check;
alter table fy.wall_post add constraint wall_post_url_check check (url is null or (char_length(url) <= 2000 and url ~* '^https?://[^\s"''<>]+$'));

alter table fy.wall_post add column if not exists note text;
alter table fy.wall_post add column if not exists cover_path text;
alter table fy.wall_post add column if not exists media_path text;
alter table fy.wall_post add column if not exists media_kind text;
alter table fy.wall_post add column if not exists media_secs int;

alter table fy.wall_post drop constraint if exists wall_post_note_check;
alter table fy.wall_post add constraint wall_post_note_check check (note is null or char_length(note) between 1 and 30);
alter table fy.wall_post drop constraint if exists wall_post_files_check;
alter table fy.wall_post add constraint wall_post_files_check check (
  (cover_path is null or cover_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{2,4}$')
  and (media_path is null or media_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{2,4}$')
  and ((media_path is null) = (media_kind is null))
  and (media_kind is null or media_kind in ('image', 'video', 'audio'))
  and (media_secs is null or media_secs between 0 and 600)
  and (url is not null or media_path is not null));

-- The feed: newest first, with each poster's name and face. Null for anyone who is not a member.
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
                   'created_at', p.created_at, 'member_id', p.member_id, 'nickname', m.nickname, 'avatar', m.avatar, 'avatar_url', m.avatar_url) as j
          from fy.wall_post p join fy.member m on m.id = p.member_id
          where p.league_id = me.league_id
          order by p.created_at desc, p.id
          limit greatest(1, least(coalesce(p_limit, 400), 1000))) s), '[]'::jsonb);
end $$;

-- Pin a post under your own name (there is no member argument). Needs a link, a shared file, or both. A file must sit in your own folder
-- of the 'wall' bucket and must already be uploaded. A picture that is not an https address is dropped, not refused.
drop function if exists fy.create_wall_post(text, text, text, text);
create or replace function fy.create_wall_post(p_url text, p_kind text, p_title text default null, p_image text default null,
    p_note text default null, p_cover text default null, p_media text default null, p_media_kind text default null, p_media_secs int default null) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_title text := left(nullif(btrim(coalesce(p_title, '')), ''), 140);
        v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 30);
        v_image text; v_cover text := nullif(p_cover, ''); v_media text := nullif(p_media, ''); v_id uuid;
begin
  me := fy._require_member();
  if v_url is null and v_media is null then raise exception 'add a link or share a file'; end if;
  if v_url is not null and (v_url !~* '^https?://[^\s"''<>]+$' or char_length(v_url) > 2000) then raise exception 'that does not look like a web link'; end if;
  if p_kind is null or p_kind not in ('video', 'image', 'podcast', 'audiobook', 'article', 'website', 'music', 'audio', 'other') then raise exception 'pick a type'; end if;
  if v_media is not null and (p_media_kind is null or p_media_kind not in ('image', 'video', 'audio')) then raise exception 'that file is not a photo, video or song'; end if;
  if v_media is null then p_media_kind := null; p_media_secs := null; end if;
  if v_media is not null and split_part(v_media, '/', 1) <> me.id::text then raise exception 'that file is not in your folder'; end if;
  if v_cover is not null and split_part(v_cover, '/', 1) <> me.id::text then raise exception 'that cover is not in your folder'; end if;
  if v_media is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'wall' and o.name = v_media) then raise exception 'the file did not upload'; end if;
  if v_cover is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'wall' and o.name = v_cover) then raise exception 'the cover did not upload'; end if;
  v_image := case when p_image ~ '^https://[^\s"''<>]+$' and char_length(p_image) <= 2000 then p_image end;
  insert into fy.wall_post (league_id, member_id, url, kind, title, image_url, note, cover_path, media_path, media_kind, media_secs)
  values (me.league_id, me.id, v_url, p_kind, v_title, v_image, v_note, v_cover, v_media, p_media_kind, p_media_secs) returning id into v_id;
  return v_id;
end $$;

-- Take a post off the wall: your own, or any post if you are an admin. Returns the file paths so the page can delete the files too.
drop function if exists fy.delete_wall_post(uuid);
create or replace function fy.delete_wall_post(p_id uuid) returns jsonb
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; r fy.wall_post;
begin
  me := fy._require_member();
  delete from fy.wall_post where id = p_id and league_id = me.league_id and (member_id = me.id or me.role = 'leader') returning * into r;
  if r.id is null then raise exception 'that post is not yours to remove'; end if;
  return jsonb_build_object('media_path', r.media_path, 'cover_path', r.cover_path);
end $$;

-- ---- 3: link type icons (Doom admin page) ----
create table if not exists fy.wall_type_icon (
  kind text primary key check (kind in ('video', 'image', 'podcast', 'audiobook', 'article', 'website', 'music', 'audio', 'other')),
  path text not null check (path ~ '^[a-z]+-[0-9]{6,14}\.(png|webp)$'),
  updated_at timestamptz not null default now()
);
alter table fy.wall_type_icon enable row level security;
revoke all on fy.wall_type_icon from public, anon, authenticated;

-- { "video": "video-1766012345678.png", ... } for the types that have a custom icon. Null for anyone who is not a member.
create or replace function fy.wall_type_icons() returns jsonb
language plpgsql stable security definer set search_path = fy, public as $$
begin
  if not exists (select 1 from fy.member where user_id = auth.uid()) then return null; end if;
  return coalesce((select jsonb_object_agg(kind, path) from fy.wall_type_icon), '{}'::jsonb);
end $$;

-- Admins only. A path sets the custom icon for that type; null puts the default icon back.
create or replace function fy.set_wall_type_icon(p_kind text, p_path text default null) returns void
language plpgsql security definer set search_path = fy, public as $$
begin
  if not fy.is_leader() then raise exception 'admins only'; end if;
  if p_kind is null or p_kind not in ('video', 'image', 'podcast', 'audiobook', 'article', 'website', 'music', 'audio', 'other') then raise exception 'unknown type'; end if;
  if p_path is null then delete from fy.wall_type_icon where kind = p_kind; return; end if;
  if p_path !~ ('^' || p_kind || '-[0-9]{6,14}\.(png|webp)$') then raise exception 'that icon name is not allowed'; end if;
  insert into fy.wall_type_icon (kind, path) values (p_kind, p_path)
  on conflict (kind) do update set path = excluded.path, updated_at = now();
end $$;

-- ---- storage ----
-- 'wall': private. Members read; each member writes and deletes only inside their own folder (the folder is their member id); admins may delete any.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('wall', 'wall', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists wall_member_read on storage.objects;
create policy wall_member_read on storage.objects for select to authenticated
  using (bucket_id = 'wall' and fy.is_member());
drop policy if exists wall_own_insert on storage.objects;
create policy wall_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'wall' and (storage.foldername(name))[1] = (select id::text from fy.member where user_id = auth.uid() limit 1));
drop policy if exists wall_own_delete on storage.objects;
create policy wall_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'wall' and ((storage.foldername(name))[1] = (select id::text from fy.member where user_id = auth.uid() limit 1) or fy.is_leader()));

-- 'wall-icons': public (the icons show on every member's wall), admins write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('wall-icons', 'wall-icons', true, 2097152, array['image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists wall_icons_public_read on storage.objects;
create policy wall_icons_public_read on storage.objects for select using (bucket_id = 'wall-icons');
drop policy if exists wall_icons_leader_insert on storage.objects;
create policy wall_icons_leader_insert on storage.objects for insert to authenticated with check (bucket_id = 'wall-icons' and fy.is_leader());
drop policy if exists wall_icons_leader_delete on storage.objects;
create policy wall_icons_leader_delete on storage.objects for delete to authenticated using (bucket_id = 'wall-icons' and fy.is_leader());

revoke all on function fy.create_wall_post(text, text, text, text, text, text, text, text, int), fy.delete_wall_post(uuid), fy.wall_type_icons(), fy.set_wall_type_icon(text, text) from public, anon;
grant execute on function fy.create_wall_post(text, text, text, text, text, text, text, text, int), fy.delete_wall_post(uuid), fy.wall_type_icons(), fy.set_wall_type_icon(text, text) to authenticated;

commit;
