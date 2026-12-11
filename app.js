/* Farmyard Hub shared client. Loaded after supabase-js UMD and config.js. */
(function () {
  const C = window.FY_CONFIG;
  const wired = C && !/REPLACE/.test(C.SUPABASE_URL + C.SUPABASE_ANON_KEY);
  /* Login storage. Some phones block website storage (iPhone "Block All Cookies", some in-app browsers).
     The login then lives only on the page it landed on and is gone on the next page: sign in, move on,
     asked to sign in again, round and round (Dan, 27 Nov). When storage is blocked the login rides in
     window.name instead, which lasts from page to page in the same tab. Untouched when storage works.
     Where first-party cookies still work, the login goes in cookies first (30 days), so it also outlasts
     closing the app's browser, with window.name kept as a mirror in case a cookie is dropped mid-tab (27 Nov). */
  const tabStore = (function () {
    try { localStorage.setItem('fy_probe', '1'); const ok = localStorage.getItem('fy_probe') === '1'; localStorage.removeItem('fy_probe'); if (ok) return null; } catch (e) {}
    const P = 'fy1:';
    const read = () => { try { return String(window.name).indexOf(P) === 0 ? JSON.parse(window.name.slice(P.length)) || {} : {}; } catch (e) { return {}; } };
    const write = o => { try { window.name = P + JSON.stringify(o); } catch (e) {} };
    const nameStore = {
      getItem(k) { const o = read(); return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null; },
      setItem(k, v) { const o = read(); o[k] = v; write(o); },
      removeItem(k) { const o = read(); delete o[k]; write(o); }
    };
    // Cookie tier: probe with a throwaway cookie, the same attributes the login cookies use.
    const ATTR = '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    const ckGet = n => { const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)')); return m ? m[1] : null; };
    const ckSet = (n, v) => { document.cookie = n + '=' + v + ATTR + '; Max-Age=2592000'; };
    const ckDel = n => { document.cookie = n + '=' + ATTR + '; Max-Age=0'; };
    let cookies = false;
    try { ckSet('fy_ck', '1'); cookies = ckGet('fy_ck') === '1'; ckDel('fy_ck'); } catch (e) {}
    if (!cookies) return nameStore;
    // Each key is stored as <key>.n (how many chunks) and <key>.0 … <key>.N, at most 3,000 characters each.
    const CH = 3000, nm = k => encodeURIComponent(k);
    const ckRemove = k => { const n = +ckGet(nm(k) + '.n') || 0; for (let i = 0; i < Math.max(n, 1); i++) ckDel(nm(k) + '.' + i); ckDel(nm(k) + '.n'); };
    const cookieStore = {
      getItem(k) { try { const n = +ckGet(nm(k) + '.n'); if (!n) return null; let s = ''; for (let i = 0; i < n; i++) { const c = ckGet(nm(k) + '.' + i); if (c == null) return null; s += c; } return decodeURIComponent(s); } catch (e) { return null; } },
      setItem(k, v) { try { ckRemove(k); const e = encodeURIComponent(v), n = Math.max(1, Math.ceil(e.length / CH)); for (let i = 0; i < n; i++) ckSet(nm(k) + '.' + i, e.slice(i * CH, (i + 1) * CH)); ckSet(nm(k) + '.n', String(n)); } catch (e) {} },
      removeItem(k) { try { ckRemove(k); } catch (e) {} }
    };
    return {
      getItem(k) { const v = cookieStore.getItem(k); return v != null ? v : nameStore.getItem(k); },
      setItem(k, v) { cookieStore.setItem(k, v); nameStore.setItem(k, v); },
      removeItem(k) { cookieStore.removeItem(k); nameStore.removeItem(k); }
    };
  })();
  const sb = wired ? supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, Object.assign({ db: { schema: 'fy' } }, tabStore ? { auth: { storage: tabStore } } : {})) : null;

  const FY = {
    sb,
    wired,
    async league() {
      if (FY._league) return FY._league;
      const { data, error } = await sb.from('league').select('*').eq('slug', C.LEAGUE_SLUG).single();
      if (error) throw error;
      return (FY._league = data);
    },
    async session() { const { data } = await sb.auth.getSession(); return data.session; },
    async me() {
      if (!(await FY.session())) return null;
      let { data, error } = await sb.rpc('me');
      if (error) throw error;
      if (!(data && data.id)) {   // not linked yet: bind a row that matches their Discord id or email (fy.link_me), then look again
        await sb.rpc('link_me').then(() => {}, () => {});   // rpc builders have no .catch
        ({ data, error } = await sb.rpc('me'));
        if (error) throw error;
      }
      return data && data.id ? data : null;
    },
    // provider: 'discord' (default) or 'google' (only offered when FY_CONFIG.GOOGLE_LINK is on).
    signIn(redirectTo, provider) {
      return sb.auth.signInWithOAuth({ provider: provider || 'discord', options: { redirectTo: redirectTo || window.location.origin + '/dashboard.html', queryParams: (provider || 'discord') === 'discord' ? { prompt: 'none' } : undefined } });   // prompt=none: Discord skips its Authorise screen for anyone who has authorised before (RAY, 11 Dec)
    },
    google: () => !!(window.FY_CONFIG || {}).GOOGLE_LINK,
    facebook: () => !!(window.FY_CONFIG || {}).FACEBOOK_LINK,
    emailCode: () => !!(window.FY_CONFIG || {}).EMAIL_CODE,
    /* The Gmail "M" envelope, one colour (currentColor), sized like a Phosphor glyph. The loaded
       Phosphor build has no Google glyph (it drew a solid square), so every Gmail button uses this (RAY, 11 Dec). */
    gmailIcon: (size, style) => `<svg class="fy-gmail" viewBox="0 0 24 24" aria-hidden="true" focusable="false" style="width:${size || '1.25rem'};height:${size || '1.25rem'};flex:none;fill:currentColor${style ? ';' + style : ''}"><path d="M3 6.6V17.5A1.5 1.5 0 0 0 4.5 19H7V10.4l5 3.8 5-3.8V19h2.5a1.5 1.5 0 0 0 1.5-1.5V6.6c0-1.4-1.6-2.2-2.7-1.3L12 10 5.7 5.3C4.6 4.4 3 5.2 3 6.6Z"/></svg>`,
    async signOut() { try { sessionStorage.removeItem('fy.voice'); } catch (e) {} await sb.auth.signOut(); location.reload(); },
    /* While a leader is previewing a named member, nothing may be written: the session is still
       theirs, so a save would land on their own row, not the member's. Reads pass through. */
    _writeRpc: /^(set_|admin_|record_|issue_|decide_|settle_|create_|delete_|link_|touch_)/,
    previewingMember() { return !!(window.Barn && Barn.previewMemberId && Barn.previewMemberId()); },
    async rpc(name, args) {
      if (FY._writeRpc.test(name) && FY.previewingMember()) {
        FY.toast('Previewing another member — nothing saves. Go back to admin first.');
        throw new Error('previewing: ' + name + ' not run');
      }
      const { data, error } = await sb.rpc(name, args || {});
      if (error) throw new Error(error.message || String(error));
      return data;
    },
    q(table) {
      const t = sb.from(table);
      if (!FY.previewingMember()) return t;
      const stop = () => { FY.toast('Previewing another member — nothing saves. Go back to admin first.'); return Promise.reject(new Error('previewing: write blocked')); };
      return new Proxy(t, { get: (o, k) => (k === 'update' || k === 'insert' || k === 'upsert' || k === 'delete') ? stop : Reflect.get(o, k).bind(o) });
    },
    // A member's face: their chosen logo (avatar_url) or the full-colour stock animal (avatar key), at every size.
    // Takes a member row or a key; px kept for callers but no longer changes the art (face marks retired, FARMYARD-STYLE.md 28 Oct).
    face(m, px) {
      if (m && typeof m === 'object' && m.avatar_url) return m.avatar_url;
      const key = m && typeof m === 'object' ? m.avatar : m;
      return `assets/avatars/${['hen', 'cock', 'pig', 'sheep', 'goat', 'cow'].includes(key) ? key : 'hen'}.svg`;
    },
    // Ringed member face (see .fy-face in farmyard.css). Returns HTML; pass a member row or key.
    faceRing(m, px, label) {
      const plain = !(m && typeof m === 'object' && m.avatar_url);
      const rw = px <= 48 ? '1.5px' : '2px';
      return `<span class="fy-face${plain ? ' plain' : ' art'}" style="--s:${px / 16}rem;--rw:${rw}" role="img" aria-label="${FY.esc(label || '')}"><img src="${FY.esc(FY.face(m, px))}" alt=""></span>`;
    },
    avatar(m) { return `<img class="avatar" src="${FY.esc(FY.face(m, 48))}" alt="" width="48" height="48">`; },
    fmt(n) { return `<span class="num">${Number(n)}</span>`; },
    toast(msg) {
      let t = document.getElementById('toast');
      if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
      t.textContent = msg; t.hidden = false;
      clearTimeout(FY._tt); FY._tt = setTimeout(() => { t.hidden = true; }, 4000);
    },
    async requireLeader() {
      let ok = false; try { ok = wired && await FY.rpc('is_leader'); } catch (e) { ok = false; }
      if (!ok) { document.body.innerHTML = '<main class="wrap"><h1>Admin only</h1><p>Sign in as RAY to use this page.</p><p><a href="tables.html">Back to the tables</a></p></main>'; throw new Error('not leader'); }
    },
    esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  };
  window.FY = FY;

  // Session expiry / sign-out in another tab: reload so the page drops member-only content.
  // Only when a session existed before, so a page that loads signed out can never reload-loop.
  if (sb) {
    let hadSession = false;
    sb.auth.getSession().then(({ data }) => { if (data.session) hadSession = true; });
    sb.auth.onAuthStateChange((ev, session) => {
      if (session) hadSession = true;
      else if (ev === 'SIGNED_OUT' && hadSession) location.reload();
      if (session) stampLogin();
    });
    // last_login (Admin shows it): stamped once per browser session, not per page load.
    // SIGNED_IN on its own is unreliable - the OAuth redirect is often handled before this
    // listener attaches - so any authenticated load stamps if this browser session has not.
    function stampLogin() {
      try { if (sessionStorage.getItem('fy_login_stamped')) return; sessionStorage.setItem('fy_login_stamped', '1'); } catch (e) {}
      sb.rpc('touch_login').then(() => {}, () => {});
    }
    sb.auth.getSession().then(({ data }) => { if (data.session) stampLogin(); });
  }

  // Invite round trip: if Discord sent the new login to any other page (for example the Site URL, because the claim URL
  // was not on the redirect allow-list), carry the saved invite token on to claim.html, which binds it.
  if (sb && !/claim\.html$/.test(location.pathname)) {
    let t = null; try { t = localStorage.getItem('fy_claim_token') || sessionStorage.getItem('fy_claim_token'); } catch (e) {}
    if (t && /^[0-9a-f]{32}$/.test(t)) {
      sb.auth.getSession().then(async ({ data }) => {
        if (!data.session) return;
        const m = await FY.me().catch(() => undefined);
        if (m === null) location.replace('claim.html?claim=' + t);
      }).catch(() => {});
    }
  }

  // Shared header: sign-in state. Pages include <header id="fy-header"></header>.
  document.addEventListener('DOMContentLoaded', async () => {
    const h = document.getElementById('fy-header');
    if (!h) return;
    if (!wired) { h.innerHTML = '<nav class="bar"><a href="dashboard.html" class="brand">The Farmyard</a><span class="muted">Not wired to the database yet</span></nav>'; return; }
    const me = await FY.me().catch(() => null);
    const s = await FY.session();
    h.innerHTML = `<nav class="bar">
      <a href="dashboard.html" class="brand">The Farmyard</a>
      <a href="dashboard.html">Dashboard</a>
      <a href="tables.html">Tables</a>
      <a href="poker.html">Poker</a>
      ${s ? `<a href="profile.html">${me ? FY.esc(me.nickname) : 'Profile'}</a>` : ''}
      ${me && me.role === 'leader' ? '<a href="admin.html">Admin</a>' : ''}
      ${s ? '<button id="fy-out" class="ghost">Sign out</button>' : '<button id="fy-in" class="pink">Sign in with Discord</button>'}
    </nav>`;
    document.getElementById('fy-in')?.addEventListener('click', () => FY.signIn());
    document.getElementById('fy-out')?.addEventListener('click', () => FY.signOut());
  });
})();
