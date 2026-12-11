-- google-signin.sql: invite links work with Google as well as Discord, and members' contact details are locked (RAY, 11 Dec).
-- Idempotent, one transaction. Undo: supabase/google-signin-undo.sql.
-- BEFORE running: Supabase > Authentication > Sign In / Providers: Google set up (Google Cloud OAuth client) and
-- "Manual linking" on. Anonymous sign-ins stay OFF. Optional, keeps a copy of the live gate first:
--   select pg_get_functiondef('fy.gate_signup'::regproc);
--
-- Why a pending claim: the sign-up gate (fy.gate_signup, a BEFORE INSERT trigger on auth.users) cannot see the invite
-- token. It lets a new account through only on an invite_email / discord_username / discord_id match (and, in the
-- invite-link.sql body, while any unused link exists). A Gmail that differs from the invite email could be refused before
-- claim.html ever binds the token. So claim.html registers the token just before the Google or Discord redirect; the
-- gate trigger lets ONE new account through per registration, within 15 minutes. Only a live, unclaimed invite token can
-- be registered, so a sign-in with no valid invite is still refused. The account that gets through has no member row
-- (and can read nothing) until claim.html binds the token with fy.claim_profile, exactly as with Discord today.

begin;

-- 1. Pending claims. No grants and no policies: only the two functions below touch it.
create table if not exists fy.claim_pending (
  id bigserial primary key,
  token text not null,
  created_at timestamptz not null default now()
);
alter table fy.claim_pending enable row level security;
revoke all on fy.claim_pending from anon, authenticated;

-- claim.html calls this (signed out, as anon) just before the OAuth redirect. True = the token is a live invite.
create or replace function fy.claim_pending(p_token text) returns boolean
language plpgsql security definer set search_path = fy, public as $$
begin
  delete from fy.claim_pending where created_at < now() - interval '15 minutes';
  if not exists (select 1 from fy.claim_link c join fy.member m on m.id = c.member_id
                  where c.token = p_token and m.user_id is null
                    and (c.expires_at is null or c.expires_at > now())) then
    return false;
  end if;
  -- At most 5 waiting per token: repeated taps cannot open the gate for a crowd.
  if (select count(*) from fy.claim_pending where token = p_token) < 5 then
    insert into fy.claim_pending (token) values (p_token);
  end if;
  return true;
end $$;
revoke all on function fy.claim_pending(text) from public;
grant execute on function fy.claim_pending(text) to anon, authenticated;

-- Used only by the gate trigger's WHEN clause: takes one waiting registration, true if there was one.
create or replace function fy._gate_pending_take() returns boolean
language plpgsql volatile security definer set search_path = fy, public as $$
declare v bigint;
begin
  delete from fy.claim_pending
   where id = (select id from fy.claim_pending where created_at > now() - interval '15 minutes'
                order by created_at limit 1 for update skip locked)
  returning id into v;
  return v is not null;
end $$;
revoke all on function fy._gate_pending_take() from public, anon, authenticated;
grant usage on schema fy to supabase_auth_admin;                         -- the auth server inserts users as this role
grant execute on function fy._gate_pending_take() to supabase_auth_admin;

-- 2. The gate: the live fy.gate_signup body is left exactly as it is (the repo holds three different versions and
--    which one is live cannot be read from here). The trigger now skips it when a pending invite is waiting.
--    The WHEN runs for every insert, so ANY new sign-up inside the 15-minute window can use a waiting slot (anonymous
--    sign-ins are off, so in practice only an OAuth sign-up); an account let through this way has no member row.
drop trigger if exists fy_gate_signup on auth.users;
create trigger fy_gate_signup before insert on auth.users
  for each row when (not fy._gate_pending_take()) execute function fy.gate_signup();

-- 3. fy.claim_profile, as old-links-keep-working.sql, with one change: a Google claim keeps any discord_id the admin
--    already stored (it was overwritten with null when no Discord identity was present).
create or replace function fy.claim_profile(p_token text) returns uuid
language plpgsql security definer set search_path = fy, public as $$
declare v_member uuid; v_discord text; v_name text; n int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if exists (select 1 from fy.member where user_id = auth.uid()) then
    raise exception 'already claimed a profile' using errcode = '23505';
  end if;
  update fy.claim_link c set used_at = coalesce(c.used_at, now())
   where c.token = p_token and (c.expires_at is null or c.expires_at > now())
     and exists (select 1 from fy.member m where m.id = c.member_id and m.user_id is null)
  returning c.member_id into v_member;
  if v_member is null then
    if exists (select 1 from fy.claim_link c join fy.member m on m.id = c.member_id
                where c.token = p_token and m.user_id is null and c.expires_at <= now()) then
      raise exception 'link expired' using errcode = 'P0002';
    end if;
    raise exception 'link used or unknown' using errcode = 'P0002';
  end if;
  select i.provider_id,
         nullif(lower(coalesce(i.identity_data #>> '{custom_claims,global_name}', i.identity_data ->> 'user_name',
                               i.identity_data ->> 'preferred_username', i.identity_data ->> 'full_name', i.identity_data ->> 'name', '')), '')
    into v_discord, v_name
    from auth.identities i where i.user_id = auth.uid() and i.provider = 'discord' limit 1;
  update fy.member set user_id = auth.uid(), discord_id = coalesce(v_discord, discord_id),
         discord_username = coalesce(v_name, discord_username), claimed = true
  where id = v_member and user_id is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'link used or unknown' using errcode = 'P0002'; end if;
  return v_member;
end $$;
grant execute on function fy.claim_profile(text) to authenticated;

-- 4. Contact lock (RAY, 11 Dec): invite_email, discord_username and mobile are no longer readable by every member.
--    A member still sees their own through fy.me(); the admin reads everyone's through fy.admin_member_contacts().
revoke select (invite_email, discord_username, mobile) on fy.member from anon, authenticated;

create or replace function fy.admin_member_contacts()
returns table (id uuid, invite_email text, discord_username text, mobile text)
language plpgsql stable security definer set search_path = fy, public as $$
declare leader fy.member;
begin
  leader := fy._require_leader();
  return query select m.id, m.invite_email, m.discord_username, m.mobile from fy.member m where m.yard_id = leader.yard_id;
end $$;
revoke all on function fy.admin_member_contacts() from public, anon;
grant execute on function fy.admin_member_contacts() to authenticated;

commit;
notify pgrst, 'reload schema';
