-- google-signin-undo.sql: undoes supabase/google-signin.sql. Idempotent, one transaction.
-- Also set GOOGLE_LINK: false in config.js. The fy.claim_profile change (keep an existing discord_id) is left in place:
-- it only stops a null overwriting a stored value.

begin;

-- 1. The gate fires for every sign-up again (its function body was never changed).
drop trigger if exists fy_gate_signup on auth.users;
create trigger fy_gate_signup before insert on auth.users
  for each row execute function fy.gate_signup();

-- 2. Pending claims gone.
drop function if exists fy._gate_pending_take();
drop function if exists fy.claim_pending(text);
drop table if exists fy.claim_pending;

-- 3. Contact details readable by members again, as before.
grant select (invite_email, discord_username, mobile) on fy.member to authenticated;
drop function if exists fy.admin_member_contacts();

commit;
notify pgrst, 'reload schema';
