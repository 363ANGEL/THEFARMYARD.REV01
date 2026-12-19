-- The shared door (RAY, 19 Dec): wrong-password counter for the `door` edge function.
-- One row per wrong password; the function refuses a caller with 8 or more in 15 minutes and clears rows over a day old.
-- Nobody reads or writes it through the API: row-level security is on with no policy, and the function uses the database URL.
-- Safe to re-run.
create table if not exists fy.door_attempt (
  id   bigint generated always as identity primary key,
  ip   text not null,
  what text not null default 'door',
  at   timestamptz not null default now()
);
create index if not exists door_attempt_ip_at on fy.door_attempt (ip, at);
alter table fy.door_attempt enable row level security;
revoke all on fy.door_attempt from anon, authenticated;
