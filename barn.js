/* The Barn shell (REV C03). Loaded after app.js on every member page.
   Barn.open(page) draws the door for a signed-out visitor, the "no profile" door for a stranger,
   sends a first-timer to New User Set-up, and otherwise draws the teal frame + 232px sidebar and
   hands back { me, session, main, root }. The sidebar is driven by the fy.room registry; the
   "In the yard" strip is filled by presence.js into #fy-online. Sub-nav rolldown: sidebar-subs.js. */
(function () {
  const esc = s => FY.esc(s);
  const DISCORD = { guild: '1490100899920740483', lounge: '1527009971999608902', parked: '1490100901464248321' };
  const VOICE_KEY = 'fy.voice';
  const voice = {
    get() { try { return sessionStorage.getItem(VOICE_KEY); } catch (e) { return null; } },
    set(k) { try { k ? sessionStorage.setItem(VOICE_KEY, k) : sessionStorage.removeItem(VOICE_KEY); } catch (e) { /* private mode */ } }
  };

  const Barn = {
    DISCORD, voice,
    face: (m, px) => FY.face(m, px),
    /* Sidebar-footer avatar: the member's face, 44px, same ring as the yard strip (.fy-face). */
    faceDot(m) { return FY.faceRing(m, 44, 'Your character'); },
    discordName(session) {
      const u = (session && session.user && session.user.user_metadata) || {};
      return u.custom_claims?.global_name || u.full_name || u.name || u.preferred_username || u.user_name || 'you';
    },
    async signOut() { voice.set(null); await FY.sb.auth.signOut(); location.href = 'dashboard.html'; },

    /* Merged into another page: the Calendar now lives on the Yard wall (RAY, 23 Nov). */
    MERGED: ['calendar'],
    /* Rooms registry, cached for the page's life. Rows: { id, label, path, icon, status, grp, parent_id, sort }. */
    async rooms() {
      if (Barn._rooms) return Barn._rooms;
      const { data, error } = await FY.q('room').select('*').order('sort');
      if (error) throw error;
      const rows = data || [];
      // Home sub-items synthesised until supabase/room-visibility.sql has added the rows.
      [{ id: 'about', label: 'About', path: 'about.html', icon: 'ph ph-question', sort: 13 },
       { id: 'admin', label: 'Admin', path: 'admin.html', icon: 'ph ph-gear-six', sort: 14 },
       { id: 'whats-next', label: "What's Next?", path: 'whats-next.html', icon: 'ph ph-thought-bubble', sort: 17 },
       // The signed-out door, previewed for the admin (RAY, 11 Dec). No registry row needed; always admin only (vis).
       { id: 'door', label: 'Sign-in page', path: 'door.html', icon: 'ph ph-door-open', sort: 10.6 }].forEach(x => {
        if (!rows.some(r => r.id === x.id)) rows.push({ ...x, status: 'ship', grp: 'home', parent_id: 'dashboard' });
      });
      rows.forEach(r => { if (r.id === 'admin') r.sort = 10.5; });   // Admin under Home, right after About (RAY, 17 Nov)
      rows.forEach(r => { if (r.id === 'about') r.sort = 10.4; });   // About is the first row under Home (RAY, 23 Nov)
      rows.sort((a, b) => (a.sort || 0) - (b.sort || 0));
      // Pages folded into another page drop out of the sidebar, Admin > Pages and the dashboard (no SQL needed).
      return (Barn._rooms = rows.filter(r => !Barn.MERGED.includes(r.id)));
    },

    /* Launch scope: members see only Home and Poker. The registry's visibility column ('admin' |
       'members') decides; until rooms-visibility.sql has run, only those two ids are 'members'.
       Profile and set-up are never gated. */
    vis(id, row) {
      if (id === 'profile' || id === 'setup') return 'members';
      if (id === 'admin' || id === 'door') return 'admin';
      if (row && row.visibility) return row.visibility;
      return id === 'dashboard' || id === 'poker' ? 'members' : 'admin';
    },
    /* View as, in the sidebar under the brand, leaders only (never rendered for members).
       Member preview swaps it for a dashed banner carrying Back to admin. It used to sit at the
       top of every page's header and had to re-seat itself whenever a page overwrote #main; the
       sidebar is built once, so it does not. */
    viewBar(side, preview, whoName) {
      const bar = document.createElement('div');
      bar.id = 'fy-viewbar';
      bar.style.cssText = 'flex:none; display:flex; flex-direction:column; gap:8px; margin:6px 2px 8px; color:var(--neon-teal);'
        + (preview ? ' padding:8px 10px; border:1px dashed var(--neon-teal); border-radius:8px; text-shadow:0 0 6px rgba(95,211,207,.5);' : ' padding:0 6px;');
      if (preview) {
        const who = (whoName ? ' as ' + FY.esc(whoName) : ' as a member');
        bar.innerHTML = `<div style="display:flex; align-items:flex-start; gap:8px;">
          <i class="ph ph-user-circle-gear" style="font-size:var(--ic-md); flex:none" aria-hidden="true"></i>
          <span style="flex:1; font-size:var(--fs-xs); letter-spacing:.04em; line-height:1.35;">Previewing${who} · nothing here saves</span></div>
          <button type="button" id="fy-back" class="btn btn-teal" style="width:100%; min-height:2rem; font-size:var(--fs-xs);">Back to admin</button>`;
        bar.querySelector('#fy-back').addEventListener('click', () => Barn.setPreview(false));
      } else {
        bar.innerHTML = `<label style="display:flex; flex-direction:column; gap:4px; color:var(--neon-teal);">
          <span style="display:flex; align-items:center; gap:8px;"><i class="ph ph-user-circle-gear" style="font-size:var(--ic-md)" aria-hidden="true"></i>
          <span class="kicker">View as</span></span>
          <select id="fy-viewas" class="input" aria-label="View as" style="width:100%; min-height:32px; padding:2px 8px; font-size:var(--fs-sm);"><option value="admin" selected>Admin</option><option value="member">Member</option></select></label>`;
        const sel = bar.querySelector('#fy-viewas');
        // Every member is an option, claimed or not: that is how a leader tests pages
        // for someone who has never signed in.
        FY.q('member').select('id,nickname').order('nickname').then(({ data }) => {
          (data || []).forEach(m => { const o = document.createElement('option'); o.value = 'member:' + m.id; o.textContent = m.nickname; sel.appendChild(o); });
        }).catch(() => {});
        sel.addEventListener('change', e => {
          const v = e.target.value;
          if (v === 'member') Barn.setPreview(true);
          else if (v.startsWith('member:')) Barn.setPreview(v.slice(7));
        });
      }
      const brand = side.querySelector('.fy-brand');
      if (brand) brand.after(bar); else side.prepend(bar);
    },

    /* View as: a UI-only preview for leaders. It never touches the real role or any RPC.
       'member' previews a generic member; 'member:<uuid>' previews that member's own pages,
       so a leader can walk the site as someone who has never signed in (RAY, 12 Nov).
       Nothing saves while it is on: FY.rpc refuses writes (app.js). */
    _viewAs() { try { return sessionStorage.getItem('fy.viewAs') || ''; } catch (e) { return ''; } },
    previewing() { return /^member(:|$)/.test(Barn._viewAs()); },
    previewMemberId() { const v = Barn._viewAs(); return v.startsWith('member:') ? v.slice(7) : null; },
    setPreview(on) {
      try {
        if (!on) sessionStorage.removeItem('fy.viewAs');
        else sessionStorage.setItem('fy.viewAs', on === true ? 'member' : 'member:' + on);
      } catch (e) { /* private mode */ }
      location.reload();
    },

    /* Logged-out door (1.0 / 2.0 / 3.0 designs, loggedOut state). opts.gmail / opts.facebook: the admin preview (door.html) shows those buttons even before GOOGLE_LINK / FACEBOOK_LINK are on. */
    door(root, opts) {
      // Back from Discord with a refusal: stay on the Discord door, which says why.
      const bounced = /[?&#]error_description=/.test(location.search + location.hash);
      if ((window.FY_CONFIG || {}).SHARED_DOOR && !bounced && !(opts && (opts.discord || opts.gmail || opts.facebook))) return Barn.sharedDoor(root);
      const g = FY.google() || !!(opts && opts.gmail);
      const fb = FY.facebook() || !!(opts && opts.facebook);
      const ec = FY.emailCode();   // no preview override: the email button shows only once EMAIL_CODE is on
      root.innerHTML = `<main class="door">
        <img class="hank" src="assets/hank-oink.png" alt="Hank">
        <div class="centre"><h1>The Farmyard.</h1><p>Members only. Hank checks the door.</p></div>
        <div class="card thin">
          <button type="button" id="barn-in" class="btn btn-primary" style="min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))"><i class="ph ph-discord-logo" style="font-size:1.25rem"></i>Sign in with Discord</button>
          ${Barn.discordHelp()}
          ${g ? `<button type="button" id="barn-in-g" class="btn btn-ghost" style="min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))">${FY.gmailIcon()}Sign in with Gmail</button>` : ''}
          ${fb ? `<button type="button" id="barn-in-f" class="btn btn-ghost" style="min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))"><i class="ph ph-facebook-logo" style="font-size:1.25rem"></i>Sign in with Facebook</button>` : ''}
          ${ec ? `<button type="button" id="barn-in-e" class="btn btn-ghost" style="min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))"><i class="ph ph-envelope-simple" style="font-size:1.25rem"></i>Sign in with email code</button>` : ''}
          <span class="barn-refused small" role="alert" style="color:var(--neon-pink-text);font-size:max(12px,var(--fs-sm))" hidden></span>
        </div></main>`;   // the "just the key" line was removed (RAY, 11 Dec)
      const u = new URL(location.href.split('#')[0]); ['error', 'error_code', 'error_description'].forEach(k => u.searchParams.delete(k));
      const back = u.toString();
      root.querySelector('#barn-in').addEventListener('click', () => FY.signIn(back));
      root.querySelector('#barn-in-g')?.addEventListener('click', () => FY.signIn(back, 'google'));
      root.querySelector('#barn-in-f')?.addEventListener('click', () => FY.signIn(back, 'facebook'));
      // Members only: create false, so an email with no account is refused before anything is made (RAY, 11 Dec).
      root.querySelector('#barn-in-e')?.addEventListener('click', ev => Barn.emailCode(ev.currentTarget.closest('.card'), { done: () => location.replace(back), back: () => Barn.door(root, opts) }));
      // The sign-up gate refused this account (no invite, no linked member): say what to do instead (11 Dec).
      const refused = new URLSearchParams(location.search).get('error_description') || new URLSearchParams(location.hash.slice(1)).get('error_description');
      if (refused) { const r = root.querySelector('.barn-refused'); r.hidden = false; r.textContent = Barn.refusedText(); }
    },
    /* The shared door (RAY, 19 Dec): one password for the whole crew, then tap your own face. Nothing leaves the
       page, so it works in any browser or in-app browser. The `door` edge function checks the password, lists the
       faces and hands back a one-use token for the chosen member; an admin's face also needs the admin password.
       The password is held only while this screen is open. Shown when FY_CONFIG.SHARED_DOOR is true. */
    sharedDoor(root) {
      const BTN = 'min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))';
      const LBL = 'display:flex;flex-direction:column;gap:6px;font-size:max(12px,var(--fs-sm));color:var(--fy-text-label)';
      const INP = 'min-height:44px;font-size:max(16px,var(--fs-body))';
      const MSG = '<span class="fy-door-msg" role="alert" style="font-size:max(12px,var(--fs-sm));line-height:1.4;color:var(--neon-pink-text)" hidden></span>';
      const C = window.FY_CONFIG || {};
      const u = new URL(location.href.split('#')[0]); ['error', 'error_code', 'error_description'].forEach(k => u.searchParams.delete(k));
      const back = u.toString();
      let password = '', members = [];
      root.innerHTML = `<main class="door">
        <img class="hank" src="assets/hank-oink.png" alt="Hank">
        <div class="centre"><h1>The Farmyard.</h1><p class="fy-door-sub">Members only. Hank checks the door.</p></div>
        <div class="card thin"></div>
        <button type="button" class="fy-door-discord" style="background:none;border:0;padding:13px 8px;min-height:44px;color:var(--neon-teal);text-decoration:underline;font:inherit;font-size:max(12px,var(--fs-sm));cursor:pointer">Sign in with Discord instead</button>
      </main>`;
      const card = root.querySelector('.card'), sub = root.querySelector('.fy-door-sub');
      root.querySelector('.fy-door-discord').addEventListener('click', () => Barn.door(root, { discord: true }));
      const say = t => { const m = card.querySelector('.fy-door-msg'); if (m) { m.hidden = !t; m.textContent = t || ''; } };
      const ask = async body => {
        try {
          const r = await fetch(C.SUPABASE_URL + '/functions/v1/door', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + C.SUPABASE_ANON_KEY },
            body: JSON.stringify(body)
          });
          const d = await r.json().catch(() => ({}));
          if (r.ok) return d;
          if (r.status === 404 && !d.error) return { error: 'The door isn\'t set up yet. Use Discord below.' };
          return { error: d.error || 'That didn\'t work. Try again.', admin: !!d.admin };
        } catch (e) { return { error: 'That didn\'t work. Check your connection and try again.' }; }
      };
      // Trade the one-use token for a login, then load the page they were after.
      const enter = async tokenHash => {
        let { error } = await FY.sb.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
        if (error) ({ error } = await FY.sb.auth.verifyOtp({ token_hash: tokenHash, type: 'email' }));
        if (error) return 'The door is stuck. Try again, or use Discord below.';
        location.replace(back);
        return '';
      };
      const stepPassword = () => {
        sub.textContent = 'Members only. Hank checks the door.';
        card.innerHTML = `<form novalidate style="display:flex;flex-direction:column;gap:12px;width:100%">
          <input type="text" name="username" autocomplete="username" value="The Farmyard" hidden>
          <label style="${LBL}">Password<input class="input" name="password" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" maxlength="200" style="${INP}"></label>
          <button type="submit" class="btn btn-primary" style="${BTN}"><i class="ph ph-door-open" style="font-size:1.25rem"></i>Open the door</button>
          ${MSG}
        </form>`;
        const f = card.querySelector('form');
        f.addEventListener('submit', async ev => {
          ev.preventDefault();
          const p = f.password.value;
          if (!p) return say('Type the password first.');
          const b = f.querySelector('[type=submit]'); b.disabled = true; say('');
          const d = await ask({ password: p });
          if (d.error) { b.disabled = false; return say(d.error); }
          password = p; members = d.members || [];
          stepFaces();
        });
      };
      const stepFaces = () => {
        sub.textContent = 'Who are you? Tap your face.';
        card.innerHTML = `<div class="fy-door-faces" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:14px 8px;width:100%">${members.map(m =>
          `<button type="button" data-id="${esc(m.id)}" style="display:flex;flex-direction:column;align-items:center;gap:8px;min-height:44px;padding:8px 4px;background:none;border:0;border-radius:10px;color:var(--fy-text);font:inherit;font-size:max(13px,var(--fs-sm));cursor:pointer">
            ${FY.faceRing(m, 64, '')}<span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.nickname)}</span>${m.admin ? '<span style="font-size:max(11px,var(--fs-xs));letter-spacing:.08em;text-transform:uppercase;color:var(--neon-pink-text);margin-top:-6px">admin</span>' : ''}</button>`).join('')}</div>
          ${members.length ? '' : '<p class="small">Nobody is on the wall yet. Ask the admin.</p>'}${MSG}`;
        card.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', async () => {
          const m = members.find(x => x.id === b.dataset.id);
          if (!m) return;
          if (m.admin) return stepAdmin(m);
          card.querySelectorAll('button[data-id]').forEach(x => { x.disabled = true; }); say('');
          const d = await ask({ password, member_id: m.id });
          const err = d.error || await enter(d.token_hash);
          if (err) { card.querySelectorAll('button[data-id]').forEach(x => { x.disabled = false; }); say(err); }
        }));
      };
      const stepAdmin = m => {
        sub.textContent = `${m.nickname} is the admin.`;
        card.innerHTML = `<form novalidate style="display:flex;flex-direction:column;gap:12px;width:100%">
          <input type="text" name="username" autocomplete="username" value="The Farmyard admin" hidden>
          <label style="${LBL}">Admin password<input class="input" name="password" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" maxlength="200" style="${INP}"></label>
          <button type="submit" class="btn btn-primary" style="${BTN}">Go in as ${esc(m.nickname)}</button>
          ${MSG}
          <button type="button" class="btn btn-ghost fy-door-back" style="${BTN}">Back to the faces</button>
        </form>`;
        const f = card.querySelector('form');
        card.querySelector('.fy-door-back').addEventListener('click', stepFaces);
        f.addEventListener('submit', async ev => {
          ev.preventDefault();
          const p = f.password.value;
          if (!p) return say('Type the admin password first.');
          const b = f.querySelector('[type=submit]'); b.disabled = true; say('');
          const d = await ask({ password, member_id: m.id, admin_password: p });
          const err = d.error || await enter(d.token_hash);
          if (err) { b.disabled = false; say(err); }
        });
        f.password.focus();
      };
      stepPassword();
    },
    /* "Forgotten your Discord login?" under every Discord button: Discord's own help pages, new tab (RAY, 11 Dec).
       Discord signs in by email, so a forgotten "username" is a forgotten email. */
    discordHelp() {
      const a = (href, text) => `<a href="${href}" target="_blank" rel="noopener" style="color:var(--neon-teal);text-decoration:underline;padding:13px 4px;display:inline-block;min-height:44px;box-sizing:border-box">${text}</a>`;
      return `<span class="small fy-discord-help" style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;column-gap:8px;margin-top:-8px;font-size:max(12px,var(--fs-sm))"><span style="flex-basis:100%;text-align:center;margin-bottom:-10px">Forgotten your Discord login?</span>${a('https://support.discord.com/hc/en-us/articles/218410947-How-to-Reset-or-Change-Your-Forgotten-Password-on-Discord', 'Reset password')}<span aria-hidden="true" style="opacity:.5">·</span>${a('https://support.discord.com/hc/en-us/articles/32557375603479-Discord-Login-Email-Troubleshooting-Guide', 'Find your email')}</span>`;
    },
    refusedText(kind) {
      if (kind === 'email') return 'That email isn\'t a Farmyard member yet. Ask the admin for an invite link.';
      const alt = [FY.google() && 'Gmail', FY.facebook() && 'Facebook'].filter(Boolean).join(' or ');
      return alt
        ? 'That account isn\'t linked to a Farmyard member. Sign in with Discord once and link ' + alt + ' on your Profile, or ask the admin for a new invite link.'
        : 'That account isn\'t a Farmyard member. Ask the admin for an invite link.';
    },
    /* Email-code sign-in (RAY, 11 Dec): two steps in one card, email then the code, no password. Works inside
       Messenger and the like, because nothing leaves the page. Replaces the contents of `card`.
       opts.create: true only on an open invite, where claim.html has registered the token so the sign-up gate lets
         this one new account through. Everywhere else false: an email with no account is refused before one is made.
       opts.before(): runs before every send (a corrected email is a new account, so it needs its own registration).
       opts.send(email): replaces the default send (Profile uses updateUser); return the error or null.
       opts.type: the verifyOtp type, 'email' by default ('email_change' on Profile).
       opts.done(): after the code is accepted. opts.back(): shows a back button (opts.backLabel, "Other ways to sign in" by default). opts.label: the email label. */
    emailCode(card, opts) {
      const o = opts || {}, WAIT = 60, LEN = +(window.FY_CONFIG || {}).EMAIL_CODE_LENGTH || 6;
      const BTN = 'min-height:max(44px,2.75rem);width:100%;font-size:max(14px,var(--fs-body))';
      const LBL = 'display:flex;flex-direction:column;gap:6px;font-size:max(12px,var(--fs-sm));color:var(--fy-text-label)';
      const MSG = '<span class="fy-code-msg" role="alert" style="font-size:max(12px,var(--fs-sm));line-height:1.4;color:var(--neon-pink-text)" hidden></span>';
      let email = '', sentAt = 0, timer = 0;
      const say = t => { const m = card.querySelector('.fy-code-msg'); if (m) { m.hidden = !t; m.textContent = t || ''; } };
      const why = e => {
        const m = String((e && (e.code || '') + ' ' + (e.message || '')) || '');
        if (/otp_disabled|signups? not allowed|database error saving new user/i.test(m)) return Barn.refusedText('email');
        if ((e && e.status === 429) || /security purposes|rate limit|too many|after \d+ seconds/i.test(m)) return 'Too many tries. Wait a minute, then try again.';
        if (/already (been )?registered|already exists|email_exists/i.test(m)) return 'That email already belongs to another Farmyard sign-in.';
        if (/invalid.*email|email.*invalid|validation/i.test(m)) return 'That email doesn\'t look right. Check it and try again.';
        return 'That didn\'t send. Check your connection and try again.';
      };
      const send = async () => {
        try { if (o.before) await o.before(); } catch (e) {}
        let error = null;
        try {
          error = o.send ? await o.send(email)
            : (await FY.sb.auth.signInWithOtp({ email, options: { shouldCreateUser: !!o.create } })).error;
        } catch (e) { error = e; }
        if (error) return why(error);
        sentAt = Date.now(); return '';
      };
      const step1 = () => {
        clearTimeout(timer);
        card.innerHTML = `<form class="fy-code" novalidate style="display:flex;flex-direction:column;gap:12px;width:100%">
          <label style="${LBL}">${esc(o.label || 'Your email')}<input class="input" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254" value="${esc(email)}" style="min-height:44px;font-size:max(16px,var(--fs-body))"></label>
          <button type="submit" class="btn btn-primary" style="${BTN}"><i class="ph ph-envelope-simple" style="font-size:1.25rem"></i>Send code</button>
          ${MSG}
          ${o.back ? `<button type="button" class="btn btn-ghost fy-code-back" style="${BTN}">${esc(o.backLabel || 'Other ways to sign in')}</button>` : ''}
        </form>`;
        const f = card.querySelector('form'), inp = f.email;
        card.querySelector('.fy-code-back')?.addEventListener('click', () => o.back());
        f.addEventListener('submit', async ev => {
          ev.preventDefault();
          email = inp.value.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say('That email doesn\'t look right. Check it and try again.');
          const b = f.querySelector('[type=submit]'); b.disabled = true; say('');
          const err = await send();
          if (err) { b.disabled = false; return say(err); }
          step2();
        });
        inp.focus();
      };
      const step2 = () => {
        card.innerHTML = `<form class="fy-code" novalidate style="display:flex;flex-direction:column;gap:12px;width:100%">
          <span style="font-size:max(12px,var(--fs-sm));line-height:1.5;color:var(--fy-text-secondary)">We sent a ${LEN}-digit code to <strong style="color:var(--fy-text);overflow-wrap:anywhere">${esc(email)}</strong>. It can take a minute, and may land in spam.</span>
          <label style="${LBL}">Code<input class="input" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="${LEN}" style="min-height:44px;font-size:max(20px,var(--fs-h3));letter-spacing:.3em;text-align:center"></label>
          <button type="submit" class="btn btn-primary" style="${BTN}">Verify</button>
          ${MSG}
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost fy-code-resend" style="flex:1 1 140px;min-height:44px;font-size:max(12px,var(--fs-sm))">Resend code</button>
            <button type="button" class="btn btn-ghost fy-code-change" style="flex:1 1 140px;min-height:44px;font-size:max(12px,var(--fs-sm))">Use a different email</button>
          </div>
        </form>`;
        const f = card.querySelector('form'), inp = f.code, rs = card.querySelector('.fy-code-resend');
        // The countdown reads the clock, not a tick count: a hidden or throttled tab still shows the right time.
        const tick = () => {
          clearTimeout(timer);
          const left = WAIT - Math.floor((Date.now() - sentAt) / 1000);
          rs.disabled = left > 0; rs.textContent = left > 0 ? `Resend in ${left}s` : 'Resend code';
          if (left > 0) timer = setTimeout(tick, 1000);
        };
        tick();
        rs.addEventListener('click', async () => {
          rs.disabled = true; say('');
          const err = await send();
          if (err) say(err); else FY.toast('New code sent.');
          tick();
        });
        card.querySelector('.fy-code-change').addEventListener('click', step1);
        const verify = async () => {
          const token = inp.value.replace(/\D/g, '');
          if (token.length !== LEN) return say(`Enter the ${LEN}-digit code from the email.`);
          const b = f.querySelector('[type=submit]'); b.disabled = true; say('');
          let error = null;
          try { error = (await FY.sb.auth.verifyOtp({ email, token, type: o.type || 'email' })).error; } catch (e) { error = e; }
          if (error) {
            b.disabled = false;
            const m = String(error.message || '');
            return say(error.status === 429 || /too many|rate limit/i.test(m) ? 'Too many tries. Wait a minute, then try again.'
              : 'That code is wrong or has expired. Check it, or tap Resend code for a new one.');
          }
          clearTimeout(timer);
          if (o.done) o.done();
        };
        f.addEventListener('submit', ev => { ev.preventDefault(); verify(); });
        // Digits only; a full code (typed, pasted or filled from the email by the phone) verifies straight away.
        inp.addEventListener('input', () => { const d = inp.value.replace(/\D/g, '').slice(0, LEN); if (d !== inp.value) inp.value = d; if (d.length === LEN) verify(); });
        inp.focus();
      };
      step1();
    },
    /* Signed in but no members row: the invite door explains it. Never the public holding page. */
    noProfile(root) {
      root.innerHTML = '<main class="door"><p class="muted">One moment…</p></main>';
      // An invite still on this device goes with them, so claim.html binds it with no second sign-in (27 Nov).
      let t = null; try { t = localStorage.getItem('fy_claim_token'); } catch (e) {} if (!t) try { t = sessionStorage.getItem('fy_claim_token'); } catch (e) {}
      location.replace(t && /^[0-9a-f]{32}$/.test(t) ? 'claim.html?claim=' + t : 'claim.html');
    },

    /* Viewport classes the design's phone/tablet overrides key off. */
    /* Narrow screens: the sidebar rolls out over the page and a scrim closes it. Nothing
       below 861px could reach the nav at all before this. */
    drawer() {
      const shell = document.getElementById('shell'), burger = document.getElementById('burger');
      if (!shell || !burger) return;
      const close = () => { shell.classList.remove('nav-open'); burger.setAttribute('aria-expanded', 'false'); };
      burger.addEventListener('click', () => {
        const on = shell.classList.toggle('nav-open');
        burger.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) { const first = shell.querySelector('.fy-side a'); if (first) first.focus(); }
      });
      const scrim = document.getElementById('scrim');
      if (scrim) scrim.addEventListener('click', close);
      const side = document.getElementById('side');
      if (side) side.addEventListener('click', ev => { if (ev.target.closest('a')) close(); });
      document.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); });
      // Mouse-over peek: tab and drawer roll out over 2s, hold 1s, roll back over 2s, whatever the
      // pointer does meanwhile, so the moving tab cannot make it flicker. Opening the drawer cancels it.
      let peekT = [];
      const endPeek = () => { peekT.forEach(clearTimeout); peekT = []; shell.classList.remove('peek', 'peek-back'); };
      burger.addEventListener('pointerenter', ev => {
        if (ev.pointerType !== 'mouse' || shell.classList.contains('nav-open') || peekT.length) return;
        shell.classList.add('peek');
        peekT.push(setTimeout(() => { shell.classList.remove('peek'); shell.classList.add('peek-back'); }, 3000));
        peekT.push(setTimeout(endPeek, 5100));
      });
      burger.addEventListener('click', endPeek);
      // The tab tucks itself away only for people with a mouse; a touch screen cannot hover.
      document.addEventListener('pointermove', ev => {
        if (ev.pointerType === 'mouse') shell.classList.add('has-mouse');
      }, { passive: true });
    },

    responsive() {
      const apply = () => {
        const w = window.innerWidth;
        document.body.classList.toggle('fy-phone', w <= 640);
        document.body.classList.toggle('fy-compact', w > 640 && w <= 1024);
      };
      apply();
      window.addEventListener('resize', apply);
    },

    async open(page, opts) {
      opts = opts || {};
      const root = document.getElementById('app') || document.body;
      if (!FY.wired) { root.innerHTML = '<main class="door"><p>Not wired to the database yet.</p></main>'; return null; }
      const session = await FY.session();
      if (!session) { Barn.door(root); return null; }
      const me = await FY.me().catch(() => null);
      if (!me) { Barn.noProfile(root); return null; }
      if (!me.setup_at && page !== 'setup') { location.replace('setup.html'); return null; }
      if (opts.bare) return { me, session, root };
      let rooms = [];
      try { rooms = await Barn.rooms(); } catch (e) { /* sidebar renders without registry rows */ }
      // me.role can be missing on a stale fy.me(); the server's own check settles it.
      const realLeader = me.role === 'leader' || !!me.is_admin || (!me.role && await FY.rpc('is_leader').then(Boolean).catch(() => false));
      const preview = realLeader && Barn.previewing();
      const leader = realLeader && !preview;
      if (!leader && Barn.vis(page, rooms.find(r => r.id === page)) !== 'members') {
        // Admin-only page: members go to the Dashboard (a leader's own member preview too).
        const ok = !preview && await FY.rpc('is_leader').then(Boolean).catch(() => false);
        if (!ok) { location.replace('dashboard.html'); return null; }
      }
      // page UI keys off role; previewing a named member stands their whole row in for yours
      let meView = preview ? { ...me, role: 'member', is_admin: false } : me;
      let previewName = null;
      if (preview) {
        const pid = Barn.previewMemberId();
        if (pid) {
          const { data } = await FY.q('member').select('*').eq('id', pid).limit(1);
          if (data && data[0]) { meView = { ...data[0], role: 'member', is_admin: false }; previewName = data[0].nickname; }
          else { Barn.setPreview(false); return null; }   // that member has gone: drop back to admin
        }
      }
      Barn.responsive();
      // The frame's layout lives in farmyard.css, not inline here: an inline style cannot be
      // overridden by a media query, which is why the narrow-screen rules never fired and the
      // page kept its 860px min-width on a phone (RAY, 2026-11-16).
      root.innerHTML = `
        <div class="fy-shell" id="shell">
          <div class="fy-frame">
            <button type="button" class="fy-burger" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="side">
              <svg viewBox="0 0 46 120" aria-hidden="true" focusable="false"><polygon class="tri" points="0.00,1.00 37.50,50.17 37.50,69.83 0.00,119.00"/><polyline class="edge" points="0.00,1.00 37.50,50.17 37.50,69.83 0.00,119.00"/><polyline class="ring" points="0.00,10.89 31.50,52.19 31.50,67.81 0.00,109.11" stroke-width="2.6"/><polyline class="ring" points="0.00,25.73 22.50,55.23 22.50,64.77 0.00,94.27" stroke-width="1.7"/><polyline class="ring" points="0.00,40.57 13.50,58.27 13.50,61.73 0.00,79.43" stroke-width="0.9"/><text class="lbl" x="17.5" y="63.4" text-anchor="middle">TAB</text></svg></button>
            <nav class="fy-side fy-sidebar" id="side" aria-label="The Barn"></nav>
            <button type="button" class="fy-scrim" id="scrim" aria-label="Close the menu" tabindex="-1"></button>
            <div class="main" id="main"></div>
          </div>
        </div>`;
      Barn.drawer();
      Barn.sidebar(document.getElementById('side'), page, meView, rooms, { leader });
      if (realLeader) Barn.viewBar(document.getElementById('side'), preview, previewName);
      return { me: meView, realMe: me, leader, preview, session, main: document.getElementById('main'), root };
    },

    /* A stub row always lands on the Room Template with its room name, never a 404, whatever
       path the registry row carries. Sub-stubs (football-results) use the parent's room copy. */
    stubPath(r) {
      if (r.status !== 'stub' || /^room\.html\?room=/.test(r.path || '')) return r.path;
      return 'room.html?room=' + encodeURIComponent(r.parent_id || r.id);
    },

    /* One registry row as a nav row. Parents are .fy-nav-item, children .nav-sub. */
    _navRow(r, current, openParent, tag, deep) {
      const sub = !!r.parent_id;
      const on = current === r.id;
      const cls = sub ? 'nav-sub' : 'fy-nav-item';
      const open = sub && (deep || openParent === r.parent_id) ? ' data-open="true"' : '';
      return `<a class="${cls}" href="${esc(Barn.stubPath(r))}" ${on ? 'aria-current="page"' : ''}${open} style="text-decoration:none${deep ? '; padding-left:2.25rem' : ''}">
        ${r.id === 'doom' ? '<i aria-hidden="true"><svg width="1.5rem" height="1.5rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h8l6 5v6l-6 5H5zM9 8v8h3l3-3v-2l-3-3z"/></svg></i>' : `<i class="${esc(r.icon)}" aria-hidden="true"></i>`}<span style="flex:1">${esc(r.label)}</span>${tag && sub && Barn.vis(r.id, r) !== 'members' ? '<span style="font-size:var(--fs-xs); letter-spacing:.08em; text-transform:uppercase; color:var(--neon-pink-text); text-shadow:none; opacity:.8;">admin</span>' : ''}</a>`;
    },

    sidebar(side, page, me, rooms, opts) {
      rooms = rooms || [];
      const leader = !!(opts && opts.leader);
      const shown = r => r.status !== 'hidden' && r.status !== 'later' && r.id !== 'humidor-admin' && (leader || Barn.vis(r.id, r) === 'members');
      // The page id marks the current row; a current child also lights its parent's group open.
      const byId = Object.fromEntries(rooms.map(r => [r.id, r]));
      const current = byId[page] ? page : ({ yard: 'dashboard' }[page] || page);
      // The top of the current page's chain (Football's Results sits under Football under Home).
      const rootOf = id => { let r = byId[id], n = 0; while (r && r.parent_id && n++ < 5) r = byId[r.parent_id]; return r ? r.id : null; };
      const openParent = byId[current] ? rootOf(current) : null;
      // A page's own sub-pages (Humidor: Vote, Results...) show only while you are on that page or one of them.
      const within = id => { let r = byId[current], n = 0; while (r && n++ < 5) { if (r.id === id) return true; r = byId[r.parent_id]; } return false; };
      const group = (grp) => {
        const parents = rooms.filter(r => r.grp === grp && !r.parent_id && shown(r));
        return parents.map(p => Barn._navRow(p, current, openParent, leader)
          + rooms.filter(c => c.parent_id === p.id && shown(c))
                 .map(c => Barn._navRow(c, current, openParent, leader)
                   + (within(c.id) ? rooms.filter(g => g.parent_id === c.id && shown(g))
                       .map(g => Barn._navRow(g, current, openParent, leader, true)).join('') : '')).join('')).join('');
      };
      const beta = group('beta');
      const sep = '<div style="margin:8px 6px 0; border-top:1px solid color-mix(in srgb, var(--neon-teal) 35%, transparent);"></div>';
      const v = voice.get();
      side.innerHTML = `
        <a class="fy-brand" href="dashboard.html" style="text-decoration:none; color:inherit;"><img src="assets/hank-oink.png" alt="Farmyard"><span>The Farmyard</span></a>
        ${group('home')}
        <div class="fy-nav-group">Leagues</div>
        ${group('leagues')}
        <div class="fy-nav-group">Vices</div>
        ${beta}
        ${sep}
        <div style="display:flex; align-items:baseline; justify-content:space-between; padding:10px 6px 4px; font-size:var(--fs-xs); letter-spacing:.08em; text-transform:uppercase; color:var(--color-neutral-400);"><span>In the yard</span></div>
        <div id="fy-online" style="flex:none; display:flex; flex-direction:column; gap:2px; min-height:5.25rem; padding:8px 6px;"></div>
        ${sep}
        <div class="fy-voice-head" id="vc">Voice channel</div>
        <button type="button" class="fy-voice fy-voice-live ${v === 'lounge' ? 'is-on' : ''}" data-voice="lounge"><i class="ph ph-speaker-high" style="font-size:var(--ic-sm)"></i><span style="flex:1">LIVE CHANNEL<small>Voice via Discord</small></span><span id="fy-vc-live" style="font-size:var(--fs-xs); font-weight:400; letter-spacing:0; color:var(--color-neutral-400); text-shadow:none;">OFF AIR</span></button>
        <button type="button" class="fy-voice fy-voice-muted ${v === 'parked' ? 'is-on' : ''}" data-voice="parked"><i class="ph ph-speaker-slash" style="font-size:var(--ic-sm)"></i><span style="flex:1">MUTED CHANNEL<small>Idle voice</small></span><span id="fy-vc-muted" style="font-size:var(--fs-xs); font-weight:400; letter-spacing:0; color:var(--color-neutral-400); text-shadow:none;">0</span></button>
        <div id="vtip"></div>
        ${sep}
        <div id="fy-footer-row" style="display:flex; gap:8px; align-items:stretch; margin-top:8px;">
        <a href="profile.html" ${current === 'profile' ? 'aria-current="page"' : ''} style="flex:1; min-width:0; display:flex; gap:10px; align-items:center; padding:6px 10px 6px 8px; border-radius:8px; font-size:var(--fs-sm); font-weight:600; color:var(--color-text); text-decoration:none; border:1px solid var(--neon-teal); box-shadow:${current === 'profile' ? 'inset 0 0 0 1.5px var(--neon-teal), 0 0 10px rgba(95,211,207,.55)' : 'none'};">
          ${Barn.faceDot(me)}
          <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(me.nickname)}</span>
          <i class="ph ph-gear" style="color:var(--color-neutral-400); font-size:var(--ic-lg)"></i></a>
        </div>`;
      Barn.voiceCounts(side);
      side.querySelectorAll('[data-voice]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.voice; voice.set(k);
        side.querySelectorAll('[data-voice]').forEach(x => x.classList.toggle('is-on', x === b));
        const tip = side.querySelector('#vtip'); tip.innerHTML = '<div style="margin:6px 6px 0; padding:8px 10px; border:1px solid #9eeae6; border-radius:6px; box-shadow:0 0 4px var(--neon-teal), 0 0 10px rgba(95,211,207,.4); font-size:var(--fs-xs); line-height:1.4; color:#c8f4f2; text-shadow:0 0 4px rgba(95,211,207,.5); animation:payDrop .25s ease-out;">Click <strong>Join Voice</strong> in Discord to confirm.</div>';
        clearTimeout(Barn._tipT); Barn._tipT = setTimeout(() => { tip.innerHTML = ''; }, 6000);
        if (window.Presence && Presence.setVoice) Presence.setVoice(true);
        window.open(`https://discord.com/channels/${DISCORD.guild}/${DISCORD[k]}`, '_blank', 'noopener');
      }));
    },

    /* Voice counts from the Discord widget JSON. Never blocks render: the buttons paint in their
       OFF AIR / 0 state at once, the last result (sessionStorage) paints immediately on a revisit,
       and the fetch runs after first paint and only updates the numbers when it returns. */
    voiceCounts(side) {
      const KEY = 'fy.widget';
      const paint = d => {
        if (!d) return;
        const live = side.querySelector('#fy-vc-live'), muted = side.querySelector('#fy-vc-muted');
        if (live) live.textContent = d.lounge > 0 ? d.lounge + ' in' : 'OFF AIR';
        if (muted) muted.textContent = String(d.parked || 0);
      };
      try { paint(JSON.parse(sessionStorage.getItem(KEY))); } catch (e) { /* no cache yet */ }
      setTimeout(async () => {
        try {
          const r = await fetch(`https://discord.com/api/guilds/${DISCORD.guild}/widget.json`);
          if (!r.ok) return;                       // widget disabled or rate-limited: keep what's painted
          const j = await r.json();
          const inCh = id => (j.members || []).filter(m => m.channel_id === id).length;
          const d = { lounge: inCh(DISCORD.lounge), parked: inCh(DISCORD.parked), t: Date.now() };
          try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode */ }
          paint(d);
        } catch (e) { /* offline: counts stay as painted */ }
      }, 0);
    },

    /* Page header picture (RAY, 23 Nov): uploaded in Admin > Pages, stored in fy.page_header. Call it AFTER the
       page has drawn main. With no row (or any error) it does nothing: no element, no gap. With one, it inserts a
       .fy-pagehdr card directly after the page's heading block (Poker's sign hangs off .pk-head, so it stays clear). */
    async pageHeader(main, pageId) {
      try {
        if (!main || !pageId) return;
        const { data, error } = await FY.q('page_header').select('url').eq('page_id', pageId).maybeSingle();
        if (error || !data || !data.url || !main.isConnected) return;
        const fig = document.createElement('div');
        fig.className = 'fy-pagehdr';
        const img = document.createElement('img'); img.src = data.url; img.alt = ''; img.decoding = 'async';
        fig.appendChild(img);
        let head = main.querySelector('.hm-head, .pk-head, .fy-pagehead');
        while (head && head.parentElement !== main) head = head.parentElement;   // the block that sits in main itself
        if (head) head.after(fig); else main.prepend(fig);
      } catch (e) { /* never block the page */ }
    },

    /* 2.0 Room Template: hang the UNDER CONSTRUCTION sign off the main content panel.
       .fy-sign is absolute (right:22px, top:-6px, tilted); the zero-height wrapper spans the panel
       edge-to-edge so those offsets measure from the teal frame, and the extra top padding keeps the
       tilted sign fully inside the frame (whose overflow would otherwise cut it off). */
    hangSign(main, html) {
      main.style.position = 'relative';
      main.style.paddingTop = '84px';
      const w = document.createElement('div');
      w.style.cssText = 'position:relative; z-index:3; height:0; margin:0 -22px;';
      w.innerHTML = html;
      main.prepend(w);
    },

    /* One letter blips out now and then; the rest of the sign hums steadily. */
    flicker(target) {
      if (!target) return;
      const go = () => {
        const el = typeof target === 'string' ? document.querySelector(target) : target;   // re-query: the title may have been redrawn
        if (!el) { setTimeout(go, 8000); return; }
        const spans = [...el.querySelectorAll('span')].filter(s => s.textContent.trim());
        const s = spans[Math.floor(Math.random() * spans.length)];
        const seq = [[0, .12], [70, 1], [160, .3], [230, 1], [420, .1], [520, 1]].slice(0, Math.random() < .5 ? 2 : 6);
        seq.forEach(([t, op]) => setTimeout(() => { if (s) s.style.opacity = op; }, t));
        setTimeout(go, 5000 + Math.random() * 11000);
      };
      setTimeout(go, 5000 + Math.random() * 11000);
    }
  };
  window.Barn = Barn;
})();
