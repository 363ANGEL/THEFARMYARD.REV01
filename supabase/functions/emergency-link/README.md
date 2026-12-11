# emergency-link

Admin > Members > **Emergency** button. It makes a one-time sign-in link for a member who is already
signed up, so they can get in when Discord is playing up. Admins only; every link is written to the
admin log. One use, and it lapses with the project's email link expiry (about an hour).

## Deploy (RAY, once), in the Supabase dashboard

1. Supabase dashboard → project `sqansmcqddrvbgqnrxfs` → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it `emergency-link` exactly.
3. Delete the sample code, paste in all of `index.ts` from this folder, and click **Deploy**.
4. Leave **Verify JWT** switched on.

No secrets to set: Supabase supplies the URL, service key and database URL itself.

## Or with the CLI

```sh
supabase login
supabase link --project-ref sqansmcqddrvbgqnrxfs
supabase functions deploy emergency-link
```

## Check it is up

`https://sqansmcqddrvbgqnrxfs.supabase.co/functions/v1/emergency-link` answers 401 (not 404) when called
without signing in.
