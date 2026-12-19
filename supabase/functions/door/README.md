# door

The shared door: one password for the whole crew, then each member taps their own face. An admin's face
also asks for the admin password. No Discord and no email on the way in.

## Set up (RAY, once), in the Supabase dashboard

1. Run `supabase/door.sql` on the live database (`node tools/db.mjs supabase/door.sql`).
2. **Edge Functions** → **Secrets**: add `FY_DOOR_PASSWORD` (the crew's password) and `FY_ADMIN_PASSWORD`
   (yours alone). At least 4 characters each.
3. **Edge Functions** → **Deploy a new function** → **Via Editor**. Name it `door` exactly, paste in all of
   `index.ts` from this folder, and deploy.
4. Leave **Verify JWT** as it is (on): the page sends the site's public key, which passes it.
5. Set `SHARED_DOOR: true` in `config.js` and push.

## Change a password

Edit the secret in **Edge Functions** → **Secrets**. It takes effect at once. People already signed in stay
signed in on their own device; to turn everyone out as well, sign them out in **Authentication** → **Users**.

## Check it is up

`https://sqansmcqddrvbgqnrxfs.supabase.co/functions/v1/door` answers 405 (not 404) to a plain visit.
