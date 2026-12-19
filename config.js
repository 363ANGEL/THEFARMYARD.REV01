// Public by design: the anon key only does what row-level security allows.
// Publishable key (sb_publishable_...): verified 2026-10-03 that the API accepts it on both headers this client sends.
window.FY_CONFIG = {
  SUPABASE_URL: "https://sqansmcqddrvbgqnrxfs.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_0heCKmMs1KOY3-6b1ztgKg_1NS7jSOe",
  LEAGUE_SLUG: "farmyard",
  SITE_URL: "https://the-farmyard.com",
  // Google sign-in (RAY, 11 Dec): every Google button (door, invite page, Profile link) shows only when true. Leave false
  // until a Google OAuth client is set up in Supabase > Auth > Providers and supabase/google-signin.sql has been run.
  GOOGLE_LINK: false,
  // Facebook sign-in (RAY, 11 Dec): same rule. Leave false until the Facebook provider is set up in Supabase
  // (Meta app live, app ID and secret entered) and supabase/google-signin.sql has been run (its invite gate covers every provider).
  FACEBOOK_LINK: false,
  // Email-code sign-in (RAY, 11 Dec): no password, a 6-digit code sent to the member's email. Leave false until custom SMTP
  // is set up in Supabase and the Magic Link and Confirm signup templates show {{ .Token }}. Every email-code button obeys it.
  EMAIL_CODE: false,
  // The shared door (RAY, 19 Dec): one password for the whole crew, then tap your own face; Discord becomes a small
  // "instead" link under it. True only once the `door` edge function is deployed with its two passwords set and
  // supabase/door.sql has been run (supabase/functions/door/README.md). False puts the Discord door back.
  SHARED_DOOR: true
};
