-- cigar-library.sql: the Humidor's cigars, moved out of the public repo and behind the member login (RAY, 24 Dec:
-- "we are building a library for a private audience"). Safe to re-run; it never touches rows already there.
-- Run: node tools/db.mjs supabase/cigar-library.sql   (LIVE WRITE), then load the rows from the private
-- cigar-library.rows.private.sql. NEVER commit a file holding rows: this repo is public (.gitignore blocks *.private.sql).
--
-- One row = one cigar as sold by one shop. Only id, brand, name and source are required, so a larger catalogue with
-- gaps can be loaded as it is; in_picker = true needs every field the picker shows. null = not stated, never a guess.

begin;

create table if not exists fy.cigar (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]*$'),
  brand text not null,
  name text not null,
  price_gbp numeric(8,2) check (price_gbp > 0),          -- one single cigar, never a box
  len_in numeric(5,3) check (len_in > 0),
  ring int check (ring > 0),
  shape text check (shape in ('parejo', 'belicoso', 'torpedo', 'pyramid', 'perfecto', 'chisel', 'culebra')),
  strength numeric(2,1) check (strength between 1 and 3), -- 1 mild, 2 medium, 3 full (x.5 = between)
  leaf text check (leaf in ('Light', 'Medium', 'Dark')),
  flavours text[] not null default '{}',
  shop text,
  url text check (url ~ '^https://'),
  photo text check (photo ~ '^(cigars|picks)/[a-z0-9.-]+$'), -- under assets/humidor/
  logo text check (logo ~ '^[a-z0-9.-]+$'),                  -- under assets/humidor/logos/, after 'brand-logo-'
  source text not null,                                   -- which catalogue the row came from
  checked_on date,                                        -- when price and stock were read off the shop's page
  in_picker boolean not null default false,
  check (not in_picker or (price_gbp is not null and len_in is not null and ring is not null and shape is not null
    and shop is not null and url is not null and photo is not null and checked_on is not null))
);
create index if not exists cigar_picker_idx on fy.cigar (id) where in_picker;

-- Read: signed-in members only, the same test as the private photo bucket. Nobody writes from the site.
alter table fy.cigar enable row level security;
revoke all on fy.cigar from public, anon, authenticated;
grant select on fy.cigar to authenticated;
drop policy if exists cigar_member_read on fy.cigar;
create policy cigar_member_read on fy.cigar for select to authenticated using (fy.is_member());

commit;

notify pgrst, 'reload schema';
