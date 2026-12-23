/* 0.9 Admin Dashboard (REV C03). Tabs: Members · Pages · Humidor · Poker · League · Tokens & IOUs · Site.
   Leader only (checked here AND in every RPC). Edits save instantly; every change is written to
   fy.admin_edit by the fy.admin_* functions. Docket amounts are buy-ins (1 buy-in = 5 tk). */
(async function () {
  const B = await Barn.open('admin'); if (!B) return;
  const { me, main } = B, esc = FY.esc;
  Presence.join(me).catch(() => {});
  // Leader only: the server's fy.is_leader() decides, members go to the Dashboard.
  if (me.role !== 'leader' || !(await FY.rpc('is_leader').then(Boolean).catch(() => false))) { location.replace('dashboard.html'); return; }

  const A = { tab: location.hash.replace('#', '') || 'members', members: [] };
  const TABS = [['members', 'Members'], ['pages', 'Pages'], ['humidor', 'Humidor'], ['poker', 'Poker'], ['league', 'League'], ['tokens', 'Tokens & IOUs'], ['doom', 'Doom'], ['site', 'Site']];
  const loadMembers = async () => { A.members = (await FY.q('member').select('id,nickname,avatar,avatar_url,user_id,role,setup_at,character_id,icon_slot,last_login,tagline,birth_day,birth_month,revolut_url,created_at,claimed').order('nickname')).data || [];
    // Contact details are admin-only (google-signin.sql revokes the member grant): read them through
    // fy.admin_member_contacts. Before that SQL runs the function is missing and the columns are still readable.
    let c = await FY.sb.rpc('admin_member_contacts').then(r => r.error ? null : r.data, () => null);
    if (!c) c = await FY.q('member').select('id,invite_email,discord_username,mobile').then(r => r.data || [], () => []);
    const by = new Map((c || []).map(r => [r.id, r]));
    A.members.forEach(m => { const x = by.get(m.id) || {}; m.invite_email = x.invite_email || null; m.discord_username = x.discord_username || null; m.mobile = x.mobile || null; });
  };
  const nick = id => A.members.find(m => m.id === id)?.nickname || '?';
  const opts = sel => A.members.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.nickname)}</option>`).join('');
  // Same guard for a button too small to carry "Tap again": it glows and the toast says what is armed.
  const twoTapQuiet = (b, msg, fn) => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.style.boxShadow = 'var(--glow-pink)'; FY.toast(msg);
      setTimeout(() => { b.dataset.armed = ''; b.style.boxShadow = ''; }, 5000); return; }
    b.disabled = true; fn().catch(e => { FY.toast(e.message); b.disabled = false; });
  };
  const twoTap = (b, label, fn) => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; const t = b.textContent; b.textContent = 'Tap again'; setTimeout(() => { b.dataset.armed = ''; b.textContent = t; }, 5000); return; }
    b.disabled = true; fn().catch(e => { FY.toast(e.message); b.disabled = false; });
  };

  main.innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
      <div class="fy-pagehead"><h2 class="t-title-b">Admin</h2><span class="t-tagline">Hank's office. Edits save as you make them, and everything is logged.</span></div>
    </div>
    <div class="atabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" class="atab" role="tab" data-tab="${k}" aria-selected="${k === A.tab}">${l}</button>`).join('')}</div>
    <div id="pane" style="display:flex;flex-direction:column;gap:14px"></div>`;
  let pane = main.querySelector('#pane');
  main.querySelector('.atabs').addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]'); if (!b) return;
    A.tab = b.dataset.tab; location.hash = A.tab;
    main.querySelectorAll('.atab').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    draw();
  });

  // Online comes from the live presence channel (presence.js); Last login is fy.member.last_login,
  // stamped by fy.touch_login() when Discord signs someone in.
  // A dot, nothing else (RAY, 12 Nov): green when they are in the yard, red when they are not.
  const ONLINE = { voice: 'In voice', online: 'Online', away: 'Away' };
  const onlineCell = st => { const here = !!ONLINE[st], label = ONLINE[st] || 'Offline';
    const col = here ? 'var(--neon-green-tube, #3ddc97)' : 'var(--neon-red-tube, #e8263a)';
    return `<span title="${label}" aria-label="${label}" style="display:inline-block;width:0.625rem;height:0.625rem;border-radius:50%;background:${col};box-shadow:0 0 6px ${col}"></span>`; };
  // One subscription for the life of the page: every redraw's cells are found fresh in the DOM.
  Presence.onSync(map => { document.querySelectorAll('td[data-online]').forEach(td => { td.innerHTML = onlineCell(map[td.dataset.online]); }); });

  // ---- Members ----
  // Invite status: which contact the sign-in gate will match this row on.
  // The table says only Claimed or Unclaimed (RAY, 12 Nov); the detail panel carries the rest.
  const statusCell = m => m.user_id ? 'Claimed' : '<span style="color:var(--fy-text-label)">Unclaimed</span>';
  const invStatus = m => m.user_id
    ? (m.setup_at ? 'Claimed' : 'Claimed · set-up pending')
    : `<span style="color:var(--fy-text-label)">Invited · ${m.invite_email ? 'matches on email' : m.discord_username ? 'matches on Discord username' : 'invite link'}</span>`;
  // Role is a plain text column; Member and Admin (stored as 'leader') are the two the page offers, any other stored role still shows.
  const roleLabel = r => r === 'leader' ? 'Admin' : r ? r.charAt(0).toUpperCase() + r.slice(1).replace(/_/g, ' ') : 'Member';
  const roleTag = r => `<span style="font-size:var(--fs-xs);letter-spacing:.06em;text-transform:uppercase;padding:1px 6px;border-radius:999px;border:1px solid ${r === 'leader' ? 'var(--neon-teal)' : 'var(--fy-text-label)'};color:${r === 'leader' ? 'var(--neon-teal)' : 'var(--fy-text-label)'}">${esc(roleLabel(r))}</span>`;
  const roleOpts = cur => [...new Set(['member', 'leader', cur || 'member'])].map(r => `<option value="${esc(r)}" ${r === (cur || 'member') ? 'selected' : ''}>${esc(roleLabel(r))}</option>`).join('');
  /* Page headers card (RAY, 23 Nov): the five pages that can show a header picture, keyed by page id.
     Upload resizes to at most 1600px wide (JPEG .85), stores headers/<id>.jpg and records it with
     fy.admin_set_page_header; Remove clears the row first, then deletes the file (page-headers.sql). */
  const HDR_PAGES = [['dashboard', 'Home'], ['poker', 'Poker'], ['humidor', 'Humidor'], ['humidor-roll', 'Humidor v2.0'], ['wall', 'Events Wall'], ['profile', 'Profile']];
  const HDR_BUCKET = 'headers';
  async function pageHeadersCard() {
    let rows = [];
    try { rows = (await FY.q('page_header').select('page_id,url')).data || []; } catch (e) { rows = []; }
    const byId = Object.fromEntries(rows.map(r => [r.page_id, r.url]));
    return `<div class="acard" id="phdr-card"><div style="display:flex;flex-direction:column;gap:3px">
        <span class="t-module">Page headers</span><span class="t-tagline">One image across the top of each page. A page with none shows none.</span></div>
      <div class="phdr">${HDR_PAGES.map(([id, label]) => `<div class="phdr-row" data-hdr="${id}"><span class="phdr-name">${esc(label)}</span>
        ${byId[id] ? `<div class="phdr-img has" style="background-image:url('${esc(byId[id])}')"></div>` : '<div class="phdr-img"><span>No image</span></div>'}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label class="rowbtn" style="display:inline-flex;align-items:center;cursor:pointer">${byId[id] ? 'Replace image' : 'Upload image'}<input type="file" accept="image/*" data-hdrfile="${id}" style="display:none"></label>
          ${byId[id] ? `<button type="button" class="rowbtn warn" data-hdrrm="${id}">Remove</button>` : ''}</div></div>`).join('')}</div></div>`;
  }
  // Decode (phone photos keep their orientation), shrink to <= 1600px wide, JPEG at .85.
  const headerJpeg = async file => {
    let src, w, h;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); w = src.width; h = src.height; }
    catch (e) {
      src = await new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image();
        im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("That picture format isn't supported. Use JPG or PNG.")); }; im.src = u; });
      w = src.naturalWidth; h = src.naturalHeight;
    }
    const k = Math.min(1, 1600 / w), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("That picture format isn't supported. Use JPG or PNG.")), 'image/jpeg', .85));
  };
  // Wired once per Pages draw (each draw gets a fresh pane, so listeners never double up).
  const wireHeaders = () => {
    const card = pane.querySelector('#phdr-card'); if (!card) return;
    let busy = false;
    const redraw = async () => { const fresh = document.createElement('div'); fresh.innerHTML = await pageHeadersCard(); card.replaceWith(fresh.firstElementChild); wireHeaders(); };
    card.addEventListener('change', async ev => {
      const inp = ev.target.closest('[data-hdrfile]'); if (!inp) return;
      const id = inp.dataset.hdrfile, f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
      if (busy) return FY.toast('Upload still running.');
      busy = true; card.querySelectorAll('input[data-hdrfile],[data-hdrrm]').forEach(x => { x.disabled = true; });
      try {
        const blob = await headerJpeg(f);
        const { error } = await FY.sb.storage.from(HDR_BUCKET).upload(`${id}.jpg`, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
        if (error) throw new Error(error.message);
        const url = FY.sb.storage.from(HDR_BUCKET).getPublicUrl(`${id}.jpg`).data.publicUrl + '?v=' + Date.now();
        await FY.rpc('admin_set_page_header', { p_page: id, p_url: url });
        FY.toast(`Header saved (${Math.round(blob.size / 1024)} KB).`);
      } catch (e) { FY.toast(e.message); }
      finally { busy = false; redraw(); }
    });
    card.addEventListener('click', ev => {
      const b = ev.target.closest('[data-hdrrm]'); if (!b) return;
      if (busy) return FY.toast('Upload still running.');
      const id = b.dataset.hdrrm;
      twoTap(b, 'Remove', async () => {
        await FY.rpc('admin_clear_page_header', { p_page: id });
        const { error } = await FY.sb.storage.from(HDR_BUCKET).remove([`${id}.jpg`]);
        FY.toast(error ? 'Removed, but the file could not be deleted: ' + error.message : 'Header removed.');
        redraw();
      });
    });
  };
  async function tabMembers() {
    await loadMembers();
    // Animals (characters.sql): the Add member dropdown uses the same list, taken ones greyed. Falls back to the stock list if absent.
    const cr0 = await FY.q('character').select('id,name,img').order('name');
    const chars0 = cr0.error ? null : (cr0.data || []);
    const held0 = {};
    if (chars0) A.members.forEach(m => { if (m.character_id) held0[m.character_id] = m.nickname; });
    // THU 12TH NOV, date only (RAY, 23 Nov: no time). Fixed arrays, so no locale surprises.
    const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10 < 4 ? n % 10 : 0]);
    const lastLoginCell = m => { if (!m.last_login) return '<span style="color:var(--fy-text-label)">Never</span>';
      const d = new Date(m.last_login);
      const date = `${['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getDay()]} ${ord(d.getDate())} ${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getMonth()]}`;
      return `<span style="font-variant-numeric:tabular-nums;white-space:nowrap">${date}</span>`; };
    // Per-row Character dropdown: every animal is listed; one held by someone else is shown with the holder and disabled.
    const charCell = m => !chars0
      ? '<span style="color:var(--fy-text-label)">—</span>'
      : `<select class="input" data-char="${m.id}" aria-label="Character for ${esc(m.nickname)}" style="min-height:32px;font-size:var(--fs-sm);width:7em;max-width:7em;padding-left:6px;padding-right:2px">
          <option value="">None</option>
          ${chars0.map(c => { const by = held0[c.id], mine = c.id === m.character_id, gone = by && !mine;
            return `<option value="${c.id}" ${mine ? 'selected' : ''} ${gone ? 'disabled' : ''}>${esc(c.name)}${gone ? ' · ' + esc(by) : ''}</option>`; }).join('')}
        </select>`;
    const animalSel = chars0
      ? `<select class="input" id="nm-char" aria-label="Animal" style="min-height:40px;flex:1 1 130px;min-width:0;max-width:100%;box-sizing:border-box"><option value="">No animal yet</option>${chars0.map(c => `<option value="${c.id}" ${held0[c.id] ? 'disabled style="color:#777"' : ''}>${esc(c.name)}${held0[c.id] ? ' (taken)' : ''}</option>`).join('')}</select>`
      : `<select class="input" id="nm-av" style="min-height:40px;flex:1 1 110px;min-width:0;max-width:100%;box-sizing:border-box">${['hen', 'cock', 'pig', 'sheep', 'goat', 'cow'].map(a => `<option>${a}</option>`).join('')}</select>`;
    const contactCell = m => m.user_id
      ? `<span style="font-size:var(--fs-xs);color:var(--fy-text-label)">${esc(m.invite_email || m.discord_username || '')}</span>`
      : `<span style="display:flex;gap:6px;flex-wrap:wrap">
          <input class="input" data-inv="invite_email" data-m="${m.id}" type="email" placeholder="Invite email" maxlength="254" value="${esc(m.invite_email || '')}" style="flex:1 1 7em;width:7em;min-width:0;min-height:32px;font-size:var(--fs-sm)">
          <input class="input" data-inv="discord_username" data-m="${m.id}" placeholder="Discord username" maxlength="40" value="${esc(m.discord_username || '')}" style="flex:1 1 6em;width:6em;min-width:0;min-height:32px;font-size:var(--fs-sm)">
          <input class="input" data-inv="mobile" data-m="${m.id}" type="tel" placeholder="Mobile" maxlength="20" value="${esc(m.mobile || '')}" style="flex:1 1 5em;width:5em;min-width:0;min-height:32px;font-size:var(--fs-sm)"></span>`;
    const live = (Presence && Presence.map) ? Presence.map() : {};   // paint the current state, don't wait for the next sync
    pane.innerHTML = `<div class="acard"><div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <span class="t-module">Members</span></div>
      <div class="tscroll"><table><thead><tr><th>Member</th><th>Role</th><th>Online</th><th>Character</th><th class="wrap">Last login</th><th>Status</th><th>Email</th><th>Link</th><th><span style="position:absolute;left:-9999px">Delete</span></th></tr></thead><tbody>
      ${A.members.map(m => `<tr class="clickable" data-open="${esc(m.nickname)}" data-mid="${m.id}"><td data-nmcell="${m.id}" style="display:flex;align-items:center;gap:8px;white-space:nowrap">${FY.faceRing(m, 28, m.nickname)}<span data-nm>${esc(m.nickname)}</span><button type="button" class="rowbtn" data-rename="${m.id}" aria-label="Rename ${esc(m.nickname)}" style="min-height:26px;padding:0 8px;margin-left:auto">Edit</button></td>
        <td><select class="input" data-role="${m.id}" aria-label="Role for ${esc(m.nickname)}" style="min-height:34px;font-size:var(--fs-sm);width:auto">${roleOpts(m.role)}</select></td>
        <td data-online="${m.id}">${onlineCell(live[m.id])}</td>
        <td>${charCell(m)}</td>
        <td style="white-space:normal">${lastLoginCell(m)}</td>
        <td data-st="${m.id}">${statusCell(m)}</td>
        <td style="white-space:nowrap">${m.invite_email ? `<span title="${esc(m.invite_email)}" style="font-size:var(--fs-xs);color:var(--fy-text-label)">${esc(m.invite_email.slice(0, 6))}${m.invite_email.length > 6 ? '…' : ''}</span>` : '<span style="font-size:var(--fs-xs);color:var(--fy-text-label)">—</span>'}</td>
        <td style="white-space:nowrap">${!m.user_id ? `<button type="button" class="rowbtn" data-invcopy="${m.id}" aria-label="Copy ${esc(m.nickname)}'s invite link" style="min-height:26px;padding:0 8px">Copy</button>` : `<button type="button" class="rowbtn" data-emlink="${m.id}" aria-label="Copy a one-time emergency sign-in link for ${esc(m.nickname)}" title="One-time sign-in link: no Discord, no password. One use, about an hour." style="min-height:26px;padding:0 8px">Emergency</button>`}</td>
        <td style="white-space:nowrap">${!m.user_id && m.role !== 'leader' ? `<button type="button" class="rowbtn warn" data-rowdel="${m.id}" aria-label="Delete ${esc(m.nickname)}" style="min-height:26px;padding:0 8px">Delete</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="acard" id="mdetail" hidden></div>
      <div class="acard"><span class="t-module">Add a member</span>
      <form id="newmember" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;max-width:100%"><input class="input" id="nm-nick" placeholder="Nickname" required maxlength="24" style="min-height:40px;flex:1 1 140px;min-width:0;max-width:100%;box-sizing:border-box">
        ${animalSel}
        <select class="input" id="nm-role" aria-label="Role" autocomplete="off" style="min-height:40px;flex:1 1 110px;min-width:0;max-width:100%;box-sizing:border-box">${roleOpts('member')}</select>
        <input class="input" id="nm-email" type="email" placeholder="Invite email" maxlength="254" style="min-height:40px;flex:1 1 180px;min-width:0;max-width:100%;box-sizing:border-box">
        <input class="input" id="nm-disc" placeholder="Discord username" maxlength="40" style="min-height:40px;flex:1 1 150px;min-width:0;max-width:100%;box-sizing:border-box">
        <input class="input" id="nm-mob" type="tel" placeholder="Mobile (contact only)" maxlength="20" style="min-height:40px;flex:1 1 150px;min-width:0;max-width:100%;box-sizing:border-box">
        <button class="btn btn-primary" style="min-height:2.5rem">Add member</button></form>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Email and Discord username are optional. Copy the invite link from the member's row and send it on WhatsApp or Messenger. Mobile is contact only, never used for login.</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">An invite link is the member's way in for good: the first Discord to use it becomes that member, and after that it just signs them in. An unclaimed link lasts 4 weeks. Copy in the member's row reuses the live one, or makes a fresh one when it has run out. New link adds a fresh one and the old ones keep working.</span>
      <div id="linkbox" hidden style="display:flex;gap:8px"><input class="input" id="linkout" readonly style="flex:1;min-height:40px"><button class="rowbtn" id="copylink">Copy</button></div></div>
      <div class="acard"><span class="t-module">Icon palette</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Each animal has its own 20 slots: pick a character, then upload an image (it takes that animal's lowest free number). Click a picture to set it as the icon of whoever holds the animal; the cross removes it.</span>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label for="lg-c">Character</label><select class="input" id="lg-c" style="min-height:40px">${(chars0 || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <span id="lg-holder" style="font-size:var(--fs-xs);color:var(--fy-text-label)"></span></div>
      <div id="ip" style="display:flex;flex-direction:column;gap:14px;max-width:100%"></div></div>
      <div class="acard" id="chars"><span class="t-module">Characters</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">One farmyard animal per member. Members pick theirs on their profile. Rename, free a taken animal, or remove one; names are unique.</span>
      <div id="charlist" style="display:flex;flex-direction:column;gap:8px"></div>
      <form id="charadd" class="charrow"><input class="input" id="char-new" placeholder="New animal" maxlength="24" required style="min-height:34px;font-size:var(--fs-sm);min-width:0;width:100%"><button class="btn btn-primary" style="min-height:2.125rem;padding:0 0.75rem;font-size:var(--fs-xs);white-space:nowrap">Add animal</button><span></span><span></span><span></span></form></div>`;
    // A row opens that member's details below the table (RAY, 12 Nov): the full profile page
    // is still a click away, but the admin stays on this page.
    pane.addEventListener('click', ev => {
      const tr = ev.target.closest('tr[data-mid]');
      if (tr && !ev.target.closest('button,input,select')) showDetail(tr.dataset.mid);
    });
    // Invite link from the row (RAY, 24 Nov): one per member, good for 4 weeks (RAY, 27 Nov; was 72 hours). Copy reuses the live link;
    // once it has expired or been used, the next Copy issues a fresh one, so links renew every 4 weeks.
    pane.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-invcopy]'); if (!b) return;
      ev.stopPropagation();
      try {
        const tok = await FY.rpc('issue_claim_link', { p_member_id: b.dataset.invcopy, p_new: false, p_days: 28 });
        const url = `${location.origin}/claim.html?claim=${tok}`;
        try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 2000); }
        catch (e) { window.prompt('Copy this invite link (valid 4 weeks):', url); }
      } catch (e) { FY.toast(e.message); }
    });
    // Emergency link (RAY, 11 Dec): a signed-up member who cannot get through Discord gets a one-time sign-in link,
    // made by the emergency-link edge function (admins only, logged). Copied like the invite link.
    pane.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-emlink]'); if (!b) return;
      ev.stopPropagation();
      if (b.disabled) return;
      b.disabled = true; b.textContent = 'Making…';
      try {
        const { data, error } = await FY.sb.functions.invoke('emergency-link', { body: { member_id: b.dataset.emlink } });
        if (error) {
          let msg = error.message;
          try { msg = (await error.context.json()).error || msg; } catch (e) { /* not JSON: keep the plain message */ }
          // A function that is not deployed answers 404 with no CORS header, which the client reports as a fetch failure.
          if (error.name === 'FunctionsFetchError' || (error.context && error.context.status === 404)) msg = 'The emergency-link helper is not deployed yet (see supabase/functions/emergency-link/README.md).';
          throw new Error(msg);
        }
        try { await navigator.clipboard.writeText(data.url); b.textContent = 'Copied'; FY.toast(`${data.nickname}'s emergency link copied. One use, about an hour. Logged.`); }
        catch (e) { window.prompt(`Copy ${data.nickname}'s emergency link (one use, about an hour):`, data.url); }
      } catch (e) { FY.toast(e.message); }
      setTimeout(() => { b.disabled = false; b.textContent = 'Emergency'; }, 2000);
    });
    // Delete from the row: only unclaimed non-admins get the button; the server still refuses anyone with history.
    pane.addEventListener('click', ev => {
      const b = ev.target.closest('[data-rowdel]'); if (!b) return;
      ev.stopPropagation();
      const m = A.members.find(x => x.id === b.dataset.rowdel); if (!m) return;
      twoTap(b, 'Delete', async () => {
        await FY.rpc('admin_delete_member', { p_member: m.id });
        FY.toast(`${m.nickname} deleted. Logged.`);
        const box = pane.querySelector('#mdetail'); if (box && box.dataset.mid === m.id) { box.hidden = true; box.dataset.mid = ''; }
        await loadMembers(); draw();
      });
    });
    // Rename from the row: Edit swaps the name for an input with Save and Cancel (Enter saves, Escape cancels).
    // After a save the whole tab is redrawn so every label keyed to the old name refreshes; an open member panel is re-opened.
    pane.addEventListener('click', ev => {
      const b = ev.target.closest('[data-rename]'); if (!b) return;
      ev.stopPropagation();
      const m = A.members.find(x => x.id === b.dataset.rename), td = b.closest('td'); if (!m || !td) return;
      const original = td.innerHTML;
      td.innerHTML = `${FY.faceRing(m, 28, m.nickname)}<input class="input" data-nmin maxlength="24" value="${esc(m.nickname)}" aria-label="New name for ${esc(m.nickname)}" style="min-height:32px;font-size:var(--fs-sm);width:9em;min-width:0">
        <button type="button" class="rowbtn" data-nmsave style="min-height:30px">Save</button><button type="button" class="rowbtn" data-nmcancel style="min-height:30px">Cancel</button>`;
      const inp = td.querySelector('[data-nmin]'), stop = e => e.stopPropagation();
      td.addEventListener('click', stop);
      inp.focus(); inp.select();
      const cancel = () => { td.removeEventListener('click', stop); td.innerHTML = original; };
      const save = async () => {
        const v = inp.value.trim();
        if (!v) return FY.toast('Name cannot be empty.');
        if (v === m.nickname) return cancel();
        const sv = td.querySelector('[data-nmsave]'); sv.disabled = true;
        try {
          await FY.rpc('admin_set_member', { p_member: m.id, p_field: 'nickname', p_value: v });
          const box = pane.querySelector('#mdetail'), reopen = box && !box.hidden && box.dataset.mid === m.id;
          m.nickname = v; FY.toast('Renamed.');
          A._reopen = reopen ? m.id : null;
          draw();
        } catch (e) {
          sv.disabled = false;
          FY.toast(/duplicate|unique|already/i.test(e.message || '') ? 'That name is already taken.' : e.message);
        }
      };
      td.querySelector('[data-nmsave]').onclick = save;
      td.querySelector('[data-nmcancel]').onclick = cancel;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') cancel(); });
    });
    if (A._reopen) { const rid = A._reopen; A._reopen = null; setTimeout(() => showDetail(rid), 0); }   // after the consts below exist
    // Invite contacts save on blur (focusout bubbles; wired once, the pane node survives redraws).
    if (!pane.dataset.invWired) {
      pane.dataset.invWired = '1';
      pane.addEventListener('focusout', async ev => {
        const box = ev.target.closest && ev.target.closest('input[data-inv]'); if (!box) return;
        const m = A.members.find(x => x.id === box.dataset.m); if (!m) return;
        const f = box.dataset.inv;
        let v = box.value.trim(); if (f !== 'mobile') v = v.toLowerCase();
        box.value = v;
        if ((m[f] || '') === v) return;
        try {
          await FY.rpc('admin_set_member', { p_member: m.id, p_field: f, p_value: v });
          m[f] = v || null;
          const st = pane.querySelector(`[data-st="${m.id}"]`); if (st) st.innerHTML = statusCell(m);
          FY.toast('Saved.');
        } catch (e) { FY.toast(e.message); box.value = m[f] || ''; }
      });
    }
    pane.querySelector('#newmember').addEventListener('submit', async ev => {
      ev.preventDefault();
      const email = pane.querySelector('#nm-email').value.trim(), disc = pane.querySelector('#nm-disc').value.trim();
      const charSel = pane.querySelector('#nm-char');
      const avatarKey = () => {
        if (!charSel) return pane.querySelector('#nm-av').value;
        const c = (chars0 || []).find(x => String(x.id) === charSel.value), k = c && c.img && (c.img.match(/avatars\/([a-z]+)\.svg$/) || [])[1];
        return k || 'hen';
      };
      try {
        const newId = await FY.rpc('create_member', {
          p_nickname: pane.querySelector('#nm-nick').value.trim(), p_avatar: avatarKey(),
          p_invite_email: email || null, p_discord_username: disc || null, p_mobile: pane.querySelector('#nm-mob').value.trim() || null,
          p_role: pane.querySelector('#nm-role').value,
        });
        if (charSel && charSel.value) await FY.rpc('admin_character_assign', { p_member: newId, p_id: Number(charSel.value) });
        FY.toast('Added.'); draw();
      } catch (e) { FY.toast(e.message); }
    });
    // Role saves the moment it changes; the server (fy.admin_set_member) checks fy.is_leader() and keeps the last leader.
    pane.querySelectorAll('select[data-role]').forEach(sel => sel.addEventListener('change', async () => {
      const m = A.members.find(x => x.id === sel.dataset.role); if (!m) return;
      sel.disabled = true;
      try { await FY.rpc('admin_set_member', { p_member: m.id, p_field: 'role', p_value: sel.value }); m.role = sel.value; FY.toast('Saved.'); draw(); }
      catch (e) { FY.toast(e.message); sel.value = m.role; sel.disabled = false; }
    }));
    // Character saves the moment it changes; the server frees the old animal and clears the member's icon pick.
    pane.querySelectorAll('select[data-char]').forEach(sel => sel.addEventListener('change', async () => {
      const m = A.members.find(x => x.id === sel.dataset.char); if (!m) return;
      sel.disabled = true;
      try { await FY.rpc('admin_character_assign', { p_member: m.id, p_id: sel.value ? Number(sel.value) : null }); m.character_id = sel.value ? Number(sel.value) : null; FY.toast('Saved.'); draw(); }
      catch (e) { FY.toast(e.message); sel.value = m.character_id || ''; sel.disabled = false; }
    }));
    // ---- Member details, in place under the table ----
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fact = (k, v) => `<div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="kicker" style="font-size:var(--fs-xs);color:var(--fy-text-label)">${k}</span><span style="font-size:var(--fs-sm);overflow-wrap:anywhere">${v}</span></div>`;
    const dash = '<span style="color:var(--fy-text-label)">—</span>';
    async function showDetail(id) {
      const box = pane.querySelector('#mdetail'); if (!box) return;
      const m = A.members.find(x => x.id === id); if (!m) return;
      if (box.dataset.mid === id && !box.hidden) { box.hidden = true; box.dataset.mid = ''; return; }   // same row again closes it
      box.hidden = false; box.dataset.mid = id;
      box.innerHTML = '<p class="muted">Loading…</p>';
      const charName = (chars0 || []).find(c => c.id === m.character_id);
      const slots = m.character_id
        ? await FY.q('icon_palette').select('slot,url').eq('character_id', m.character_id).order('slot').then(r => r.data || [], () => [])
        : [];
      const bySlot = {}; slots.forEach(r => bySlot[r.slot] = r);
      const st = Presence.map ? Presence.map()[m.id] : null;
      box.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          ${FY.faceRing(m, 56, m.nickname)}
          <span style="display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 180px">
            <span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="t-module">${esc(m.nickname)}</span>${roleTag(m.role)}</span>
            <span style="font-size:var(--fs-sm);font-style:italic;color:${m.tagline ? 'var(--neon-pink-text)' : 'var(--fy-text-label)'}">${esc(m.tagline || 'No tagline yet.')}</span></span>
          <span style="display:flex;gap:8px;flex-wrap:wrap"><button class="rowbtn" id="md-viewas">View the yard as them</button>
          <a class="rowbtn" href="profile.html?view=admin&user=${encodeURIComponent(m.nickname)}" style="display:inline-flex;align-items:center;text-decoration:none">Open full profile</a>
          <button class="rowbtn" id="md-close">Close</button></span></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px 14px">
          ${fact('Online', onlineCell(st))}
          ${fact('Character', charName ? esc(charName.name) : dash)}
          ${fact('Last login', lastLoginCell(m))}
          ${fact('Status', invStatus(m))}
          ${fact('Birthday', m.birth_day && m.birth_month ? m.birth_day + ' ' + MONTHS[m.birth_month - 1] : dash)}
          ${fact('Joined', m.created_at ? new Date(m.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : dash)}
          ${fact('Email', m.invite_email ? esc(m.invite_email) : dash)}
          ${fact('Discord', m.discord_username ? esc(m.discord_username) : dash)}
          ${fact('Mobile', m.mobile ? esc(m.mobile) : dash)}
          ${fact('Revolut', m.revolut_url ? esc(m.revolut_url) : dash)}
        </div>
        ${m.user_id ? '' : `<div style="display:flex;flex-direction:column;gap:8px;padding-top:4px;border-top:1px solid rgba(95,211,207,.22)">
          <span class="kicker" style="font-size:var(--fs-xs);color:var(--fy-text-label)">Invite · contacts save as you leave each box. The link is theirs to keep, and lasts 4 weeks until it is claimed</span>
          ${contactCell(m)}
          <span style="display:flex;gap:6px;flex-wrap:wrap"><button class="rowbtn" data-link="${m.id}">Copy invite link</button><button class="rowbtn" data-link="${m.id}" data-new="1">New link</button>${m.role === 'leader' ? '' : `<button class="rowbtn warn" data-del="${m.id}">Delete member</button>`}</span></div>`}
        <span class="kicker" style="font-size:var(--fs-xs);color:var(--fy-text-label)">Icon ${charName ? '· ' + esc(charName.name) + "'s 20 slots · click one to make it theirs" : '· no animal yet, so no slots'}</span>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:clamp(10px,1.6vw,20px);width:100%">
          ${Array.from({ length: 20 }, (_, k) => { const n = k + 1, r = bySlot[n];
            if (!r) return `<span style="aspect-ratio:1/1;border-radius:50%;border:2px dashed rgba(95,211,207,.35);display:grid;place-items:center;color:var(--fy-text-label);font-size:var(--fs-xs)">${n}</span>`;
            const on = m.icon_slot === n || m.avatar_url === r.url;
            return `<button type="button" data-mdpick="${n}" aria-label="Set icon ${n} for ${esc(m.nickname)}" aria-pressed="${on}" style="aspect-ratio:1/1;padding:0.1875rem;box-sizing:border-box;border-radius:50%;cursor:pointer;border:2px solid ${on ? 'var(--neon-green-tube)' : 'rgba(95,211,207,.45)'};box-shadow:${on ? 'var(--glow-green)' : 'none'};background:#0a1a1a url('${esc(r.url)}') center/contain no-repeat;background-origin:content-box"></button>`; }).join('')}
        </div>`;
      box.querySelector('#md-close').onclick = () => { box.hidden = true; box.dataset.mid = ''; };
      // Walk the site as this member, claimed or not. Read-only: writes are refused while it is on.
      box.querySelector('#md-viewas').onclick = () => Barn.setPreview(m.id);
      // Invite link and delete live here now, so they are wired here.
      box.querySelectorAll('button[data-link]').forEach(b => b.onclick = async () => {
        try {
          const tok = await FY.rpc('issue_claim_link', { p_member_id: b.dataset.link, p_new: !!b.dataset.new, p_days: 28 });
          const url = `${location.origin}/claim.html?claim=${tok}`;
          const lab = b.textContent;
          try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; setTimeout(() => { b.textContent = lab; }, 2000); }
          catch (e) { const lb = pane.querySelector('#linkbox'); lb.hidden = false; pane.querySelector('#linkout').value = url; pane.querySelector('#linkout').select(); }
        } catch (e) { FY.toast(e.message); }
      });
      // Never a claimed member or a leader; the RPC also refuses anyone with poker, token or
      // league history. Two taps, because a browser may suppress confirm().
      box.querySelectorAll('button[data-del]').forEach(b => b.onclick = () => twoTap(b, 'Delete member', async () => {
        await FY.rpc('admin_delete_member', { p_member: m.id });
        FY.toast(`${m.nickname} removed. Their invite and claim link stop working.`);
        box.hidden = true; box.dataset.mid = ''; draw();
      }));
      box.querySelectorAll('[data-mdpick]').forEach(b => b.onclick = async () => {
        try { await FY.rpc('admin_icon_set', { p_member: m.id, p_slot: Number(b.dataset.mdpick) });
          const r = bySlot[Number(b.dataset.mdpick)]; m.icon_slot = Number(b.dataset.mdpick); if (r) m.avatar_url = r.url;
          FY.toast('Icon set.'); showDetail(id); showDetail(id); }
        catch (e) { FY.toast(e.message); }
      });
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // Icon palette: one Upload box beside 20 numbered slots. The slots belong to the ANIMAL;
    // a click sets the icon of whoever holds it (icons-per-character.sql).
    const ICON_BUCKET = 'icons';
    let palette = [];
    let picked = null;   // the slot clicked but not yet saved (RAY, 23 Nov: pick, then Save selection)
    const holderOf = id => A.members.find(m => m.character_id === id) || null;
    const drawIcons = async () => {
      if (!chars0 || !chars0.length) { pane.querySelector('#ip').innerHTML = '<span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Add an animal below first — the icon slots belong to the animal.</span>'; return; }
      let sel = Number(A._logoChar); if (!chars0.some(c => c.id === sel)) sel = chars0[0].id;
      A._logoChar = sel;
      try { palette = (await FY.q('icon_palette').select('slot,url').eq('character_id', sel).order('slot')).data || []; } catch (e) { palette = []; }
      const bySlot = {}; palette.forEach(r => bySlot[r.slot] = r);
      const holder = holderOf(sel);
      const hEl = pane.querySelector('#lg-holder');
      if (hEl) hEl.innerHTML = holder
        ? `Held by <strong style="color:var(--neon-teal)">${esc(holder.nickname)}</strong> · pick a picture, then Save selection to make it theirs`
        : 'Nobody holds this animal, so a picture cannot be anyone&rsquo;s icon yet. Give it to a member in the Members table.';
      const cur = (holder || {}).avatar_url;
      const full = palette.length >= 20;
      if (picked && !bySlot[picked]) picked = null;
      const pickedUrl = picked && bySlot[picked].url;
      const canSave = !!(holder && picked && pickedUrl !== cur);
      const saveWhy = !holder ? 'No one holds this animal yet. Give it to a member in the Members table first.'
        : !picked ? 'Pick a picture first.' : pickedUrl === cur ? 'That picture is already their icon.' : 'Make the picked picture ' + holder.nickname + "'s icon";
      const slot = n => {
        const r = bySlot[n];
        if (!r) return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><span style="width:4rem;height:4rem;border-radius:50%;border:2px dashed rgba(95,211,207,.35);display:grid;place-items:center;color:var(--fy-text-label);font-size:var(--fs-sm)">${n}</span></div>`;
        const on = cur && cur === r.url, chosen = picked === n;
        // Green ring = the icon in use; dashed bright teal ring = picked, waiting for Save selection.
        return `<div style="position:relative;display:flex;flex-direction:column;align-items:center;gap:4px">
          <button type="button" data-ipick="${n}" aria-label="Pick icon ${n}" aria-pressed="${chosen ? 'true' : 'false'}" style="width:4rem;height:4rem;border-radius:50%;padding:0.1875rem;box-sizing:border-box;cursor:pointer;border:${chosen ? '3px dashed var(--neon-teal)' : '2px solid ' + (on ? 'var(--neon-green-tube)' : 'rgba(95,211,207,.45)')};box-shadow:${chosen ? 'var(--glow-teal)' : on ? 'var(--glow-green)' : 'none'};background:#0a1a1a url('${esc(r.url)}') center/contain no-repeat;background-origin:content-box"></button>
          <button type="button" data-irm="${n}" aria-label="Remove icon ${n}" style="position:absolute;top:-4px;right:-4px;width:1.375rem;height:1.375rem;border-radius:50%;padding:0;cursor:pointer;border:1px solid var(--neon-pink-tube);background:#0a1a1a;color:var(--neon-pink-text);font-size:var(--fs-sm);line-height:1">&#10005;</button>
          <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">${n}</span></div>`;
      };
      // The 20 slots fill the module, five to a line; Upload sits under them (RAY, 12 Nov).
      pane.querySelector('#ip').innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:14px clamp(10px,1.6vw,20px);width:100%">${Array.from({ length: 20 }, (_, k) => slot(k + 1)).join('')}</div>
        <div style="align-self:center;display:flex;gap:10px;flex-wrap:wrap;justify-content:center">
        <label style="min-height:34px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;text-align:center;padding:0 14px;border:1.5px dashed var(--neon-teal);border-radius:8px;color:var(--fy-text);font-size:var(--fs-xs);white-space:nowrap;cursor:${full ? 'not-allowed' : 'pointer'};opacity:${full ? '.45' : '1'}">
          <span>Upload image</span><span style="color:var(--fy-text-label)">${full ? 'Palette full' : 'PNG or JPG'}</span>
          <input type="file" id="ip-file" accept="image/*" ${full ? 'disabled' : ''} style="display:none"></label>
        <label style="min-height:34px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;text-align:center;padding:0 14px;border:1.5px dashed var(--neon-teal);border-radius:8px;color:var(--fy-text);font-size:var(--fs-xs);white-space:nowrap;cursor:${full ? 'not-allowed' : 'pointer'};opacity:${full ? '.45' : '1'}">
          <span>Batch upload</span><span style="color:var(--fy-text-label)">${full ? 'Palette full' : 'PNG or JPG, several'}</span>
          <input type="file" id="ip-batch" accept="image/*" multiple ${full ? 'disabled' : ''} style="display:none"></label>
        <button type="button" class="btn btn-primary" id="ip-save" ${canSave ? '' : 'disabled'} title="${esc(saveWhy)}" style="min-height:34px;padding:0 14px;font-size:var(--fs-xs)">Save selection</button></div>`;
    };
    await drawIcons();
    // Characters: list, rename, free, remove, add. The server (fy.admin_character_*) is leader-only and keeps names unique per yard.
    const drawChars = async () => {
      const box = pane.querySelector('#charlist');
      const cr = await FY.q('character').select('id,name,img').order('name');
      if (cr.error) { box.innerHTML = '<span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Characters are not set up yet (characters.sql has not been run).</span>'; pane.querySelector('#charadd').hidden = true; return; }
      const chars = cr.data || [], holders = {};
      ((await FY.q('member').select('nickname,character_id').not('character_id', 'is', null)).data || []).forEach(m => { holders[m.character_id] = m.nickname; });
      // One grid for every row, so the columns line up down the list.
      box.innerHTML = chars.length ? chars.map(c => `<div class="charrow" data-c="${c.id}">
          <input class="input" data-cname="${c.id}" value="${esc(c.name)}" maxlength="24" aria-label="Animal name" style="min-height:34px;font-size:var(--fs-sm);min-width:0;width:100%">
          <button class="rowbtn" data-crename="${c.id}">Rename</button>
          <span style="font-size:var(--fs-xs);color:var(--fy-text-label);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${holders[c.id] ? 'Taken by ' + esc(holders[c.id]) : 'Free'}</span>
          ${holders[c.id] ? `<button class="rowbtn" data-cfree="${c.id}">Free</button>` : '<span></span>'}
          <button class="rowbtn warn" data-cdel="${c.id}">Remove</button></div>`).join('') : '<span style="font-size:var(--fs-xs);color:var(--fy-text-label)">No animals yet.</span>';
      const byId = id => chars.find(c => String(c.id) === String(id));
      const run = async (fn, ok) => { try { await fn(); FY.toast(ok); drawChars(); } catch (e) { FY.toast(e.message); } };
      box.querySelectorAll('[data-crename]').forEach(b => b.onclick = () => run(() => FY.rpc('admin_character_rename', { p_id: Number(b.dataset.crename), p_name: box.querySelector(`[data-cname="${b.dataset.crename}"]`).value.trim() }), 'Renamed.'));
      box.querySelectorAll('[data-cfree]').forEach(b => b.onclick = () => run(() => FY.rpc('admin_character_free', { p_id: Number(b.dataset.cfree) }), 'Freed.'));
      box.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => {
        const c = byId(b.dataset.cdel);
        twoTap(b, 'Remove', async () => {
          await FY.rpc('admin_character_remove', { p_id: c.id });
          FY.toast(`${c.name} removed.${holders[c.id] ? ' ' + holders[c.id] + ' now has no animal.' : ''}`); drawChars();
        });
      });
    };
    pane.querySelector('#charadd').addEventListener('submit', ev => {
      ev.preventDefault();
      const inp = pane.querySelector('#char-new'), name = inp.value.trim(); if (!name) return;
      FY.rpc('admin_character_add', { p_name: name }).then(() => { inp.value = ''; FY.toast('Added.'); drawChars(); }, e => FY.toast(e.message));
    });
    await drawChars();
    const lgc = pane.querySelector('#lg-c');
    if (lgc) { lgc.value = A._logoChar || ''; lgc.addEventListener('change', ev => { A._logoChar = Number(ev.target.value); picked = null; drawIcons(); }); }
    // Square-crop to 256px PNG, upload to icons/<member>/slot-N.png, then record it (the RPC is leader-only and checks the URL).
    const squarePng = file => new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { const S = 256, m = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = S; c.height = S;
        c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S); URL.revokeObjectURL(url); c.toBlob(b => b ? res(b) : rej(new Error('Could not read that image.')), 'image/png'); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not an image.')); }; img.src = url;
    });
    // One slot: next free number, crop, upload, record. Shared by Upload image and Batch upload so they cannot drift.
    const putIcon = async (f, who) => {
      const n = await FY.rpc('admin_icon_next', { p_character: who });
      const blob = await squarePng(f);
      const { error } = await FY.sb.storage.from(ICON_BUCKET).upload(`${who}/slot-${n}.png`, blob, { contentType: 'image/png', upsert: true, cacheControl: '3600' });
      if (error) throw new Error(error.message);
      const url = FY.sb.storage.from(ICON_BUCKET).getPublicUrl(`${who}/slot-${n}.png`).data.publicUrl + '?v=' + Date.now();
      await FY.rpc('admin_icon_add', { p_character: who, p_slot: n, p_url: url });
      return n;
    };
    // One upload at a time: admin_icon_next reserves nothing, so overlapping runs would hit the same slot.
    let iconBusy = false;
    const setBusy = on => { iconBusy = on; pane.querySelectorAll('#ip-file,#ip-batch,#lg-c').forEach(el => { el.disabled = on; }); };
    pane.querySelector('#ip').addEventListener('change', async ev => {
      const id = ev.target.id;
      if (id !== 'ip-file' && id !== 'ip-batch') return;
      const files = [...(ev.target.files || [])]; ev.target.value = ''; if (!files.length) return;
      if (iconBusy) return FY.toast('Upload still running.');
      setBusy(true);
      try {
        if (!A._logoChar) throw new Error('Pick a character first.');
        const who = A._logoChar;
        if (id === 'ip-file') {
          const n = await putIcon(files[0], who);
          FY.toast(`Added as icon ${n}.`);
        } else {
          files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          const free = Math.max(0, 20 - palette.length);
          const list = files.slice(0, free), skipped = files.length - list.length;
          let done = 0, why = '';
          for (const f of list) {
            try { await putIcon(f, who); done++; FY.toast(`Uploaded ${done} of ${list.length}…`); }
            catch (e) { why = `${f.name}: ${e.message}`; break; }
          }
          FY.toast(`${done} of ${list.length} added.` + (skipped ? ` Only ${free} free slot${free === 1 ? '' : 's'}, ${skipped} skipped.` : '') + (why ? ' Stopped: ' + why : ''));
        }
      } catch (e) { FY.toast(e.message); }
      finally { setBusy(false); picked = null; drawIcons(); }
    });
    pane.querySelector('#ip').addEventListener('click', async ev => {
      const pick = ev.target.closest('[data-ipick]'), rm = ev.target.closest('[data-irm]'), save = ev.target.closest('#ip-save');
      try {
        if (pick) {
          // A click only picks (or un-picks); nothing is written until Save selection.
          const n = Number(pick.dataset.ipick);
          picked = picked === n ? null : n; drawIcons();
        } else if (save) {
          const m = holderOf(A._logoChar), n = picked;
          if (!m || !n) return;
          if (iconBusy) return FY.toast('Upload still running.');
          setBusy(true); save.disabled = true;
          try {
            await FY.rpc('admin_icon_set', { p_member: m.id, p_slot: n });
            const r = palette.find(p => p.slot === n); if (r) m.avatar_url = r.url;
            FY.toast(`Icon saved for ${m.nickname}.`);
          } finally { setBusy(false); picked = null; drawIcons(); }
        } else if (rm) {
          const n = Number(rm.dataset.irm);
          const who = A._logoChar, wm = holderOf(who);
          twoTapQuiet(rm, `Tap the cross again to remove icon ${n}.${wm ? ' ' + wm.nickname + ' goes back to the stock animal.' : ''}`, async () => {
            const r = palette.find(p => p.slot === n);
            await FY.rpc('admin_icon_remove', { p_character: who, p_slot: n });
            if (wm && r && wm.avatar_url === r.url) wm.avatar_url = null;
            const { error } = await FY.sb.storage.from(ICON_BUCKET).remove([`${who}/slot-${n}.png`]);
            picked = null;
            FY.toast(error ? 'Removed, but the file could not be deleted: ' + error.message : 'Removed.'); drawIcons();
          });
        }
      } catch (e) { FY.toast(e.message); }
    });
  }

  // ---- Humidor ----
  function tabHumidor() {
    pane.innerHTML = `<div class="acard"><span class="t-module">The Humidor</span>
      <p style="margin:0;font-size:var(--fs-sm);color:var(--fy-text-secondary)">The Humidor still runs on its own pages. Slice 2 brings it under the shell.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <a class="btn btn-primary" href="humidor-admin.html" style="min-height:44px">Open Humidor admin</a>
        <a class="btn btn-ghost" href="humidor.html" style="min-height:44px">Open the Humidor</a></div></div>`;
  }

  // ---- Poker: file a night + filed dockets (edit buy-ins / winner, delete) ----
  async function tabPoker() {
    await loadMembers();
    const [events, ious, scores] = await Promise.all([
      FY.q('event').select('id,type_key,played_at,note,voided_at').eq('type_key', 'poker').is('voided_at', null).order('played_at', { ascending: false }).limit(25).then(r => r.data || []),
      FY.rpc('my_ious').catch(() => []),
      FY.q('score_entry').select('event_id,member_id,points,reason').eq('reason', 'result').then(r => r.data || []),
    ]);
    const docket = e => {   // players from the event's IOUs + the winner's derived buy-ins
      const rows = (ious || []).filter(i => i.event_id === e.id);
      const win = scores.find(s => s.event_id === e.id);
      if (!win) return null;
      const losers = rows.map(i => ({ member_id: i.payer_id, buy_ins: i.amount }));
      const winBuy = win.points - losers.reduce((s, l) => s + l.buy_ins, 0);
      return { event: e, winner: win.member_id, pot: win.points, players: [...losers, { member_id: win.member_id, buy_ins: winBuy }] };
    };
    const dockets = events.map(docket).filter(Boolean);
    pane.innerHTML = `<div class="acard" id="filed"><div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <span class="t-module">Filed dockets</span><span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Pot = Σ buy-ins × 5 tk. Edits refile the night and re-cut the IOUs.</span></div>
      ${dockets.map(d => `<div data-docket="${d.event.id}" style="display:flex;flex-direction:column;gap:8px;padding:10px 0;border-top:1px solid rgba(95,211,207,.22)">
        <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap"><strong>${new Date(d.event.played_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</strong>
          <span style="font-size:var(--fs-sm);color:var(--fy-text-secondary)">${esc(d.event.note || 'Poker night')}</span><span style="flex:1"></span>
          <span style="font-size:var(--fs-sm);color:#ffd84a">Pot ${d.pot * 5} tk</span></div>
        <table><thead><tr><th>Player</th><th>Buy-ins</th><th>Winner</th></tr></thead><tbody>
          ${d.players.map(p => `<tr><td>${esc(nick(p.member_id))}</td>
            <td><input class="input num" type="number" min="1" value="${p.buy_ins}" data-bi="${p.member_id}" style="min-height:34px"></td>
            <td><input type="radio" name="w-${d.event.id}" value="${p.member_id}" ${p.member_id === d.winner ? 'checked' : ''}></td></tr>`).join('')}
        </tbody></table>
        <div style="display:flex;gap:8px"><button class="rowbtn" data-save="${d.event.id}">Save changes</button><button class="rowbtn warn" data-delete="${d.event.id}">Delete docket</button></div>
      </div>`).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label);padding-top:6px">No dockets filed yet.</span>'}</div>
      <div class="acard" id="night-card"><span class="t-module">File a night</span><form id="night" style="display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;gap:8px;align-items:center"><label for="played">Played</label><input class="input" id="played" type="date" value="${new Date().toISOString().slice(0, 10)}" required style="min-height:40px"></div>
        <table><thead><tr><th>Played?</th><th>Member</th><th>Buy-ins</th><th>Winner</th></tr></thead><tbody>
        ${A.members.map(m => `<tr><td><input type="checkbox" class="pl" value="${m.id}" id="pl-${m.id}"></td><td><label for="pl-${m.id}">${esc(m.nickname)}</label></td>
          <td><input class="input num" type="number" data-id="${m.id}" min="1" value="1" style="min-height:34px"></td><td><input type="radio" name="winner" value="${m.id}"></td></tr>`).join('')}
        </tbody></table>
        <div style="display:flex;gap:8px;align-items:center"><label for="nnote">Note</label><input class="input" id="nnote" maxlength="120" placeholder="optional" style="flex:1;min-height:40px"></div>
        <div><button class="btn btn-primary" style="min-height:2.75rem">Record night</button></div>
      </form><span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Winner takes all. Each loser gets an IOU to the winner for their buy-ins.</span></div>`;
    pane.querySelector('#filed').addEventListener('click', ev => {
      const save = ev.target.closest('[data-save]'), del = ev.target.closest('[data-delete]');
      if (save) {
        const box = save.closest('[data-docket]');
        const players = [...box.querySelectorAll('[data-bi]')].map(i => ({ member_id: i.dataset.bi, buy_ins: Number(i.value) }));
        const winner = box.querySelector('input[type=radio]:checked')?.value;
        if (!winner) return FY.toast('Pick the winner.');
        twoTap(save, 'save', async () => { await FY.rpc('admin_edit_docket', { p_event: box.dataset.docket, p_players: players, p_winner: winner }); FY.toast('Refiled. IOUs re-cut.'); draw(); });
      }
      if (del) twoTap(del, 'delete', async () => { await FY.rpc('admin_delete_docket', { p_event: del.closest('[data-docket]').dataset.docket }); FY.toast('Docket voided.'); draw(); });
    });
    pane.querySelector('#night').addEventListener('submit', async ev => {
      ev.preventDefault();
      const players = [...pane.querySelectorAll('.pl:checked')].map(c => ({ member_id: c.value, buy_ins: Number(pane.querySelector(`.num[data-id="${c.value}"]`).value) }));
      const winner = pane.querySelector('input[name=winner]:checked')?.value;
      if (players.length < 2) return FY.toast('Tick at least two players.');
      if (!winner || !players.some(p => p.member_id === winner)) return FY.toast('Pick the winner from the players.');
      try { await FY.rpc('record_poker_result', { p_players: players, p_winner: winner, p_played_at: new Date(pane.querySelector('#played').value + 'T12:00:00').toISOString(), p_note: pane.querySelector('#nnote').value || null }); FY.toast('Recorded.'); draw(); }
      catch (e) { FY.toast(e.message); }
    });
  }

  // ---- League: football pools ----
  async function tabLeague() {
    await loadMembers();
    const pools = (await FY.q('pool').select('*').order('kickoff', { ascending: false }).limit(25)).data || [];
    const calls = (await FY.q('pool_call').select('*')).data || [];
    const live = (Presence && Presence.map) ? Presence.map() : {};   // paint the current state, don't wait for the next sync
    pane.innerHTML = `<div class="acard"><div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <span class="t-module">Football pools</span><span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Result and payouts save as you type away from the field. The football UI lands in slice 3.</span></div>
      ${pools.map(p => `<div data-pool="${p.id}" style="display:flex;flex-direction:column;gap:8px;padding:10px 0;border-top:1px solid rgba(95,211,207,.22)">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><strong>${esc(p.fixture)}</strong>
          <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">${new Date(p.kickoff).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span><span style="flex:1"></span>
          <label style="font-size:var(--fs-xs)">Full-time <input class="input" data-result value="${esc(p.result || '')}" placeholder="e.g. 2-1" style="width:6em;min-height:34px"></label>
          <button class="rowbtn warn" data-delpool>Delete</button></div>
        ${calls.filter(c => c.pool_id === p.id).map(c => `<div style="display:flex;gap:10px;align-items:center;font-size:var(--fs-sm)"><span style="flex:1">${esc(nick(c.member_id))} · called ${esc(c.call)} · stake ${c.stake} tk</span>
          <label style="font-size:var(--fs-xs)">Payout <input class="input num" type="number" min="0" data-payout="${c.member_id}" value="${c.payout}" style="min-height:34px"></label></div>`).join('')}
      </div>`).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label);padding-top:6px">No pools yet. They arrive with Football in slice 3.</span>'}</div>`;
    pane.addEventListener('change', async ev => {
      const box = ev.target.closest('[data-pool]'); if (!box) return;
      try {
        if (ev.target.matches('[data-result]')) { await FY.rpc('admin_set_pool', { p_pool: box.dataset.pool, p_result: ev.target.value.trim() || null }); FY.toast('Result saved.'); }
        if (ev.target.matches('[data-payout]')) { await FY.rpc('admin_set_payout', { p_pool: box.dataset.pool, p_member: ev.target.dataset.payout, p_payout: Number(ev.target.value) }); FY.toast('Payout saved.'); }
      } catch (e) { FY.toast(e.message); }
    });
    pane.addEventListener('click', ev => {
      const del = ev.target.closest('[data-delpool]'); if (!del) return;
      twoTap(del, 'delete', async () => { await FY.rpc('admin_delete_pool', { p_pool: del.closest('[data-pool]').dataset.pool }); FY.toast('Pool deleted.'); draw(); });
    });
  }

  // ---- Tokens & IOUs ----
  async function tabTokens() {
    await loadMembers();
    const [net, ious, claims] = await Promise.all([
      FY.rpc('netting').catch(() => []),
      FY.rpc('my_ious').catch(() => []),
      FY.q('claim').select('*').eq('state', 'pending').order('created_at').then(r => r.data || []),
    ]);
    const live = (ious || []).filter(i => ['open', 'marked_paid', 'disputed'].includes(i.state));
    // Dockets (RAY, 23 Nov): one read-only card per member, built from the SAME netted rows as Net positions,
    // so the two cards can never disagree. net > 0 means member_a owes member_b.
    const dk = Object.fromEntries(A.members.map(m => [m.id, { m, owes: [], owed: [] }]));
    (net || []).filter(n => n.net !== 0).forEach(n => {
      const [debtor, creditor] = n.net > 0 ? [n.member_a, n.member_b] : [n.member_b, n.member_a], amt = Math.abs(n.net);
      if (dk[debtor]) dk[debtor].owes.push({ who: creditor, amt });
      if (dk[creditor]) dk[creditor].owed.push({ who: debtor, amt });
    });
    const sum = l => l.reduce((t, x) => t + x.amt, 0);
    const dockets = Object.values(dk).map(d => ({ ...d, net: sum(d.owed) - sum(d.owes) }))
      .sort((a, b) => (b.net - a.net) || a.m.nickname.localeCompare(b.m.nickname));
    const dkCol = (head, list) => `<div style="flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:2px">
        <span style="font-size:var(--fs-xs);letter-spacing:.1em;text-transform:uppercase;color:var(--fy-text-label)">${head}</span>
        ${list.sort((a, b) => b.amt - a.amt).map(x => `<div style="display:flex;gap:6px;font-size:var(--fs-sm)"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(nick(x.who))}</span><span style="font-variant-numeric:tabular-nums">${x.amt} tk</span></div>`).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label)">—</span>'}
        <div style="display:flex;gap:6px;border-top:1px solid rgba(95,211,207,.22);padding-top:3px;font-size:var(--fs-xs);color:var(--fy-text-label)"><span style="flex:1">Total</span><span style="font-variant-numeric:tabular-nums">${sum(list)} tk</span></div></div>`;
    const docket = d => `<div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--rule-teal);border-radius:8px;min-width:0">
        <div style="display:flex;align-items:center;gap:8px">${FY.faceRing(d.m, 24, d.m.nickname)}<span class="t-module" style="font-size:var(--fs-sm)">${esc(d.m.nickname)}</span></div>
        ${d.owes.length || d.owed.length ? `<div style="display:flex;gap:14px">${dkCol('Owes', d.owes)}${dkCol('Is owed by', d.owed)}</div>
        <div style="display:flex;justify-content:space-between;font-size:var(--fs-sm);font-weight:700"><span>Net</span><span style="font-variant-numeric:tabular-nums;color:${d.net > 0 ? 'var(--neon-green-text)' : d.net < 0 ? 'var(--neon-pink-text)' : 'var(--fy-text)'}">${d.net > 0 ? '+' + d.net + ' tk' : d.net < 0 ? '−' + Math.abs(d.net) + ' tk' : '0'}</span></div>`
        : '<span style="font-size:var(--fs-sm);color:var(--fy-text-label)">All square · Net 0</span>'}</div>`;
    pane.innerHTML = `
      <div class="acard"><span class="t-module">Net positions</span>
      ${(net || []).filter(n => n.net !== 0).map(n => { const [a, b] = n.net > 0 ? [n.member_a, n.member_b] : [n.member_b, n.member_a];
        return `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid rgba(95,211,207,.22);font-size:var(--fs-sm)"><span style="flex:1">${esc(nick(a))} owes ${esc(nick(b))} <strong>${Math.abs(n.net)}</strong> net</span>
        <button class="rowbtn" data-square-a="${a}" data-square-b="${b}">Squared up</button></div>`; }).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label)">Everyone is square.</span>'}</div>
      <div class="acard"><span class="t-module">Dockets</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Each player's docket: who they owe and who owes them, netted per pair from Net positions. Read only.</span>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:10px">${dockets.map(docket).join('')}</div></div>
      <div class="acard"><span class="t-module">IOU entries</span>
      <table><thead><tr><th>From</th><th>To</th><th>Amount (buy-ins on poker nights, tk otherwise)</th><th>State</th><th></th></tr></thead><tbody>
      ${live.map(i => `<tr data-iou="${i.id}"><td>${esc(nick(i.payer_id))}</td><td>${esc(nick(i.payee_id))}</td>
        <td><span style="display:inline-flex;gap:6px;align-items:center"><button class="rowbtn" data-step="-1">−</button><strong style="min-width:2.5em;text-align:center">${i.amount}</strong><button class="rowbtn" data-step="1">+</button></span></td>
        <td style="color:var(--fy-text-label)">${esc(i.state)}</td>
        <td><button class="rowbtn warn" data-deliou>Delete</button></td></tr>`).join('')}
      </tbody></table>
      <form id="addiou" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding-top:8px">
        <select class="input" id="ai-payer" style="min-height:40px">${opts()}</select><span>owes</span>
        <select class="input" id="ai-payee" style="min-height:40px">${opts()}</select>
        <input class="input num" id="ai-tk" type="number" min="1" value="1" style="min-height:40px"><span>tk</span>
        <input class="input" id="ai-note" placeholder="why" style="min-height:40px">
        <button class="btn btn-primary" style="min-height:2.5rem">Add IOU</button></form></div>
      <div class="acard"><span class="t-module">Claims waiting</span>
      ${claims.map(c => { const p = c.payload; const bug = p.type === 'bug'; const what = bug ? ({ docket: 'a poker docket problem looked at', profile: 'a user profile problem looked at', ledger: 'a change to the recorded ledger', bug: 'a site bug fixed' }[p.category] || 'a site bug fixed') : p.type === 'points' ? `${Number(p.points)} ${esc(p.type_key)} points` : `${esc(nick(p.payer_id))} owes ${esc(nick(p.payee_id))} ${Number(p.amount)}`;
        return `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid rgba(95,211,207,.22);font-size:var(--fs-sm)"><span style="flex:1"><strong>${esc(nick(c.member_id))}</strong> asks for ${what}<br><span style="color:var(--fy-text-label)">${esc(p.note || '')}</span></span>
        <button class="rowbtn" data-claim="${c.id}" data-ok="1">${bug ? 'Done' : 'Approve'}</button><button class="rowbtn warn" data-claim="${c.id}" data-ok="0">${bug ? 'Dismiss' : 'Reject'}</button></div>`; }).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label)">Nothing waiting.</span>'}</div>`;
    pane.addEventListener('click', async ev => {
      const sq = ev.target.closest('[data-square-a]'), step = ev.target.closest('[data-step]'),
            del = ev.target.closest('[data-deliou]'), cl = ev.target.closest('[data-claim]');
      try {
        if (sq) return twoTap(sq, 'square', async () => { await FY.rpc('settle_pair', { p_a: sq.dataset.squareA, p_b: sq.dataset.squareB }); FY.toast('Squared. Their IOUs are closed.'); draw(); });
        if (step) { const tr = step.closest('[data-iou]'); const cur = Number(tr.querySelector('strong').textContent); const next = cur + Number(step.dataset.step);
          if (next < 1) return FY.toast('Use Delete to remove it.');
          await FY.rpc('admin_set_iou', { p_iou: tr.dataset.iou, p_tk: next }); FY.toast('Adjusted. Logged.'); draw(); return; }
        if (del) return twoTap(del, 'delete', async () => { await FY.rpc('admin_delete_iou', { p_iou: del.closest('[data-iou]').dataset.iou }); FY.toast('Deleted. Logged.'); draw(); });
        if (cl) { cl.disabled = true; await FY.rpc('decide_claim', { p_claim: cl.dataset.claim, p_approve: cl.dataset.ok === '1' }); FY.toast(cl.dataset.ok === '1' ? 'Approved.' : 'Rejected.'); draw(); }
      } catch (e) { FY.toast(e.message); }
    });
    pane.querySelector('#addiou').addEventListener('submit', async ev => {
      ev.preventDefault();
      const payer = pane.querySelector('#ai-payer').value, payee = pane.querySelector('#ai-payee').value;
      if (payer === payee) return FY.toast('Pick two different people.');
      try { await FY.rpc('admin_add_iou', { p_payer: payer, p_payee: payee, p_tk: Number(pane.querySelector('#ai-tk').value), p_note: pane.querySelector('#ai-note').value || null }); FY.toast('Added. Logged.'); draw(); }
      catch (e) { FY.toast(e.message); }
    });
  }

  // ---- Pages: who can see each page (admin only / members). Sub-pages follow their page. ----
  async function tabPages() {
    const rooms = await Barn.rooms();
    const byId = Object.fromEntries(rooms.map(r => [r.id, r]));
    const top = r => !r.parent_id || r.parent_id === 'dashboard';
    const list = rooms.filter(r => top(r) && r.grp !== 'next' && r.status !== 'later' && r.status !== 'hidden' && r.id !== 'humidor-admin' && r.id !== 'dashboard' && r.id !== 'admin' && r.id !== 'door');
    const kids = id => rooms.filter(c => c.parent_id === id && c.id !== 'humidor-admin');
    const sel = r => `<select class="input" data-vis="${esc(r.id)}" style="min-height:34px"><option value="admin" ${Barn.vis(r.id, r) !== 'members' ? 'selected' : ''}>Admin only</option><option value="members" ${Barn.vis(r.id, r) === 'members' ? 'selected' : ''}>Members</option></select>`;
    const fixed = (label, why) => `<tr><td>${esc(label)}</td><td style="color:var(--fy-text-label)">${why}</td></tr>`;
    pane.innerHTML = `<div class="acard"><span class="t-module">Page visibility</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Admin only pages are hidden from members completely: not in their menu, and the address sends them home. You always see every page. A page's sub-pages follow it.</span>
      <table><thead><tr><th>Page</th><th>Who can see it</th></tr></thead><tbody>
      ${fixed('Home', 'Always members')}
      ${list.map(r => `<tr><td>${esc(r.label)}${kids(r.id).length ? ` <span style="color:var(--fy-text-label)">+ ${kids(r.id).map(k => esc(k.label)).join(', ')}</span>` : ''}</td><td>${sel(r)}</td></tr>`).join('')}
      ${fixed('Admin', 'Always admin only')}
      ${fixed('Sign-in page', 'Everyone signed out · the preview is admin only')}
      </tbody></table></div>
      ${await pageHeadersCard()}`;
    wireHeaders();
    pane.addEventListener('change', async ev => {
      const el = ev.target.closest('select[data-vis]'); if (!el) return;
      const id = el.dataset.vis, v = el.value, label = byId[id]?.label || id;
      el.disabled = true;
      try { await FY.rpc('admin_set_room_visibility', { p_room: id, p_visibility: v });
        FY.toast(v === 'members' ? label + ' is now visible to members.' : label + ' is now admin only.'); }
      catch (e) { FY.toast(e.message); el.value = v === 'members' ? 'admin' : 'members'; }
      el.disabled = false;
    });
  }

  // ---- Doom wagers (RAY, 18 Dec): change the stake or week of an open wager, cancel one, see the results. Supabase: supabase/wall-of-doom-4.sql ----
  async function wagerCard() {
    if (!A.members.length) await loadMembers();
    let list; try { list = await FY.rpc('admin_doom_wagers'); } catch (e) { list = null; }
    if (!Array.isArray(list)) return { html: '<div class="acard"><span class="t-module">Doom wagers</span><span>Not switched on yet: run supabase/wall-of-doom-4.sql.</span></div>', bind() {} };
    const DAY = 86400000, ms = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); }, ymd = t => new Date(t).toISOString().slice(0, 10);
    const wk = d => { const th = ms(d) + 3 * DAY, y = new Date(th).getUTCFullYear(), j = Date.UTC(y, 0, 4), jm = j - ((new Date(j).getUTCDay() + 6) % 7) * DAY; return { y, w: 1 + Math.round((ms(d) - jm) / DAY / 7) }; };
    const fd = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const wtxt = d => { const k = wk(d); return `Week ${k.w}${k.y !== new Date().getUTCFullYear() ? ' (' + k.y + ')' : ''} · ${fd(ms(d))} to ${fd(ms(d) + 6 * DAY)}`; };
    const today = Date.now(), mon0 = ms(ymd(today)) - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
    const weekOpts = sel => { const set = new Set([sel]); for (let i = -2; i <= 16; i++) set.add(ymd(mon0 + i * 7 * DAY)); return [...set].sort().map(d => `<option value="${d}" ${d === sel ? 'selected' : ''}>${esc(wtxt(d))}</option>`).join(''); };
    const stakeOpts = sel => Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${i + 1 === sel ? 'selected' : ''}>${i + 1}</option>`).join('');
    const when = t => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '';
    const names = w => w.players.map(p => esc(p.nickname)).join(', ') || '—';
    const stateTxt = { open: 'Open', cancelled: 'Cancelled', void: 'Never happened', settled: 'Settled' };
    const rows = list.map(w => {
      const open = w.state === 'open', pot = w.stake * w.players.length;
      const res = w.state === 'settled' && w.result && Array.isArray(w.result.places) ? '<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">' + w.result.places.map(x => `${x.pos}. ${esc(x.nickname)} ${x.kills} kills, ${x.net > 0 ? '+' : ''}${x.net}`).join(' · ') + '</div>'
        : w.state === 'void' && w.result ? `<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">${esc(w.result.why || '')}</div>` : '';
      const log = (w.edits || []).length ? '<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">' + w.edits.map(e => (e.what === 'player added' ? `${esc(e.by)} added ${esc(e.new || '')}` : e.what === 'player removed' ? `${esc(e.by)} took out ${esc(e.old || '')}` : `${esc(e.by)} changed ${esc(e.what)} ${esc(e.old || '')} → ${esc(e.new || '')}`) + ` (${when(e.at)})`).join('<br>') + '</div>' : '';
      // Open wagers: each player but the opener gets a ×, and an Add player picker lists members not yet in (wall-of-doom-5.sql).
      const ins = new Set(w.players.map(p => p.id)), xs = w.players.map(p => p.nickname === w.opener ? esc(p.nickname)
        : `${esc(p.nickname)}<button type="button" class="rowbtn" data-wrm="${w.id}" data-m="${esc(p.id)}" data-n="${esc(p.nickname)}" title="Take ${esc(p.nickname)} out" aria-label="Take ${esc(p.nickname)} out" style="min-height:0;padding:0 6px;margin-left:3px">×</button>`).join(', ');
      const addOpts = A.members.filter(m => !ins.has(m.id) && (m.user_id || m.claimed)).map(m => `<option value="${esc(m.id)}">${esc(m.nickname)}</option>`).join('');
      // The admin can add until the wager's week ends, also after joining has closed for members (wall-of-doom-7.sql).
      // The last add's result stays on the row (A.wagerMsg) so a save, or a refusal, cannot be missed.
      const running = Date.now() < ms(w.week_start) + 7 * DAY, late = Date.parse(w.closes_at) <= Date.now();
      const msg = A.wagerMsg && A.wagerMsg.id === w.id ? `<div role="status" style="margin-top:6px;font-size:var(--fs-xs);font-weight:700;color:${A.wagerMsg.ok ? '#7dffa8' : '#ff6a5a'}">${esc(A.wagerMsg.text)}</div>` : '';
      const adder = (open && running && w.players.length < 10 && addOpts ? `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><select class="input" data-wadd-m style="min-height:34px" aria-label="Member to add"><option value="">Add player…</option>${addOpts}</select><button type="button" class="rowbtn" data-wadd="${w.id}">Add</button></div>${late ? '<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">Joining has closed for members. You can still add until the week ends.</div>' : ''}` : '') + msg;
      return `<tr data-wg="${w.id}"><td>${open ? `<select class="input" data-wk style="min-height:34px">${weekOpts(w.week_start)}</select>` : esc(wtxt(w.week_start))}${res}${log}</td>
        <td>${esc(w.opener)}<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">${w.players.length} in: ${open ? xs : names(w)}</div>${adder}</td>
        <td>${open ? `<select class="input" data-st style="min-height:34px">${stakeOpts(w.stake)}</select>` : w.stake}</td>
        <td class="num">${pot}</td><td>${stateTxt[w.state] || esc(w.state)}${open ? `<div style="font-size:var(--fs-xs);color:var(--fy-text-label)">closes ${esc(when(w.closes_at))}</div>` : ''}</td>
        <td style="white-space:nowrap">${open ? `<button type="button" class="rowbtn" data-wsave="${w.id}">Save</button> <button type="button" class="rowbtn warn" data-wcancel="${w.id}">Cancel wager</button>` : ''}</td></tr>`;
    }).join('');
    const html = `<div class="acard"><span class="t-module">Doom wagers</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Stake 1 to 10 IOU tokens. Changing an open wager's stake changes it for everyone who joined. You can add a member to an open wager, or take one out with ×, until its week ends, the running week included; they aren't asked, so tell them. One wager per week. When the week is over the site writes the IOU debts by itself; a settled wager is fixed, so correct its IOUs under Tokens &amp; IOUs. Every change here is logged.</span>
      ${rows ? `<table><thead><tr><th>Week</th><th>Opened by</th><th>Stake</th><th>Pot</th><th>State</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<span>No wagers yet.</span>'}</div>`;
    const bind = () => {
      pane.addEventListener('click', ev => {
        const sv = ev.target.closest('[data-wsave]'), cn = ev.target.closest('[data-wcancel]'), ad = ev.target.closest('[data-wadd]'), rm = ev.target.closest('[data-wrm]');
        const err = (e, b) => { FY.toast(String(e.message).replace(/^.*?:\s*/, '')); if (b) b.disabled = false; };
        if (ad) { const m = ad.closest('tr').querySelector('[data-wadd-m]').value; if (!m) { FY.toast('Pick a member first.'); return; }
          ad.disabled = true;
          const sel = ad.closest('tr').querySelector('[data-wadd-m]'), nick = sel.options[sel.selectedIndex].text, wid = ad.dataset.wadd;
          FY.rpc('admin_add_doom_wager_player', { p_id: wid, p_member: m })
            .then(async () => { A.wagerMsg = { id: wid, ok: true, text: 'Saved: ' + nick + ' is in at the wager\'s stake. Tell them.' }; FY.toast('Added. Logged.'); await draw(); })
            .catch(async e => { const t = String(e.message).replace(/^.*?:\s*/, '');
              A.wagerMsg = { id: wid, ok: false, text: 'Not saved: ' + t + (/joining has closed|could not find|does not exist/i.test(e.message) ? '. The database needs supabase/wall-of-doom-7.sql.' : '') };
              FY.toast('Not saved: ' + t); await draw(); }); }
        if (rm) twoTapQuiet(rm, 'Tap again to take ' + rm.dataset.n + ' out', async () => {
          try { await FY.rpc('admin_remove_doom_wager_player', { p_id: rm.dataset.wrm, p_member: rm.dataset.m }); FY.toast('Taken out. Logged.'); await draw(); } catch (e) { err(e); } });
        if (sv) { const tr = sv.closest('tr'); sv.disabled = true;
          FY.rpc('admin_set_doom_wager', { p_id: sv.dataset.wsave, p_week: tr.querySelector('[data-wk]').value, p_stake: Number(tr.querySelector('[data-st]').value) })
            .then(async () => { FY.toast('Saved. Logged.'); await draw(); }).catch(e => { FY.toast(String(e.message).replace(/^.*?:\s*/, '')); sv.disabled = false; }); }
        if (cn) twoTapQuiet(cn, 'Tap again to cancel this wager for everyone', async () => { await FY.rpc('delete_doom_wager', { p_id: cn.dataset.wcancel }); FY.toast('Wager cancelled. Logged.'); await draw(); });
      });
    };
    return { html, bind };
  }

  // ---- Doom: the link type icons on the Wall of Doom (RAY, 17 Dec). Supabase: supabase/wall-of-doom-2.sql ----
  async function tabDoom() {
    const WG = await wagerCard();
    const DT = [['video', 'Video', '#ff8a3d', 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM10 9l5 3-5 3z'], ['image', 'Image', '#7fb0cc', 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 9.5h.01M3 17l5-4 4 3 3-2 6 4'],
      ['podcast', 'Podcast', '#ff5a4a', 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6'], ['audiobook', 'Audiobook', '#b58cff', 'M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2zM22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z'],
      ['article', 'Article', '#ffc45c', 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7'], ['website', 'Website', '#6fd0e8', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18'],
      ['music', 'Music', '#5fc06a', 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'], ['audio', 'Audio', '#bfe8ff', 'M4 11v2M8 8v8M12 5v14M16 8v8M20 11v2'],
      ['other', 'Other', '#c9b8a0', 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1']];
    const BK = 'wall-icons';
    let icons;
    try { icons = await FY.rpc('wall_type_icons'); } catch (e) { icons = null; }
    if (!icons) { pane.innerHTML = WG.html + '<div class="acard"><span class="t-module">Doom</span><span>The wall icons are not switched on yet: run supabase/wall-of-doom-2.sql.</span></div>'; WG.bind(); return; }
    const url = path => FY.sb.storage.from(BK).getPublicUrl(path).data.publicUrl;
    const card = ([k, label, c, d]) => `<div class="dm-ic" data-k="${k}" style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px;border:1px solid rgba(95,211,207,.35);border-radius:10px">
      <span style="width:76px;height:76px;border-radius:20px;display:grid;place-items:center;background:rgba(0,0,0,.35);border:2px solid ${c};box-shadow:0 0 8px ${c};color:${c}">${icons[k] ? `<img src="${esc(url(icons[k]))}" alt="" style="width:62%;height:62%;object-fit:contain">` : `<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`}</span>
      <b style="letter-spacing:.12em;font-size:var(--fs-sm)">${label.toUpperCase()}</b>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">${icons[k] ? 'Custom image: ' + esc(icons[k]) : 'Default icon'}</span>
      <input type="file" accept="image/png,image/webp" data-up="${k}" aria-label="New icon for ${esc(label)}" style="display:none">
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button type="button" class="btn" data-pick="${k}">Upload new icon</button>${icons[k] ? `<button type="button" class="btn" data-reset="${k}">Reset</button>` : ''}</div></div>`;
    pane.innerHTML = WG.html + `<div class="acard"><span class="t-module">Link type icons</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Square PNG or WebP, at least 256 px, transparent background works best. The type colour ring stays; your image goes inside it. Shows on every member's wall.</span>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px">${DT.map(card).join('')}</div></div>`;
    WG.bind();
    // Fit the picture inside a 256 px transparent square (nothing is cropped), as PNG.
    const squarePng = file => new Promise((res, rej) => {
      const u = URL.createObjectURL(file), img = new Image();
      img.onload = () => { const S = 256, k = Math.min(S / img.width, S / img.height), w = Math.round(img.width * k), h = Math.round(img.height * k), c = document.createElement('canvas'); c.width = S; c.height = S;
        c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h); URL.revokeObjectURL(u); c.toBlob(b => b ? res(b) : rej(new Error('Could not read that image.')), 'image/png'); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('That file is not an image.')); }; img.src = u;
    });
    pane.addEventListener('click', async ev => {
      const pk = ev.target.closest('[data-pick]'), rs = ev.target.closest('[data-reset]');
      if (pk) { pane.querySelector(`input[data-up="${pk.dataset.pick}"]`).click(); return; }
      if (!rs) return;
      const k = rs.dataset.reset, old = icons[k]; rs.disabled = true;
      try { await FY.rpc('set_wall_type_icon', { p_kind: k, p_path: null }); if (old) FY.sb.storage.from(BK).remove([old]).catch(() => {}); FY.toast('Back to the default icon.'); await draw(); }
      catch (e) { FY.toast(e.message); rs.disabled = false; }
    });
    pane.addEventListener('change', async ev => {
      const inp = ev.target.closest('input[data-up]'); if (!inp) return;
      const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
      const k = inp.dataset.up, old = icons[k], path = `${k}-${Date.now()}.png`;
      try {
        const { error } = await FY.sb.storage.from(BK).upload(path, await squarePng(f), { contentType: 'image/png', cacheControl: '3600' });
        if (error) throw new Error(error.message);
        try { await FY.rpc('set_wall_type_icon', { p_kind: k, p_path: path }); }
        catch (e) { FY.sb.storage.from(BK).remove([path]).catch(() => {}); throw e; }
        if (old) FY.sb.storage.from(BK).remove([old]).catch(() => {});
        FY.toast('Icon saved.'); await draw();
      } catch (e) { FY.toast(e.message); }
    });
  }

  // ---- Site: rooms registry + league settings ----
  async function tabSite() {
    const rooms = (await FY.q('room').select('*').order('sort')).data || [];
    const league = (await FY.q('league').select('*').eq('slug', FY_CONFIG.LEAGUE_SLUG).single()).data;
    pane.innerHTML = `<div class="acard"><span class="t-module">Rooms</span>
      <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">The registry drives the sidebar. stub mounts the Room Template; live links its own page.</span>
      <table><thead><tr><th>Room</th><th>Path</th><th>Status</th></tr></thead><tbody>
      ${rooms.map(r => `<tr><td>${r.parent_id ? '<span style="color:var(--fy-text-label)">↳</span> ' : ''}${esc(r.label)}</td><td style="color:var(--fy-text-label)">${esc(r.path)}</td>
        <td><select class="input" data-room="${esc(r.id)}" style="min-height:34px">${['ship', 'stub', 'later', 'live', 'hidden'].map(s => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
      <div class="acard"><span class="t-module">League</span>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pb" ${league.public_badges ? 'checked' : ''}> Show owes / owed badges to the yard</label>
      <div style="display:flex;gap:8px;align-items:center"><label for="acd">Auto-confirm IOUs after</label><input class="input num" id="acd" type="number" min="1" max="60" value="${league.auto_confirm_days}" style="min-height:38px"><span>days</span><button class="rowbtn" id="saveleague">Save</button></div></div>`;
    pane.addEventListener('change', async ev => {
      const sel = ev.target.closest('select[data-room]'); if (!sel) return;
      try { await FY.rpc('admin_set_room', { p_room: sel.dataset.room, p_status: sel.value }); FY.toast('Saved. Logged.'); }
      catch (e) { FY.toast(e.message); }
    });
    pane.querySelector('#saveleague').addEventListener('click', async () => {
      const days = Number(pane.querySelector('#acd').value);
      if (!Number.isInteger(days) || days < 1 || days > 60) return FY.toast('Days must be 1 to 60');
      try { await FY.rpc('set_league', { p_public_badges: pane.querySelector('#pb').checked, p_auto_confirm_days: days }); FY.toast('Saved.'); }
      catch (e) { FY.toast(e.message); }
    });
  }

  const RENDER = { members: tabMembers, pages: tabPages, humidor: tabHumidor, poker: tabPoker, league: tabLeague, tokens: tabTokens, doom: tabDoom, site: tabSite };
  async function draw() {
    // A fresh pane node per draw, so each tab's listeners die with it.
    const fresh = pane.cloneNode(false);
    pane.replaceWith(fresh);
    pane = fresh;
    pane.innerHTML = '<p class="muted">Loading…</p>';
    try { await (RENDER[A.tab] || tabMembers)(); }
    catch (e) { FY.toast(e.message); }
  }
  await draw();
})().catch(e => FY.toast(e.message));
