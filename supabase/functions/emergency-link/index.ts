// Emergency link (RAY, 11 Dec): an admin makes a one-time sign-in link for a member whose Discord is playing up.
// The link signs them into their own Farmyard account: no Discord, no password, no code. One use; it lapses with
// the project's email OTP expiry (about an hour by default).
// Deploy: see README.md beside this file. Keep "Verify JWT" ON: only signed-in callers reach it, and it then
// checks the caller is an admin (fy.member.role = 'leader') in the same yard as the member.
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_DB_URL are injected by Supabase. Nothing to set.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import postgres from "https://deno.land/x/postgresjs@v3.4.4/mod.js";

const SITE = "https://the-farmyard.com";
const ORIGINS = [SITE, "http://localhost:8000", "http://localhost:8001"];

const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : SITE,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};

Deno.serve(async (req) => {
  const h = cors(req);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  if (!who?.user) return reply(401, { error: "Sign in first." });

  let memberId = "";
  try { memberId = String((await req.json()).member_id || ""); } catch { /* empty body */ }
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return reply(400, { error: "Which member?" });

  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
  try {
    const [lead] = await sql`select id, yard_id from fy.member where user_id = ${who.user.id} and role = 'leader' limit 1`;
    if (!lead) return reply(403, { error: "Admins only." });
    const [m] = await sql`select id, nickname, user_id from fy.member where id = ${memberId} and yard_id = ${lead.yard_id}`;
    if (!m) return reply(404, { error: "No such member." });
    if (!m.user_id) return reply(409, { error: `${m.nickname} has not signed in yet. Send the invite link instead.` });

    const { data: u, error: ue } = await admin.auth.admin.getUserById(m.user_id);
    const email = u?.user?.email;
    if (ue || !email) return reply(409, { error: `${m.nickname}'s account has no email, so no link can be made.` });

    const { data: link, error: le } = await admin.auth.admin.generateLink({
      type: "magiclink", email, options: { redirectTo: `${SITE}/dashboard.html` },
    });
    if (le || !link?.properties?.action_link) return reply(502, { error: le?.message || "Supabase made no link." });

    await sql`select fy._admin_log(${lead.id}::uuid, 'member', ${m.id}::text, 'emergency_link', null, 'issued')`;
    return reply(200, { url: link.properties.action_link, nickname: m.nickname });
  } catch (e) {
    return reply(500, { error: (e as Error).message });
  } finally {
    await sql.end({ timeout: 2 });
  }
});
