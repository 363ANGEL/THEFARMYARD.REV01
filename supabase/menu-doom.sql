-- Run once: node tools/db.mjs supabase/menu-doom.sql  (safe to re-run)

-- Sidebar (RAY, 15 Dec): Doom, one Freedoom map a week with a weekly and a monthly board. Sits with Worms
-- in the leagues section, just under it. Visibility is left to the column default ('admin'); RAY flips it
-- to members in Admin > Pages once he has played a test run. Until this row exists the page opens by URL for a leader only.
insert into fy.room (id, label, path, icon, status, grp, parent_id, sort) values
  ('doom', 'Doom', 'doom.html', 'ph ph-skull', 'live', 'leagues', null, 22)
on conflict (id) do update set grp = excluded.grp, sort = excluded.sort;
