-- Run once: node tools/db.mjs supabase/menu-worms.sql  (safe to re-run)

-- Sidebar (RAY, 10 Dec): Worms, the arcade-cabinet room that gets the crew onto Hedgewars (free, open
-- source, same format) and into one online game called FARMYARD. Its own row under Beta testing.
-- Visibility is left to the column default ('admin'); RAY flips it to members in Admin > Pages when
-- the page is ready. Until this row exists the page opens by URL for a leader only.
insert into fy.room (id, label, path, icon, status, grp, parent_id, sort) values
  ('worms', 'Worms', 'worms.html', 'ph ph-game-controller', 'live', 'beta', null, 60)
on conflict (id) do nothing;
