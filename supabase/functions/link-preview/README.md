# link-preview

The Wall of Doom's **Add post** form. Paste a link and this fetches the page's title and picture (its
`og:image` / `twitter:image` tags) so the square has a real picture on its back. YouTube links need no
helper (their thumbnail comes straight from the video ID). Without this helper deployed the wall still
works: a link with no picture just shows its type icon.

Members only (the caller must be signed in). Public web pages only: private and local addresses are refused.
Nothing is stored here.

## Deploy (RAY, once), in the Supabase dashboard

1. Supabase dashboard → project `sqansmcqddrvbgqnrxfs` → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it `link-preview` exactly.
3. Delete the sample code, paste in all of `index.ts` from this folder, and click **Deploy**.
4. Leave **Verify JWT** switched on.

No secrets to set.

## Or with the CLI

```sh
supabase login
supabase link --project-ref sqansmcqddrvbgqnrxfs
supabase functions deploy link-preview
```

## Check it is up

`https://sqansmcqddrvbgqnrxfs.supabase.co/functions/v1/link-preview` answers 401 (not 404) when called
without signing in.
