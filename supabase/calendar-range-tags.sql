-- Calendar events, round 2 (RAY, 11 Dec): a From and an optional To date, tagged members (their icons show on the
-- calendar), and a picture on events whose icon is Other. Builds on calendar-events.sql. Safe to run twice.
-- Run: node tools/db.mjs supabase/calendar-range-tags.sql   (from the site folder; LIVE WRITE)
--
-- Pictures live in the private bucket 'events', object '<member id>/<uuid>.jpg'. Members read through signed URLs;
-- each member uploads and deletes only in their own folder (admins may delete any). The event row keeps the path.

alter table fy.cal_event add column if not exists end_date date;
alter table fy.cal_event add column if not exists tagged uuid[] not null default '{}';
alter table fy.cal_event add column if not exists image_path text;
alter table fy.cal_event drop constraint if exists cal_event_end_after_start;
alter table fy.cal_event add constraint cal_event_end_after_start check (end_date is null or end_date > event_date);
alter table fy.cal_event drop constraint if exists cal_event_image_path;
alter table fy.cal_event add constraint cal_event_image_path
  check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$');
alter table fy.cal_event drop constraint if exists cal_event_tagged_max;
alter table fy.cal_event add constraint cal_event_tagged_max check (cardinality(tagged) <= 30);
create index if not exists cal_event_end_idx on fy.cal_event (end_date);

-- The old six-argument versions would sit beside the new ones as overloads; drop them first.
drop function if exists fy.cal_create(text, date, time, text, text);
drop function if exists fy.cal_update(uuid, text, date, time, text, text);

-- Shared checks for create and update. Returns the cleaned tag list (league members only, no repeats).
create or replace function fy._cal_clean(me fy.member, p_date date, p_end date, p_tags uuid[], p_icon text, p_image text, p_keep_image text)
returns uuid[] language plpgsql stable security definer set search_path = fy, public as $$
declare v_tags uuid[];
begin
  if p_date is null then raise exception 'pick a date'; end if;
  if p_end is not null and p_end < p_date then raise exception 'the finish date is before the start date'; end if;
  if p_end is not null and p_end - p_date > 60 then raise exception 'an event can run for 60 days at most'; end if;
  select coalesce(array_agg(distinct t), '{}') into v_tags
    from unnest(coalesce(p_tags, '{}')) t join fy.member m on m.id = t and m.league_id = me.league_id;
  if p_image is not null and coalesce(p_icon, 'other') <> 'other' then raise exception 'pictures go on Other events only'; end if;
  -- A new picture must be in the caller's own folder; an unchanged one (already on the event) may be anyone's.
  if p_image is not null and p_image is distinct from p_keep_image and split_part(p_image, '/', 1) <> me.id::text then
    raise exception 'that picture is not yours' using errcode = '42501';
  end if;
  return v_tags;
end $$;
revoke all on function fy._cal_clean from public;

create or replace function fy.cal_create(p_title text, p_date date, p_time time default null, p_note text default null,
  p_icon text default 'other', p_end date default null, p_tags uuid[] default '{}', p_image text default null) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; v_id uuid; v_title text := btrim(coalesce(p_title, '')); v_tags uuid[];
begin
  me := fy._require_member();
  if char_length(v_title) not between 1 and 80 then raise exception 'give the event a title (up to 80 characters)'; end if;
  v_tags := fy._cal_clean(me, p_date, p_end, p_tags, p_icon, p_image, null);
  insert into fy.cal_event (league_id, created_by, title, event_date, end_date, event_time, note, icon, tagged, image_path)
  values (me.league_id, me.id, v_title, p_date, nullif(p_end, p_date), p_time, nullif(btrim(coalesce(p_note, '')), ''),
          coalesce(p_icon, 'other'), v_tags, p_image) returning id into v_id;
  perform fy._cal_notify(me, 'new', v_id, v_title, p_date, p_time);
  return v_id;
end $$;

create or replace function fy.cal_update(p_id uuid, p_title text, p_date date, p_time time default null, p_note text default null,
  p_icon text default 'other', p_end date default null, p_tags uuid[] default '{}', p_image text default null) returns void
language plpgsql security definer set search_path = fy, public as $$
declare me fy.member; e fy.cal_event; v_title text := btrim(coalesce(p_title, '')); v_tags uuid[];
begin
  me := fy._require_member();
  select * into e from fy.cal_event where id = p_id for update;
  if e.id is null then raise exception 'no such event' using errcode = 'P0002'; end if;
  if e.created_by <> me.id and me.role <> 'leader' then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(v_title) not between 1 and 80 then raise exception 'give the event a title (up to 80 characters)'; end if;
  v_tags := fy._cal_clean(me, p_date, p_end, p_tags, p_icon, p_image, e.image_path);
  update fy.cal_event set title = v_title, event_date = p_date, end_date = nullif(p_end, p_date), event_time = p_time,
    note = nullif(btrim(coalesce(p_note, '')), ''), icon = coalesce(p_icon, 'other'), tagged = v_tags, image_path = p_image,
    updated_at = now() where id = p_id;
  perform fy._cal_notify(me, 'changed', p_id, v_title, p_date, p_time);
end $$;

grant execute on function fy.cal_create(text, date, time, text, text, date, uuid[], text) to authenticated;
grant execute on function fy.cal_update(uuid, text, date, time, text, text, date, uuid[], text) to authenticated;

-- Storage: private bucket for event pictures.
insert into storage.buckets (id, name, public) values ('events', 'events', false)
on conflict (id) do update set public = false;

drop policy if exists events_member_read on storage.objects;
create policy events_member_read on storage.objects for select to authenticated
  using (bucket_id = 'events' and fy.is_member());
drop policy if exists events_own_insert on storage.objects;
create policy events_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'events' and (storage.foldername(name))[1] = (select id::text from fy.member where user_id = auth.uid() limit 1));
drop policy if exists events_own_delete on storage.objects;
create policy events_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'events' and ((storage.foldername(name))[1] = (select id::text from fy.member where user_id = auth.uid() limit 1) or fy.is_leader()));
