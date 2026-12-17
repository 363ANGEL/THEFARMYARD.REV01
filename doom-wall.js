/* The Wall of Doom (RAY, 17 Dec): the top half of the Doom page. The poster header, then a wall of square tiles cut from the lower
   half of the poster. Each tile flips on its own (hover, tap, or by itself now and then) to a link a member pinned: its picture, title,
   who posted it. Any member can pin any number of links (no approval). The wall is a fixed window of rows; NEWER / OLDER move it one row
   (newest top left, older rows enter at the bottom). Below it, the Add post form.
   Data: fy.wall_feed / fy.create_wall_post / fy.delete_wall_post (supabase/wall-of-doom.sql). Until that script is run the wall is just
   the poster, and only an admin sees a note about it. A link's picture comes from the link-preview edge function
   (supabase/functions/link-preview) or, for YouTube, straight from the video ID; no picture = the type's icon tile.
   Mounted by doom-room.js: FYWall.mount(rootElement, B). Every class is wl- prefixed. */
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ART = 'assets/wall-of-doom/';
  const GAP = 4;
  // The seven link types: icon path (24 box), label. Colours live in doom-wall.css (.wl-k-<key>).
  const TYPES = {
    video: ['Video', 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM10 9l5 3-5 3z'],
    image: ['Image', 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 9.5h.01M3 17l5-4 4 3 3-2 6 4'],
    podcast: ['Podcast', 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6'],
    article: ['Article', 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7'],
    music: ['Music', 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
    audio: ['Audio', 'M4 11v2M8 8v8M12 5v14M16 8v8M20 11v2'],
    other: ['Other', 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1']
  };
  const kindOf = k => (TYPES[k] ? k : 'other');
  const svg = (d, px, sw) => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const VARIANTS = ['rotateY(180deg)', 'rotateX(180deg)', 'rotate3d(1,1,0,180deg)'];

  const parse = raw => {   // a link as typed: "youtube.com/x" gets https://. Returns a URL or null.
    let t = String(raw || '').trim(); if (!t || /\s/.test(t)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
    try { const u = new URL(t); return /^https?:$/.test(u.protocol) && /\.[^.]{2,}$/.test(u.hostname) ? u : null; } catch (e) { return null; }
  };
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const safeHref = u => (/^https?:\/\//i.test(u) ? u : '#');
  const safeImg = u => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
  const guess = u => {
    const h = u.hostname.replace(/^www\./, '').toLowerCase(), s = (h + u.pathname).toLowerCase();
    if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|dailymotion\.com)$/.test(h)) return 'video';
    if (/(^|\.)open\.spotify\.com$/.test(h)) return /\/(episode|show)\//.test(s) ? 'podcast' : 'music';
    if (/(soundcloud\.com|bandcamp\.com|music\.apple\.com|deezer\.com|tidal\.com)/.test(h)) return 'music';
    if (/(podcasts\.apple\.com|pod|anchor\.fm|overcast\.fm|pca\.st)/.test(h) || /\/(episode|podcast)/.test(s)) return 'podcast';
    if (/\.(mp3|wav|ogg|m4a|flac)$/.test(u.pathname.toLowerCase())) return 'audio';
    if (/\.(jpe?g|png|webp|gif|avif)$/.test(u.pathname.toLowerCase()) || /(imgur\.com|flickr\.com|instagram\.com)/.test(h)) return 'image';
    if (/(blog|news|article|wiki|medium\.com|substack\.com)/.test(s)) return 'article';
    return 'other';
  };
  // YouTube needs no helper: the thumbnail address is built from the video ID.
  const ytThumb = u => {
    const h = u.hostname.replace(/^www\./, '').toLowerCase(); let id = '';
    if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (/(^|\.)youtube\.com$/.test(h)) id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/) || [])[1] || '';
    return /^[\w-]{6,20}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
  };
  const day = s => {
    const d = new Date(s); if (isNaN(d)) return '';
    return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };
  const flames = (h, seed, n) => {
    const w = 960 / n; let d = 'M0 96 ';
    for (let k = 0; k < n; k++) {
      const x0 = k * w, hh = h * (0.45 + 0.55 * Math.abs(Math.sin(k * seed * 1.7 + seed))), tx = x0 + w * (0.5 + 0.25 * Math.sin(k * seed));
      d += 'Q' + (x0 + w * 0.15).toFixed(1) + ' ' + (96 - hh * 0.5).toFixed(1) + ' ' + tx.toFixed(1) + ' ' + (96 - hh).toFixed(1) + ' Q' + (x0 + w * 0.85).toFixed(1) + ' ' + (96 - hh * 0.45).toFixed(1) + ' ' + (x0 + w).toFixed(1) + ' 96 ';
    }
    return d + 'Z';
  };

  // The back of a square (also the preview in the form). p = { url, kind, title, image_url, nickname, avatar, avatar_url, created_at }
  const back = (p, opt) => {
    opt = opt || {};
    const k = kindOf(p.kind), host = hostOf(p.url), img = safeImg(p.image_url);
    const face = FY.face(p);
    return `<div class="wl-th"><span class="wl-ico">${svg(TYPES[k][1], 44, 1.6)}</span><span class="wl-iname">${esc(TYPES[k][0].toUpperCase())}</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</div>
      <span class="wl-tag">${svg(TYPES[k][1], 12, 2)}${esc(TYPES[k][0].toUpperCase())}</span>
      <div class="wl-cap"><div class="wl-ct"><div class="wl-title">${esc(p.title || host)}</div><div class="wl-host">${esc(host)} ↗ · ${esc(day(p.created_at))}</div><div class="wl-who">${esc(p.nickname)}</div></div>
      <span class="wl-av" aria-hidden="true"><img src="${esc(face)}" alt=""></span></div>`;
  };

  window.FYWall = {
    mount(root, B) {
      const me = B.me, leader = !!B.leader;
      const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
      let posts = [], off = 0, cols = 4, on = false, autoOn = true, inView = true, sig = '';
      const f = { url: '', kind: 'other', title: '', pvTitle: '', pvImage: '', busy: false, msg: '', open: true, pickedKind: false };

      root.innerHTML = `
        <div class="wl">
          <h1 class="wl-hdr"><img src="${ART}header.webp" alt="Wall of Doom" width="2400" height="800" decoding="async"></h1>
          <section class="wl-wall" id="wl-wall" aria-label="The wall">
            <div class="wl-plain" role="img" aria-label="Wall of Doom artwork"></div>
            <div class="wl-grid" id="wl-grid"></div>
          </section>
          <div class="wl-after" id="wl-after"></div>
        </div>`;
      const wall = root.querySelector('#wl-wall'), grid = root.querySelector('#wl-grid'), after = root.querySelector('#wl-after');

      // ---- geometry: columns from the wall's own width; a fixed window of rows ----
      const geom = () => {
        const w = wall.clientWidth || 1000;
        cols = w >= 860 ? 4 : w >= 560 ? 3 : 2;
        const rows = cols === 4 ? 6 : cols === 3 ? 4 : 3, plainRows = cols === 4 ? 2 : 1, win = rows - plainRows;
        const total = Math.max(win, Math.ceil(posts.length / cols)), maxOff = total - win;
        off = Math.max(0, Math.min(maxOff, off));
        return { plainRows, win, n: cols * win, total, maxOff };
      };

      // ---- the squares ----
      const setOn = (t, v) => {
        t.classList.toggle('on', v);
        const fr = t.querySelector('.wl-f'), bk = t.querySelector('.wl-b');
        if (fr && fr.tagName === 'BUTTON') { fr.setAttribute('aria-pressed', v ? 'true' : 'false'); fr.inert = v; }
        if (bk) bk.inert = !v;
      };
      const edge = (i, g) => (i % cols === 0 ? ' el' : '') + (i % cols === cols - 1 ? ' er' : '') + (i >= g.n - cols ? ' last' : '');   // which sides of the wall this square touches (its art fades there)
      const drawGrid = () => {
        const g = geom();
        wall.style.setProperty('--wl-cols', cols); wall.style.setProperty('--wl-plain', g.plainRows);
        let h = '';
        for (let i = 0; i < g.n; i++) {
          const idx = off * cols + i, p = posts[idx], c = i % cols, r = g.plainRows + Math.floor(i / cols);
          const pos = `--c:${c};--r:${r};--v:${VARIANTS[i % 3]};--d:${(0.7 + ((i * 7) % 5) * 0.1).toFixed(1)}s`;
          if (!p) { h += `<div class="wl-t empty${edge(i, g)}" style="${pos}"><div class="wl-in"><div class="wl-f"></div></div></div>`; continue; }
          const k = kindOf(p.kind), mine = p.member_id === me.id;
          h += `<div class="wl-t${edge(i, g)}" data-i="${idx}" style="${pos}"><div class="wl-in">
            <button type="button" class="wl-f" aria-pressed="false" aria-label="${esc('Flip square: ' + (p.title || hostOf(p.url)) + ', posted by ' + p.nickname)}"></button>
            <div class="wl-b wl-k-${k}" inert>
              <a class="wl-open" href="${esc(safeHref(p.url))}" target="_blank" rel="noopener noreferrer nofollow" aria-label="${esc('Open link: ' + (p.title || hostOf(p.url)) + ' (' + hostOf(p.url) + ')')}">${back(p)}</a>
              <button type="button" class="wl-x wl-back" aria-label="Flip back to the artwork"><span>${svg('M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', 16, 2)}</span></button>
              ${mine || leader ? `<button type="button" class="wl-x wl-del" aria-label="Take this post off the wall"><span>${svg('M6 6l12 12M18 6L6 18', 16, 2)}</span></button>` : ''}
            </div></div></div>`;
        }
        grid.innerHTML = h;
        drawNav(g);
      };
      const drawNav = g => {
        const nav = after.querySelector('.wl-nav'); if (!nav) return;
        nav.hidden = g.maxOff === 0 && posts.length <= g.n;
        const up = nav.querySelector('[data-d="-1"]'), dn = nav.querySelector('[data-d="1"]');
        up.setAttribute('aria-disabled', off === 0 ? 'true' : 'false'); dn.setAttribute('aria-disabled', off === g.maxOff ? 'true' : 'false');
        nav.querySelector('.wl-hint b').textContent = `Rows ${off + 1} to ${off + g.win} of ${g.total}`;
        nav.querySelector('.wl-hint span').textContent = off === 0 ? 'Newest posts' : off === g.maxOff ? 'Oldest posts' : 'Scrolling back through older posts';
      };

      // Flipping. Hover (mouse only), tap, and now and then one by itself. A tile you tapped open stays open until you flip it back.
      grid.addEventListener('click', async e => {
        const t = e.target.closest('.wl-t'); if (!t || !t.dataset.i) return;
        if (e.target.closest('.wl-del')) {
          const p = posts[+t.dataset.i];
          if (!p || !window.confirm('Take this post off the wall?')) return;
          try { await FY.rpc('delete_wall_post', { p_id: p.id }); await loadFeed(true); FY.toast('Post removed.'); } catch (err) { FY.toast('Could not remove it: ' + err.message); }
          return;
        }
        if (e.target.closest('.wl-back')) { t.dataset.manual = ''; t.dataset.sup = '1'; setOn(t, false); return; }
        if (e.target.closest('.wl-f')) { t.dataset.manual = '1'; setOn(t, true); }
      });
      const hover = (t, v) => {
        if (!t || !t.dataset.i) return;
        if (v) { if (!t.dataset.sup) setOn(t, true); }
        else { t.dataset.sup = ''; if (!t.dataset.manual && !t.dataset.auto) setOn(t, false); }
      };
      grid.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') hover(e.target.closest('.wl-t'), true); });
      grid.addEventListener('pointerout', e => { if (e.pointerType === 'mouse') { const t = e.target.closest('.wl-t'); if (t && !t.contains(e.relatedTarget)) hover(t, false); } });
      // A picture that will not load (hot-linking refused, link gone) drops away and leaves the type's icon tile.
      grid.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.closest('.wl-th')) e.target.remove(); }, true);

      const autoTimer = setInterval(() => {
        if (!autoOn || !inView || (reduced && reduced.matches) || document.visibilityState !== 'visible') return;
        const open = grid.querySelectorAll('.wl-t.on');
        if (open.length >= 4) return;
        const real = [...grid.querySelectorAll('.wl-t[data-i]:not(.on)')]; if (!real.length) return;
        const t = real[Math.floor(Math.random() * real.length)];
        t.dataset.auto = '1'; setOn(t, true);
        setTimeout(() => { t.dataset.auto = ''; if (!t.dataset.manual && !t.matches(':hover')) setOn(t, false); }, 3600 + Math.random() * 1800);
      }, 1500);
      if (window.IntersectionObserver) new IntersectionObserver(es => { inView = es[0].isIntersecting; }).observe(wall);
      if (window.ResizeObserver) { let lastCols = 0; new ResizeObserver(() => { const w = wall.clientWidth, c = w >= 860 ? 4 : w >= 560 ? 3 : 2; if (c !== lastCols) { lastCols = c; drawGrid(); } }).observe(wall); }

      // ---- below the wall: arrows, help line, Add post ----
      const shift = d => {
        const g = geom(), nx = Math.max(0, Math.min(g.maxOff, off + d));
        if (nx === off) return;
        off = nx; drawGrid();
      };
      const kindOptions = () => Object.keys(TYPES).map(k => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${TYPES[k][0]}</option>`).join('');
      const pvPost = () => { const u = parse(f.url); return u ? { url: u.href, kind: f.kind || 'other', title: f.title.trim() || f.pvTitle || hostOf(u.href), image_url: f.pvImage, nickname: me.nickname, avatar: me.avatar, avatar_url: me.avatar_url, created_at: new Date().toISOString() } : null; };
      const drawPreview = () => {
        const box = after.querySelector('#wl-pv'); if (!box) return;
        const p = pvPost();
        box.innerHTML = p ? `<div class="wl-pvsq wl-k-${kindOf(p.kind)}">${back(p)}</div>` : '<div class="wl-pvempty">Paste a link and the preview shows here</div>';
        const pin = after.querySelector('#wl-pin'); pin.setAttribute('aria-disabled', p && !f.busy ? 'false' : 'true');
        after.querySelector('#wl-msg').textContent = f.msg;
      };
      const drawAfter = () => {
        if (!on) {
          after.innerHTML = leader ? '<p class="wl-note">The wall is not switched on yet: run supabase/wall-of-doom.sql. Until then it shows the poster only, and members see no Add post.</p>' : '';
          return;
        }
        after.innerHTML = `
          <div class="wl-nav" hidden>
            <button type="button" class="wl-arrow" data-d="-1" aria-label="Show newer posts">${svg('M6 15l6-6 6 6', 22, 2.2)}NEWER</button>
            <div class="wl-hint" aria-live="polite"><b></b><span></span></div>
            <button type="button" class="wl-arrow" data-d="1" aria-label="Show older posts">OLDER${svg('M6 9l6 6 6-6', 22, 2.2)}</button>
          </div>
          <div class="wl-wrap">
            <div class="wl-help"><span>Hover or tap a square to flip it to the member’s link. Tap the link to open it.</span>
              <button type="button" class="wl-pill" id="wl-auto" aria-pressed="true"></button></div>
            <section class="wl-add" aria-labelledby="wl-add-h">
              <div class="wl-addhead"><div><div class="wl-eyebrow">THE WALL</div><h2 id="wl-add-h">Add a post</h2></div>
                <button type="button" class="wl-big" id="wl-toggle" aria-expanded="${f.open}" aria-controls="wl-form">${f.open ? '× CLOSE' : '+ ADD POST'}</button></div>
              <div class="wl-form" id="wl-form"${f.open ? '' : ' hidden'}>
                <div class="wl-fields">
                  <label>LINK<input id="wl-url" type="url" inputmode="url" autocomplete="off" placeholder="Paste a link: video, podcast, article, music…" value="${esc(f.url)}"></label>
                  <label><span>TYPE <small id="wl-kindnote"></small></span><select id="wl-kind">${kindOptions()}</select></label>
                  <label><span>TITLE <small>(optional, the page title is used if empty)</small></span><input id="wl-title" type="text" maxlength="140" autocomplete="off" value="${esc(f.title)}"></label>
                  <div class="wl-pinrow"><button type="button" class="wl-big" id="wl-pin" aria-disabled="true">PIN IT TO THE WALL</button><div id="wl-msg" role="status" aria-live="polite"></div></div>
                </div>
                <div><div class="wl-pvlabel">PREVIEW <small>(how the square looks when it flips)</small></div><div class="wl-pv" id="wl-pv"></div></div>
              </div>
            </section>
          </div>`;
        const kn = () => { after.querySelector('#wl-kindnote').textContent = f.pickedKind ? '(your choice)' : parse(f.url) ? '(guessed from the link, change it if wrong)' : '(guessed once you paste a link)'; };
        kn(); drawPreview();
        const auto = after.querySelector('#wl-auto');
        const drawAuto = () => { const off_ = reduced && reduced.matches; auto.textContent = off_ ? 'AUTO-FLIP OFF (REDUCED MOTION)' : autoOn ? 'AUTO-FLIP: ON' : 'AUTO-FLIP: OFF'; auto.setAttribute('aria-pressed', autoOn && !off_ ? 'true' : 'false'); };
        drawAuto(); auto.addEventListener('click', () => { autoOn = !autoOn; drawAuto(); });
        after.querySelectorAll('.wl-arrow').forEach(b => b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') shift(+b.dataset.d); }));
        after.querySelector('#wl-toggle').addEventListener('click', () => { f.open = !f.open; after.querySelector('#wl-form').hidden = !f.open; const t = after.querySelector('#wl-toggle'); t.textContent = f.open ? '× CLOSE' : '+ ADD POST'; t.setAttribute('aria-expanded', f.open); });
        let timer = 0, seq = 0;
        after.querySelector('#wl-url').addEventListener('input', e => {
          f.url = e.target.value; f.msg = ''; f.pvTitle = ''; f.pvImage = '';
          const u = parse(f.url);
          if (u && !f.pickedKind) { f.kind = guess(u); after.querySelector('#wl-kind').value = f.kind; }
          kn(); drawPreview(); clearTimeout(timer);
          if (!u) return;
          const yt = ytThumb(u); if (yt) { f.pvImage = yt; drawPreview(); }
          const mine = ++seq;
          timer = setTimeout(async () => {   // the picture and title the page offers (needs the link-preview helper; without it the type icon is used)
            try {
              const { data, error } = await FY.sb.functions.invoke('link-preview', { body: { url: u.href } });
              if (error || !data || mine !== seq) return;
              if (data.title) f.pvTitle = String(data.title);
              if (!yt && data.image) f.pvImage = String(data.image);
              drawPreview();
            } catch (err) { /* no helper deployed, or the site would not talk: the icon stands in */ }
          }, 450);
        });
        after.querySelector('#wl-kind').addEventListener('change', e => { f.kind = e.target.value; f.pickedKind = true; kn(); drawPreview(); });
        after.querySelector('#wl-title').addEventListener('input', e => { f.title = e.target.value; drawPreview(); });
        after.querySelector('#wl-pin').addEventListener('click', async () => {
          const p = pvPost(); if (!p || f.busy) return;
          f.busy = true; f.msg = 'Pinning…'; drawPreview();
          try {
            await FY.rpc('create_wall_post', { p_url: p.url, p_kind: kindOf(p.kind), p_title: f.title.trim() || f.pvTitle || null, p_image: f.pvImage || null });
            Object.assign(f, { url: '', kind: 'other', title: '', pvTitle: '', pvImage: '', pickedKind: false, busy: false, msg: 'Pinned. It is the first square on the wall.' });
            after.querySelector('#wl-url').value = ''; after.querySelector('#wl-title').value = ''; after.querySelector('#wl-kind').value = 'other';
            kn(); off = 0; await loadFeed(true);
            const t = grid.querySelector('.wl-t[data-i="0"]'); if (t) { t.dataset.manual = '1'; setOn(t, true); }
            drawPreview();
          } catch (err) {
            f.busy = false; f.msg = /previewing/.test(err.message) ? 'Previewing another member, so nothing saves.' : 'Not pinned: ' + err.message; drawPreview();
          }
        });
      };

      // ---- the feed ----
      const loadFeed = async force => {
        const d = await FY.rpc('wall_feed', { p_limit: 400 });
        if (!Array.isArray(d)) throw new Error('no feed');
        const s = d.map(x => x.id).join(',');
        if (!force && s === sig) return;
        sig = s; posts = d; drawGrid();
      };
      (async () => {
        drawGrid();   // the poster alone, at once
        try { await loadFeed(true); on = true; } catch (e) { console.info('Wall not available:', e.message); on = false; }
        drawAfter(); drawGrid();
      })();
      // New posts from other members: checked every minute, applied only when no square is open, so nothing flips shut while it is being read.
      setInterval(async () => {
        if (!on || document.visibilityState !== 'visible' || grid.querySelector('.wl-t.on')) return;
        try { await loadFeed(false); } catch (e) { /* keep what is showing */ }
      }, 60000);
    },

    // The flame divider and "THE ARCADE" marquee above the game (HTML string; doom-room.js places it).
    arcadeHTML() {
      const bulbs = o => Array.from({ length: 18 }, (_, k) => `<span class="wl-bulb ${(k + o) % 2 ? 'a' : 'b'}"></span>`).join('');
      const man = '<svg class="wl-man" width="52" height="52" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="24" cy="11" r="7"/><path d="M24 18v14M9 41h30l-4-9H13z"/></svg>';
      return `<div class="wl-flames" aria-hidden="true"><svg viewBox="0 0 960 96" preserveAspectRatio="none" width="100%" height="96"><defs>
          <linearGradient id="wl-flF" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#c2260f"/><stop offset=".55" stop-color="#ff7a1a"/><stop offset="1" stop-color="#ffd98a"/></linearGradient>
          <linearGradient id="wl-flB" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#7a0f2a"/><stop offset="1" stop-color="#e0157f" stop-opacity=".5"/></linearGradient>
          <filter id="wl-flG"><feGaussianBlur stdDeviation="3"/></filter></defs>
          <path d="${flames(74, 2.3, 24)}" fill="url(#wl-flB)"/><path d="${flames(46, 5.1, 40)}" fill="url(#wl-flF)"/>
          <rect y="91" width="960" height="3" fill="#ff7fbf" filter="url(#wl-flG)"/><rect y="92" width="960" height="2" fill="#ffc4e1"/></svg><div class="wl-scan"></div></div>
        <section class="wl-arcade" aria-labelledby="wl-arcade-h">
          <div class="wl-bulbs top" aria-hidden="true">${bulbs(0)}</div><div class="wl-bulbs bot" aria-hidden="true">${bulbs(1)}</div>
          <div class="wl-arc-in">${man}<div><div class="wl-eyebrow wl-np">NOW PLAYING</div><h2 id="wl-arcade-h">The Arcade</h2><div class="wl-sub" id="dm-arcade-sub">ONE MAP A WEEK · MOST KILLS WINS</div></div>${man}</div>
        </section>`;
    }
  };
})();
