// The shared door (RAY, 19 Dec): one password for the whole crew, then tap your own face. No Discord, no email.
// Step 1  POST { password }                              -> { members: [{ id, nickname, avatar, avatar_url, admin }] }
// Step 2  POST { password, member_id, admin_password? }  -> { token_hash }   (the page trades it for a login: verifyOtp)
// An admin's face also needs the admin password. Wrong passwords are counted per caller and slowed down.
// Deploy: see README.md beside this file. "Verify JWT" stays on: the page calls with the site's public key.
// Secrets RAY sets: FY_DOOR_PASSWORD, FY_ADMIN_PASSWORD. Supabase supplies SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL.
// Needs supabase/door.sql run once (the fy.door_attempt table).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import postgres from "https://deno.land/x/postgresjs@v3.4.4/mod.js";

const SITE = "https://the-farmyard.com";
const ORIGINS = [SITE, "http://localhost:8000", "http://localhost:8001"];
const MAX_FAILS = 8;          // wrong passwords allowed per caller ...
const WINDOW_MIN = 15;        // ... in this many minutes
const MAX_ALL = 30;           // wrong passwords allowed from everyone together in that time

const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : SITE,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};

// Compare by digest, so the time taken says nothing about how much of the password matched.
const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const same = async (a: string, b: string) => {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
};

Deno.serve(async (req) => {
  const h = cors(req);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const DOOR = Deno.env.get("FY_DOOR_PASSWORD") || "";
  const ADMIN = Deno.env.get("FY_ADMIN_PASSWORD") || "";
  if (DOOR.length < 4 || ADMIN.length < 4) return reply(503, { error: "The door passwords are not set yet." });

  let body: Record<string, unknown> = {};
  try { const j = await req.json(); if (j && typeof j === "object" && !Array.isArray(j)) body = j; } catch { /* empty body */ }
  const password = String(body.password ?? "").slice(0, 200);
  const adminPassword = String(body.admin_password ?? "").slice(0, 200);
  const memberId = String(body.member_id ?? "");
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64) || "unknown";

  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
  let tryId: number | null = null, missed = false;
  try {
    // Two limits: per caller, and for everyone together. The caller's address comes from a header a caller can fake,
    // so the shared limit is the one that stops a guessing run; its price is that a flood of wrong guesses shuts the
    // door on everybody for a few minutes.
    // Every call books its try first and is counted with it, so a burst of guesses cannot all slip under the limit.
    // A call that turns out right (or is turned away as over the limit) takes its booking back.
    [{ id: tryId }] = await sql`insert into fy.door_attempt (ip, what) values (${ip}, 'try') returning id`;
    const [{ mine, everyone }] = await sql`
      select count(*) filter (where ip = ${ip})::int mine, count(*)::int everyone
      from fy.door_attempt where at > now() - make_interval(mins => ${WINDOW_MIN})`;
    if (mine > MAX_FAILS || everyone > MAX_ALL) return reply(429, { error: "Too many tries. Wait a few minutes, then try again." });
    const fail = async (what: string) => {
      missed = true;
      await sql`update fy.door_attempt set what = ${what} where id = ${tryId}`;
      await sql`delete from fy.door_attempt where at < now() - interval '1 day'`;
    };

    if (!(await same(password, DOOR))) { await fail("door"); return reply(401, { error: "That's not the password." }); }

    if (!memberId) {
      const members = await sql`
        select id, nickname, avatar, avatar_url, (role = 'leader') as admin
        from fy.member where user_id is not null order by lower(nickname)`;
      return reply(200, { members });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId)) return reply(400, { error: "Which member?" });

    const [m] = await sql`select id, nickname, user_id, role from fy.member where id = ${memberId}`;
    if (!m || !m.user_id) return reply(404, { error: "No such member." });
    if (m.role === "leader" && !(await same(adminPassword, ADMIN))) {
      if (adminPassword) await fail("admin");
      return reply(401, { error: adminPassword ? "That's not the admin password." : "Admin password needed.", admin: true });
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: u, error: ue } = await admin.auth.admin.getUserById(m.user_id);
    const email = u?.user?.email;
    if (ue || !email) return reply(409, { error: `${m.nickname}'s account can't be opened this way yet. Tell the admin.` });
    const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (le || !tokenHash) return reply(502, { error: le?.message || "The door is stuck. Try again." });
    return reply(200, { token_hash: tokenHash, nickname: m.nickname });
  } catch (e) {
    console.error("door:", (e as Error).message);
    return reply(500, { error: "The door is stuck. Try again." });
  } finally {
    if (tryId != null && !missed) await sql`delete from fy.door_attempt where id = ${tryId}`.catch(() => {});
    await sql.end({ timeout: 2 });
  }
});
