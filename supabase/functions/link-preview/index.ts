// Link preview (Wall of Doom, 17 Dec): given a web link, returns its title and a picture, read from the page's own
// social-card tags (og:image, twitter:image). Browsers cannot read other sites' pages, so the wall asks this instead.
// Deploy: see README.md beside this file. Keep "Verify JWT" ON: only signed-in members reach it.
// Secrets: none. Nothing is stored; the wall saves the title and picture address with the post.
// It only fetches public web pages: private and local addresses are refused, redirects are followed by hand (5 at most)
// and checked each hop, the reply is read to 400 KB, and the whole thing gives up after 6 seconds.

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

const privateV4 = (h: string) => {
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const privateName = (h: string) => {
  h = h.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".") && !h.includes(":")
    || privateV4(h) || h.includes(":") /* any IPv6 literal */;
};
// A name that resolves to a private address is refused too (best effort: some hosts give no DNS access, then the name check stands).
const resolvesPrivate = async (host: string) => {
  try {
    const a = await Deno.resolveDns(host, "A");
    if (a.some(privateV4)) return true;
  } catch { /* no records or no DNS permission */ }
  try {
    const a = await Deno.resolveDns(host, "AAAA");
    if (a.length) { return a.some((x) => /^(::1?$|f[cd]|fe[89ab])/i.test(x)); }
  } catch { /* none */ }
  return false;
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();

const metaTag = (html: string, keys: string[]) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const name = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
    if (!name || !keys.includes(name)) continue;
    const c = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
    if (c) return decode(c);
  }
  return "";
};

Deno.serve(async (req) => {
  const h = cors(req);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  let url = "";
  try { url = String((await req.json()).url || "").trim(); } catch { /* empty body */ }
  let u: URL;
  try { u = new URL(url); } catch { return reply(400, { error: "That is not a web link." }); }
  if (!/^https?:$/.test(u.protocol) || url.length > 2000) return reply(400, { error: "That is not a web link." });

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    let res: Response | null = null;
    for (let hop = 0; hop < 6; hop++) {
      if (privateName(u.hostname) || await resolvesPrivate(u.hostname)) return reply(200, { title: "", image: "", images: [] });
      res = await fetch(u, {
        redirect: "manual", signal: ctl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; FarmyardLinkPreview/1.0)", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en" },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        try { u = new URL(res.headers.get("location")!, u); } catch { return reply(200, { title: "", image: "", images: [] }); }
        if (!/^https?:$/.test(u.protocol)) return reply(200, { title: "", image: "", images: [] });
        res = null; continue;
      }
      break;
    }
    if (!res || !res.ok || !/html/i.test(res.headers.get("content-type") || "")) return reply(200, { title: "", image: "", images: [] });

    // Read up to 400 KB: the tags we want live in <head>.
    const reader = res.body!.getReader();
    const dec = new TextDecoder("utf-8", { fatal: false });
    let html = "", got = 0;
    while (got < 400_000) {
      const r = await reader.read();
      if (r.done) break;
      got += r.value.length; html += dec.decode(r.value, { stream: true });
      if (got > 200_000) break;   // the head and the first stretch of the page: enough for a few candidate pictures
    }
    try { await reader.cancel(); } catch { /* done */ }

    const title = metaTag(html, ["og:title", "twitter:title"]) || decode(((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""));
    // Candidate pictures, best first: the page's own share picture(s), then the first sizeable pictures in the page. The Add a post form offers up to three.
    const found: string[] = [];
    const add = (raw: string) => {
      if (!raw || found.length >= 3) return;
      try {
        const iu = new URL(raw, u);
        if (iu.protocol !== "https:" || iu.toString().length > 2000 || /\.(svg|gif)(\?|$)/i.test(iu.pathname) || /(logo|sprite|icon|avatar|pixel|tracking|blank|spacer)/i.test(iu.pathname)) return;
        const href = iu.toString(); if (!found.includes(href)) found.push(href);
      } catch { /* skip */ }
    };
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
      const name = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
      if (!name || !["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"].includes(name)) continue;
      const c = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
      if (c) add(decode(c));
    }
    for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
      if (found.length >= 3) break;
      const w = Number((tag.match(/\bwidth\s*=\s*["']?(\d+)/i) || [])[1] || 0), hh = Number((tag.match(/\bheight\s*=\s*["']?(\d+)/i) || [])[1] || 0);
      if ((w && w < 200) || (hh && hh < 150)) continue;
      const src = (tag.match(/\bsrc\s*=\s*"([^"]+)"/i) || tag.match(/\bsrc\s*=\s*'([^']+)'/i) || [])[1];
      if (src) add(decode(src));
    }
    return reply(200, { title: title.slice(0, 140), image: found[0] || "", images: found });
  } catch {
    return reply(200, { title: "", image: "", images: [] });   // a slow or broken site is not an error: the wall falls back to the type icon
  } finally {
    clearTimeout(timer);
  }
});
