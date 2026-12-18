/* The Wall of Doom (RAY, 17 Dec): the top half of the Doom page. The poster header, then a wall of square tiles cut from the lower
   half of the poster. Each tile flips on its own (hover, tap, or by itself now and then) to a post a member pinned: a link or a file
   shared from a phone, with its picture, a big all-caps title, a short comment and the poster's face. Any member can pin any number of
   posts (no approval). The wall is a fixed window of rows; the up/down arrow pill over its bottom edge moves it one row (newest top left,
   older rows enter at the bottom) and shows only once the wall is full. Below it, the Add a post plate.
   Data (supabase/wall-of-doom.sql and wall-of-doom-2.sql): fy.wall_feed / create_wall_post / delete_wall_post / wall_type_icons, and the
   private storage bucket 'wall' for shared files and custom covers. Until the scripts are run the wall is just the poster, and only an
   admin sees a note. A link's picture comes from the link-preview edge function (supabase/functions/link-preview) or, for YouTube,
   straight from the video ID; no picture = the type's icon tile. Spotify and Instagram links, and shared files, open in a small popup.
   Mounted by doom-room.js: FYWall.mount(rootElement, B). Every class is wl- prefixed. */
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ART = 'assets/wall-of-doom/';
  const BUCKET = 'wall', ICON_BUCKET = 'wall-icons';
  const MAX_BYTES = 25 * 1024 * 1024, MAX_VIDEO = 10, MAX_AUDIO = 180;
  // The nine link types: label, icon path (24 box), tube colour, text colour, glow, haze, tile tint. The poster palette (RAY, 17 Dec).
  const TYPES = {
    video: ['Video', 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM10 9l5 3-5 3z', '#ff8a3d', '#ffc9a0', 'rgba(255,110,30,.6)', 'rgba(255,110,30,.28)', '#5a2408'],
    image: ['Image', 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 9.5h.01M3 17l5-4 4 3 3-2 6 4', '#7fb0cc', '#cfe6f2', 'rgba(110,160,200,.55)', 'rgba(110,160,200,.25)', '#1a3447'],
    podcast: ['Podcast', 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6', '#ff5a4a', '#ffb3a8', 'rgba(224,50,30,.6)', 'rgba(224,50,30,.28)', '#5a1210'],
    audiobook: ['Audiobook', 'M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2zM22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z', '#b58cff', '#e3d2ff', 'rgba(150,100,230,.55)', 'rgba(150,100,230,.25)', '#2c1a4a'],
    article: ['Article', 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7', '#ffc45c', '#ffe2a3', 'rgba(255,170,40,.55)', 'rgba(255,170,40,.25)', '#5a3a06'],
    website: ['Website', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18', '#6fd0e8', '#c4eefa', 'rgba(60,170,210,.55)', 'rgba(60,170,210,.25)', '#123646'],
    music: ['Music', 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', '#5fc06a', '#b5ecba', 'rgba(60,170,80,.55)', 'rgba(60,170,80,.25)', '#133a1a'],
    audio: ['Audio', 'M4 11v2M8 8v8M12 5v14M16 8v8M20 11v2', '#bfe8ff', '#e6f6ff', 'rgba(150,210,255,.55)', 'rgba(150,210,255,.25)', '#1b3550'],
    other: ['Other', 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', '#c9b8a0', '#eadfce', 'rgba(200,180,150,.4)', 'rgba(200,180,150,.18)', '#3a2c22']
  };
  const kindOf = k => (TYPES[k] ? k : 'other');
  const kvars = k => { const T = TYPES[kindOf(k)]; return `--tube:${T[2]};--txt:${T[3]};--glow:${T[4]};--haze:${T[5]};--tint:${T[6]}`; };
  const svg = (d, px, sw) => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const VARIANTS = ['rotateY(180deg)', 'rotateX(180deg)', 'rotate3d(1,1,0,180deg)'];

  const parse = raw => {   // a link as typed: "youtube.com/x" gets https://. Returns a URL or null.
    let t = String(raw || '').trim(); if (!t || /\s/.test(t)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
    try { const u = new URL(t); return /^https?:$/.test(u.protocol) && /\.[^.]{2,}$/.test(u.hostname) ? u : null; } catch (e) { return null; }
  };
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const safeHref = u => (/^https?:\/\//i.test(u || '') ? u : '#');
  const safeImg = u => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
  // What a pasted link most likely is. Anything unrecognised is a Website.
  const guess = u => {
    const h = u.hostname.replace(/^www\./, '').toLowerCase(), s = (h + u.pathname).toLowerCase();
    if (/(^|\.)instagram\.com$/.test(h)) return /^\/(reel|tv)\//.test(u.pathname) ? 'video' : 'image';
    if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|dailymotion\.com)$/.test(h)) return 'video';
    if (/(^|\.)open\.spotify\.com$/.test(h)) return /\/audiobook\//.test(s) ? 'audiobook' : /\/(episode|show)\//.test(s) ? 'podcast' : 'music';
    if (/(audible\.|libro\.fm|storytel\.|audiobook)/.test(s)) return 'audiobook';
    if (/(soundcloud\.com|bandcamp\.com|music\.apple\.com|deezer\.com|tidal\.com)/.test(h)) return 'music';
    if (/(podcasts\.apple\.com|anchor\.fm|overcast\.fm|pca\.st)/.test(h) || /(^|[./-])pod/.test(h) || /\/(episode|podcast)/.test(s)) return 'podcast';
    if (/\.(mp3|wav|ogg|m4a|flac)$/.test(u.pathname.toLowerCase())) return 'audio';
    if (/\.(jpe?g|png|webp|gif|avif)$/.test(u.pathname.toLowerCase()) || /(imgur\.com|flickr\.com)/.test(h)) return 'image';
    if (/(blog|news|article|wiki|medium\.com|substack\.com)/.test(s)) return 'article';
    return 'website';
  };
  // Links that play inside the popup. Anything else opens in a new tab.
  const embedFor = u => {
    const s = String(u || '').trim();
    let m = s.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|episode|show|album|playlist|audiobook)\/([A-Za-z0-9]+)/);
    if (m) return { src: 'https://open.spotify.com/embed/' + m[1] + '/' + m[2], name: 'Spotify', h: (m[1] === 'track' || m[1] === 'episode') ? 152 : 352 };
    m = s.match(/instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
    if (m) return { src: 'https://www.instagram.com/' + m[1] + '/' + m[2] + '/embed', name: 'Instagram', h: 500 };
    return null;
  };
  // YouTube needs no helper: the picture addresses are built from the video ID. Default, then stills from near the start, middle and end.
  const ytPics = u => {
    const h = u.hostname.replace(/^www\./, '').toLowerCase(); let id = '';
    if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (/(^|\.)youtube\.com$/.test(h)) id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/) || [])[1] || '';
    if (!/^[\w-]{6,20}$/.test(id)) return null;
    const b = `https://i.ytimg.com/vi/${id}/`;
    return [['Default', b + 'hqdefault.jpg'], ['Start', b + 'hq1.jpg'], ['Middle', b + 'hq2.jpg'], ['End', b + 'hq3.jpg']];
  };
  const day = s => {
    const d = new Date(s); if (isNaN(d)) return '';
    return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };
  // A phone photo shrunk to a JPEG that fits the tile: long side at most `max`, quality q.
  const shrink = (file, max, q) => new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error('Could not read that picture.')), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("That picture format isn't supported. Use JPG or PNG.")); };
    img.src = url;
  });
  const extOf = (file, kind) => {
    const t = (file.type || '').toLowerCase();
    if (kind === 'image') return 'jpg';
    if (kind === 'video') return /quicktime/.test(t) ? 'mov' : /webm/.test(t) ? 'webm' : 'mp4';
    return /mpeg/.test(t) ? 'mp3' : /(mp4|m4a|aac)/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : /webm/.test(t) ? 'webm' : 'mp3';
  };
  const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  // Signed addresses for files in the private bucket, made once per path and kept for the visit.
  const signed = new Map();
  const sign = async paths => {
    const need = [...new Set(paths.filter(p => p && !signed.has(p)))];
    if (need.length) {
      try {
        const { data } = await FY.sb.storage.from(BUCKET).createSignedUrls(need, 3600);
        (data || []).forEach(x => { if (x && x.signedUrl) signed.set(x.path, x.signedUrl); });
      } catch (e) { /* the tile keeps its icon */ }
    }
  };
  const iconUrl = path => (path ? FY.sb.storage.from(ICON_BUCKET).getPublicUrl(path).data.publicUrl : '');

  window.FYWall = {
    TYPES, kindOf, svg, iconUrl, ICON_BUCKET,
    mount(root, B) {
      const me = B.me, leader = !!B.leader;
      const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
      let posts = [], off = 0, cols = 4, on = false, v2 = false, autoOn = true, inView = true, sig = '', icons = {};
      const f = { url: '', kind: 'other', title: '', note: '', pvTitle: '', pvPics: [], pick: 0, file: null, cover: null, busy: false, msg: '', open: true, pickedKind: false };

      root.innerHTML = `
        <div class="wl">
          <header class="wl-hdr"><h1><img src="${ART}header.webp" alt="Wall of Doom" width="2400" height="800" decoding="async"></h1>
            <button type="button" class="wl-auto" id="wl-auto" aria-pressed="true" hidden></button></header>
          <section class="wl-wall" id="wl-wall" aria-label="The wall">
            <div class="wl-plain" role="img" aria-label="Wall of Doom artwork"></div>
            <div class="wl-grid" id="wl-grid"></div>
            <div class="wl-arrows" id="wl-arrows" hidden>
              <div class="wl-pill" role="group" aria-label="Scroll the wall">
                <button type="button" data-d="-1" aria-label="Show newer posts">${svg('M6 15l6-6 6 6', 26, 2.4)}</button><span class="wl-pdiv" aria-hidden="true"></span>
                <button type="button" data-d="1" aria-label="Show older posts">${svg('M6 9l6 6 6-6', 26, 2.4)}</button>
              </div>
              <span class="wl-sr" id="wl-hint" aria-live="polite"></span>
            </div>
          </section>
          <div class="wl-after" id="wl-after"></div>
          <div id="wl-pop"></div>
        </div>`;
      const wall = root.querySelector('#wl-wall'), grid = root.querySelector('#wl-grid'), after = root.querySelector('#wl-after'), arrows = root.querySelector('#wl-arrows');
      const autoBtn = root.querySelector('#wl-auto'), popRoot = root.querySelector('#wl-pop');

      // ---- the back of a square (also the preview in the form). p = { url, kind, title, note, pic, nickname, avatar, avatar_url, ... } ----
      const picOf = p => safeImg(p.image_url);
      const back = p => {
        const k = kindOf(p.kind), host = hostOf(p.url), T = TYPES[k];
        const cover = p.cover_path ? `<img data-path="${esc(p.cover_path)}" alt="" decoding="async">` : '';
        const media = !p.cover_path && p.media_path && p.media_kind === 'image' ? `<img data-path="${esc(p.media_path)}" alt="" decoding="async">`
          : !p.cover_path && p.media_path && p.media_kind === 'video' ? `<video data-path="${esc(p.media_path)}" muted playsinline preload="metadata" tabindex="-1"></video>` : '';
        const own = !p.cover_path && !media && picOf(p) ? `<img src="${esc(picOf(p))}" alt="" ${p.preview ? '' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">` : '';
        const pre = p.preview && p.coverUrl ? `<img src="${esc(p.coverUrl)}" alt="">` : (p.preview && p.mediaPreview ? p.mediaPreview : '');
        const hasPic = !!(cover || media || own || pre);
        const ico = icons[k] ? `<img class="wl-cico" src="${esc(iconUrl(icons[k]))}" alt="">` : svg(T[1], 44, 1.6);
        const wm = icons[k] ? `<img class="wl-cwm" src="${esc(iconUrl(icons[k]))}" alt="">` : `<svg class="wl-wm" viewBox="0 0 24 24" fill="none" stroke="#e8591a" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${T[1]}"/></svg>`;
        const title = p.title || host || (p.media_kind === 'image' ? 'Photo' : p.media_kind === 'video' ? 'Video' : p.media_kind === 'audio' ? 'Song' : T[0]);
        return `<div class="wl-th${hasPic ? ' pic' : ''}">${cover}${media}${own}${pre}${wm}
            <div class="wl-ring"><span class="wl-ico">${ico}</span><span class="wl-iname">${esc(T[0].toUpperCase())}</span></div></div>
          <div class="wl-top"><div class="wl-title">${esc(title)}</div>${p.note ? `<div class="wl-qt">“${esc(p.note)}”</div>` : ''}</div>
          <div class="wl-cap"><span class="wl-av" aria-hidden="true"><img src="${esc(FY.face(p))}" alt=""></span></div>`;
      };

      // ---- geometry: columns from the wall's own width; a fixed window of rows ----
      const colsFor = w => (w >= 860 ? 4 : 3);   // below tablet width: always 3 squares a row, everything scales
      const geom = () => {
        cols = colsFor(wall.clientWidth || 1000);
        const rows = cols === 4 ? 6 : 4, plainRows = cols === 4 ? 2 : 1, win = rows - plainRows;
        const total = Math.max(win, Math.ceil(posts.length / cols)), maxOff = total - win;
        off = Math.max(0, Math.min(maxOff, off));
        return { rows, plainRows, win, n: cols * win, total, maxOff };
      };

      // ---- the squares ----
      const setOn = (t, v) => {
        t.classList.toggle('on', v);
        const fr = t.querySelector('.wl-f'), bk = t.querySelector('.wl-b');
        if (fr && fr.tagName === 'BUTTON') { fr.setAttribute('aria-pressed', v ? 'true' : 'false'); fr.inert = v; }
        if (bk) bk.inert = !v;
      };
      const edge = i => (i % cols === 0 ? ' el' : '') + (i % cols === cols - 1 ? ' er' : '');   // which sides of the wall this square touches (its art fades there)
      const hydrate = async () => {   // pictures and video stills that live in the private bucket
        const els = [...grid.querySelectorAll('[data-path]')];
        await sign(els.map(e => e.dataset.path));
        els.forEach(e => { const u = signed.get(e.dataset.path); if (!u || e.getAttribute('src')) return; e.src = e.tagName === 'VIDEO' ? u + '#t=0.1' : u; });
      };
      const drawGrid = () => {
        const g = geom();
        wall.style.setProperty('--wl-cols', cols); wall.style.setProperty('--wl-plain', g.plainRows); wall.style.setProperty('--wl-rows', g.rows);
        let h = '';
        for (let i = 0; i < g.n; i++) {
          const idx = off * cols + i, p = posts[idx], c = i % cols, r = g.plainRows + Math.floor(i / cols);
          const pos = `--c:${c};--r:${r};--v:${VARIANTS[i % 3]};--d:${(0.7 + ((i * 7) % 5) * 0.1).toFixed(1)}s`;
          if (!p) { h += `<div class="wl-t empty${edge(i)}" style="${pos}"><div class="wl-in"><div class="wl-f"></div></div></div>`; continue; }
          const k = kindOf(p.kind), mine = p.member_id === me.id, label = p.title || hostOf(p.url) || TYPES[k][0];
          h += `<div class="wl-t${edge(i)}" data-i="${idx}" style="${pos}"><div class="wl-in">
            <button type="button" class="wl-f" aria-pressed="false" aria-label="${esc('Flip square: ' + label + ', posted by ' + p.nickname)}"></button>
            <div class="wl-b" style="${kvars(k)}" inert>
              <a class="wl-open" href="${esc(safeHref(p.url))}" target="_blank" rel="noopener noreferrer nofollow" aria-label="${esc('Open: ' + label + (p.url ? ' (' + hostOf(p.url) + ')' : ''))}">${back(p)}</a>
              <button type="button" class="wl-x wl-back" aria-label="Flip back to the artwork"><span>${svg('M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', 16, 2)}</span></button>
              ${mine || leader ? `<button type="button" class="wl-x wl-del" aria-label="Take this post off the wall"><span>${svg('M6 6l12 12M18 6L6 18', 16, 2)}</span></button>` : ''}
            </div></div></div>`;
        }
        grid.innerHTML = h;
        drawNav(g); hydrate();
      };
      // The arrow pill over the wall's bottom edge: only once the wall is full; bright and glowing when that way is open, 20% and flat when not.
      const drawNav = g => {
        arrows.hidden = !(on && g.total > g.win);
        const up = arrows.querySelector('[data-d="-1"]'), dn = arrows.querySelector('[data-d="1"]');
        const hint = `Rows ${off + 1} to ${off + g.win} of ${g.total}`;
        up.setAttribute('aria-disabled', off === 0 ? 'true' : 'false'); dn.setAttribute('aria-disabled', off === g.maxOff ? 'true' : 'false');
        up.title = dn.title = hint;
        arrows.querySelector('#wl-hint').textContent = hint + '. ' + (off === 0 ? 'Newest posts' : off === g.maxOff ? 'Oldest posts' : 'Scrolling back through older posts');
      };
      arrows.addEventListener('click', e => { const b = e.target.closest('button[data-d]'); if (b && b.getAttribute('aria-disabled') !== 'true') shift(+b.dataset.d); });
      const shift = d => {
        const g = geom(), nx = Math.max(0, Math.min(g.maxOff, off + d));
        if (nx === off) return;
        off = nx; drawGrid();
      };

      // ---- the popup: shared photo, video, song, or a Spotify / Instagram player ----
      const closePop = () => { popRoot.innerHTML = ''; if (popRoot._prev) { try { popRoot._prev.focus(); } catch (e) { /* gone */ } popRoot._prev = null; } };
      const openPop = async spec => {
        popRoot._prev = document.activeElement;
        let inner = '';
        if (spec.embed) {
          const e = spec.embed;
          inner = `<iframe src="${esc(e.src)}" title="${esc(e.name)} player" loading="lazy" allow="autoplay; encrypted-media; clipboard-write; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerpolicy="strict-origin-when-cross-origin" style="height:${e.h}px"></iframe>
            <a class="wl-popopen" href="${esc(safeHref(spec.link))}" target="_blank" rel="noopener noreferrer">NOT SHOWING? OPEN ON ${esc(e.name.toUpperCase())} ↗</a>`;
        } else {
          await sign([spec.path]); const u = signed.get(spec.path);
          if (!u) { FY.toast('Could not open that file.'); return; }
          inner = spec.kind === 'video' ? `<video src="${esc(u)}" controls autoplay muted playsinline></video>`
            : spec.kind === 'audio' ? `<audio src="${esc(u)}" controls autoplay></audio>` : `<img src="${esc(u)}" alt="Shared photo">`;
        }
        popRoot.innerHTML = `<div class="wl-pop" role="dialog" aria-modal="true" aria-label="${esc(spec.label || 'Shared post')}"><div class="wl-popbox"><button type="button" class="wl-popx" aria-label="Close">×</button>${inner}</div></div>`;
        const x = popRoot.querySelector('.wl-popx'); if (x) x.focus();
      };
      popRoot.addEventListener('click', e => { if (e.target.closest('.wl-popx') || e.target.classList.contains('wl-pop')) closePop(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && popRoot.firstChild) closePop(); });

      // Flipping. Hover (mouse only), tap, and now and then one by itself. A tile you tapped open stays open until you flip it back.
      grid.addEventListener('click', async e => {
        const t = e.target.closest('.wl-t'); if (!t || !t.dataset.i) return;
        const p = posts[+t.dataset.i];
        if (e.target.closest('.wl-del')) {
          if (!p || !window.confirm('Take this post off the wall?')) return;
          try {
            const r = await FY.rpc('delete_wall_post', { p_id: p.id });
            const gone = [r && r.media_path, r && r.cover_path].filter(Boolean);
            if (gone.length) FY.sb.storage.from(BUCKET).remove(gone).catch(() => {});   // tidy the files
            await loadFeed(true); FY.toast('Post removed.');
          } catch (err) { FY.toast('Could not remove it: ' + err.message); }
          return;
        }
        if (e.target.closest('.wl-back')) { t.dataset.manual = ''; t.dataset.sup = '1'; setOn(t, false); return; }
        if (e.target.closest('.wl-open') && p) {
          const emb = p.media_path ? null : embedFor(p.url);
          if (p.media_path) { e.preventDefault(); openPop({ path: p.media_path, kind: p.media_kind, label: p.title }); }
          else if (emb) { e.preventDefault(); openPop({ embed: emb, link: p.url, label: p.title }); }
          return;
        }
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
      const dropPic = e => { const el = e.target; if ((el.tagName === 'IMG' || el.tagName === 'VIDEO') && el.closest('.wl-th') && !el.classList.contains('wl-cico') && !el.classList.contains('wl-cwm')) { const th = el.closest('.wl-th'); el.remove(); if (!th.querySelector('img:not(.wl-cico):not(.wl-cwm),video')) th.classList.remove('pic'); } };
      root.addEventListener('error', dropPic, true);

      const autoTimer = setInterval(() => {
        if (!autoOn || !inView || (reduced && reduced.matches) || document.visibilityState !== 'visible') return;
        const open = grid.querySelectorAll('.wl-t.on');
        if (open.length >= 4) return;
        const real = [...grid.querySelectorAll('.wl-t[data-i]:not(.on)')]; if (!real.length) return;
        const t = real[Math.floor(Math.random() * real.length)];
        t.dataset.auto = '1'; setOn(t, true);
        setTimeout(() => { t.dataset.auto = ''; if (!t.dataset.manual && !t.matches(':hover')) setOn(t, false); }, 3600 + Math.random() * 1800);
      }, 1500);
      void autoTimer;
      if (window.IntersectionObserver) new IntersectionObserver(es => { inView = es[0].isIntersecting; }).observe(wall);
      if (window.ResizeObserver) { let lastCols = 0; new ResizeObserver(() => { const c = colsFor(wall.clientWidth); if (c !== lastCols) { lastCols = c; drawGrid(); } }).observe(wall); }

      // Auto-flip pill, top left of the header picture.
      const drawAuto = () => {
        const r = reduced && reduced.matches;
        autoBtn.textContent = r ? 'AUTO-FLIP OFF (REDUCED MOTION)' : autoOn ? 'AUTO-FLIP: ON' : 'AUTO-FLIP: OFF';
        autoBtn.setAttribute('aria-pressed', autoOn && !r ? 'true' : 'false');
      };
      autoBtn.addEventListener('click', () => { autoOn = !autoOn; drawAuto(); });
      drawAuto();

      // ---- below the wall: the Add a post plate ----
      const kindOptions = () => Object.keys(TYPES).map(k => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${TYPES[k][0]}</option>`).join('');
      // What picture candidates the link offers: YouTube's four stills, or the page's own pictures (link-preview helper). "Own" is the cover box.
      const hasCover = () => !!(f.cover && f.cover.url);
      const hasFile = () => !!(f.file && !f.file.bad && !f.file.tooLong && !f.file.tooBig);
      const pvPost = () => {
        const u = parse(f.url), file = hasFile() ? f.file : null;
        if ((!u && !file) || (f.file && !file)) return null;   // a file that was refused blocks the pin until it is replaced
        const pic = f.pvPics[f.pick] ? f.pvPics[f.pick][1] : '';
        return { preview: true, url: u ? u.href : null, kind: f.kind || 'other', title: f.title.trim() || f.pvTitle || (file ? file.name.replace(/\.[^.]+$/, '') : hostOf(u && u.href)), note: f.note.trim(),
          image_url: file || hasCover() ? '' : pic, coverUrl: hasCover() ? f.cover.url : '', mediaPreview: file && !hasCover() && file.kind === 'image' ? `<img src="${esc(file.url)}" alt="">` : file && !hasCover() && file.kind === 'video' ? `<video src="${esc(file.url)}#t=0.1" muted playsinline preload="metadata"></video>` : '',
          media_kind: file ? file.kind : null, nickname: me.nickname, avatar: me.avatar, avatar_url: me.avatar_url };
      };
      const fileNote = () => {
        const x = f.file;
        if (!x) { const u = parse(f.url), e = u && embedFor(u.href); return e ? { t: e.name + ' link: plays in a small player in a popup, nothing is copied', bad: false } : null; }
        if (x.bad) return { t: 'Could not read that file. Try another.', bad: true };
        if (x.tooBig) return { t: 'That file is ' + Math.round(x.size / 1048576) + ' MB. The limit is 25 MB: trim it or choose a smaller one.', bad: true };
        if (x.tooLong) return { t: 'That ' + (x.kind === 'audio' ? 'song' : 'clip') + ' is ' + x.secs + ' seconds. The limit is ' + (x.kind === 'audio' ? '3 minutes' : '10 seconds') + ': trim it first.', bad: true };
        if (x.kind === 'image') return { t: x.name + ': photo, shrunk to a small picture before it uploads', bad: false };
        return { t: x.name + ': ' + (x.kind === 'audio' ? 'song' : x.secs ? x.secs + ' s video' : 'video') + (x.kind === 'audio' && x.secs ? ', ' + mmss(x.secs) : '') + ', ' + Math.max(1, Math.round(x.size / 1048576)) + ' MB, uploads as it is', bad: false };
      };
      const drawPreview = () => {
        const box = after.querySelector('#wl-pv'); if (!box) return;
        const p = pvPost();
        box.innerHTML = p ? `<div class="wl-pvsq" style="${kvars(p.kind)}">${back(p)}</div>` : '<div class="wl-pvempty">Paste a link and the preview shows here</div>';
                const pin = after.querySelector('#wl-pin'); pin.setAttribute('aria-disabled', p && !f.busy ? 'false' : 'true');
        after.querySelector('#wl-msg').textContent = f.msg;
        const fm = after.querySelector('#wl-filemsg'), n = fileNote(); fm.textContent = n ? n.t : ''; fm.style.color = n && n.bad ? '#ff7a5a' : '#8fe0a0';
        after.querySelector('#wl-cnt').textContent = f.note.length + ' / 30';
        // the picture choices
        const pk = after.querySelector('#wl-picker'), choices = f.pvPics;
        const show = !!parse(f.url) && !hasFile() && !hasCover();
        pk.hidden = !show; if (!show) return;
        const yt = choices.length === 4 && /i\.ytimg\.com/.test(choices[0][1]);
        const html = choices.map((c, i) => `<button type="button" class="wl-th1${i === f.pick ? ' on' : ''}" data-pick="${i}" aria-pressed="${i === f.pick}"><span style="background-image:url(${esc(safeImg(c[1]))})"></span><b>${esc(c[0])}</b></button>`).join('')
          + `<button type="button" class="wl-th1 own" data-own="1"><span>${svg('M12 16V5M7 9l5-5 5 5M5 20h14', 22, 2)}</span><b>Own</b></button>`;
        pk.querySelector('.wl-picks').innerHTML = html;
        pk.querySelector('.wl-picknote').textContent = choices.length ? (f.pick === 0 ? '(automatic, or choose another)' : '(you chose)') : '(none found: the type icon is used, or add your own)';
        pk.querySelector('.wl-pickfine').textContent = yt ? 'YouTube gives four stills, so you pick from those or upload your own.' : '';
      };
      const setCover = file => {
        if (!file) return;
        if (f.cover && f.cover.url) URL.revokeObjectURL(f.cover.url);
        f.cover = /^image\/(png|jpeg)$/.test(file.type) ? { file, url: URL.createObjectURL(file), name: file.name } : { bad: true };
        drawCover(); drawPreview();
      };
      const drawCover = () => {
        const d = after.querySelector('#wl-drop'); if (!d) return;
        const c = f.cover;
        d.classList.toggle('has', !!(c && c.url));
        d.querySelector('.wl-dropin').innerHTML = c && c.url
          ? `<img src="${esc(c.url)}" alt="Your custom cover"><button type="button" class="wl-dropx" aria-label="Remove the custom cover">×</button>`
          : `${svg('M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 16V9M9 12l3-3 3 3', 40, 1.6)}<span class="wl-dropt">DROP A COVER IMAGE HERE</span><span class="wl-drops">PNG or JPEG, or tap to choose one</span>`;
        const m = after.querySelector('#wl-covmsg'); m.textContent = c && c.bad ? 'Covers must be a PNG or JPEG image.' : c && c.url ? c.name + ': your cover, shrunk to a small picture before it uploads' : ''; m.style.color = c && c.bad ? '#ff7a5a' : '#8fe0a0';
      };
      const drawAfter = () => {
        if (!on) {
          after.innerHTML = leader ? '<p class="wl-adminnote">The wall is not switched on yet: run supabase/wall-of-doom.sql, then supabase/wall-of-doom-2.sql. Until then it shows the poster only, and members see no Add a post.</p>' : '';
          return;
        }
        after.innerHTML = `
          ${leader && !v2 ? '<p class="wl-adminnote">Round 2 of the wall is not switched on yet: run supabase/wall-of-doom-2.sql (new types, comments, covers, shared files). Pinning a link may fail until then.</p>' : ''}
          <section class="wl-plate" aria-labelledby="wl-add-h">
            <div class="wl-haz" aria-hidden="true"></div>
            <div class="wl-plin">
              <div class="wl-addhead"><h2 id="wl-add-h">Add a post</h2>
                <button type="button" class="wl-big" id="wl-toggle" aria-expanded="${f.open}" aria-controls="wl-form">${f.open ? '× CLOSE' : '+ ADD POST'}</button></div>
              <div class="wl-form" id="wl-form"${f.open ? '' : ' hidden'}>
                <div class="wl-fields">
                  <label>LINK<input id="wl-url" type="url" inputmode="url" autocomplete="off" placeholder="Paste a link: video, podcast, article, music…" value="${esc(f.url)}"></label>
                  <div class="wl-share"><span class="wl-lbl">OR SHARE FROM YOUR PHONE</span>
                    <div><input type="file" id="wl-file" accept="image/*,video/*,audio/*" tabindex="-1" aria-label="Photo, video or song from your phone" hidden><button type="button" class="wl-dash" id="wl-pickfile">${svg('M12 16V4M7 9l5-5 5 5M4 16v4h16v-4', 20, 2)}SHARE A PHOTO, VIDEO OR SONG</button></div>
                    <span class="wl-fine">Photo, 10 s video or 3 min song (up to 25 MB).</span><span class="wl-fm" id="wl-filemsg" role="status"></span></div>
                  <label><span>TYPE <small id="wl-kindnote"></small></span><select id="wl-kind">${kindOptions()}</select></label>
                  <label><span>TITLE <small>(optional, the page title is used if empty)</small></span><input id="wl-title" type="text" maxlength="140" autocomplete="off" value="${esc(f.title)}"></label>
                  <label class="wl-wide"><span>YOUR COMMENT <small>(optional, shown on the back of the square)</small></span><textarea id="wl-note" rows="1" maxlength="30" autocomplete="off">${esc(f.note)}</textarea><small class="wl-cnt" id="wl-cnt">0 / 30</small></label>
                  <div class="wl-pinrow wl-wide"><button type="button" class="wl-pinbtn" id="wl-pin" aria-disabled="true">PIN IT TO THE WALL</button><div id="wl-msg" role="status" aria-live="polite"></div></div>
                </div>
                <div class="wl-pvcol"><div class="wl-pvlabel">PREVIEW</div><div class="wl-pv" id="wl-pv"></div>
                  <div class="wl-picker" id="wl-picker" hidden><div class="wl-pvlabel">PICTURE <small class="wl-picknote"></small></div><div class="wl-picks"></div><div class="wl-fine wl-pickfine"></div></div></div>
                <div class="wl-covcol"><div class="wl-pvlabel">CUSTOM COVER</div>
                  <input type="file" id="wl-covfile" accept="image/png,image/jpeg" tabindex="-1" aria-label="Choose a PNG or JPEG" hidden>
                  <div class="wl-drop" id="wl-drop" role="button" tabindex="0" aria-label="Drop a cover image (PNG or JPEG) here, or tap to choose one"><div class="wl-dropin"></div><span class="wl-opt">OPTIONAL</span></div>
                  <div class="wl-fm" id="wl-covmsg" role="status"></div></div>
              </div>
            </div>
            <div class="wl-haz" aria-hidden="true"></div>
          </section>`;
        const kn = () => { after.querySelector('#wl-kindnote').textContent = f.pickedKind ? '(your choice)' : parse(f.url) ? '(guessed from the link, change it if wrong)' : '(guessed once you paste a link)'; };
        kn(); drawCover(); drawPreview();
        after.querySelector('#wl-toggle').addEventListener('click', () => { f.open = !f.open; after.querySelector('#wl-form').hidden = !f.open; const t = after.querySelector('#wl-toggle'); t.textContent = f.open ? '× CLOSE' : '+ ADD POST'; t.setAttribute('aria-expanded', f.open); });
        let timer = 0, seq = 0;
        after.querySelector('#wl-url').addEventListener('input', e => {
          f.url = e.target.value; f.msg = ''; f.pvTitle = ''; f.pvPics = []; f.pick = 0;
          const u = parse(f.url);
          if (u && !f.pickedKind && !hasFile()) { f.kind = guess(u); after.querySelector('#wl-kind').value = f.kind; }
          clearTimeout(timer);
          if (u) { const yt = ytPics(u); if (yt) f.pvPics = yt; }
          kn(); drawPreview();
          if (!u) return;
          const mine = ++seq;
          timer = setTimeout(async () => {   // the pictures and title the page offers (needs the link-preview helper; without it the icon stands in)
            try {
              const { data, error } = await FY.sb.functions.invoke('link-preview', { body: { url: u.href } });
              if (error || !data || mine !== seq) return;
              if (data.title) f.pvTitle = String(data.title);
              if (!f.pvPics.length) {
                const list = (Array.isArray(data.images) && data.images.length ? data.images : data.image ? [data.image] : []).map(safeImg).filter(Boolean).slice(0, 3);
                f.pvPics = list.map((x, i) => [i === 0 ? 'Page' : 'Pic ' + (i + 1), x]);
              }
              drawPreview();
            } catch (err) { /* no helper deployed, or the site would not talk: the icon stands in */ }
          }, 450);
        });
        after.querySelector('#wl-kind').addEventListener('change', e => { f.kind = e.target.value; f.pickedKind = true; kn(); drawPreview(); });
        after.querySelector('#wl-title').addEventListener('input', e => { f.title = e.target.value; drawPreview(); });
        after.querySelector('#wl-note').addEventListener('input', e => { f.note = e.target.value.slice(0, 30); drawPreview(); });
        after.querySelector('#wl-picker').addEventListener('click', e => {
          const b = e.target.closest('[data-pick]'); if (b) { f.pick = +b.dataset.pick; drawPreview(); return; }
          if (e.target.closest('[data-own]')) after.querySelector('#wl-covfile').click();
        });
        // a photo, video or song from the phone
        after.querySelector('#wl-pickfile').addEventListener('click', () => after.querySelector('#wl-file').click());
        after.querySelector('#wl-file').addEventListener('change', e => {
          const fl = e.target.files && e.target.files[0]; e.target.value = ''; if (!fl) return;
          if (f.file && f.file.url) URL.revokeObjectURL(f.file.url);
          const kind = /^video\//.test(fl.type) ? 'video' : /^audio\//.test(fl.type) ? 'audio' : /^image\//.test(fl.type) ? 'image' : '';
          if (!kind) { f.file = { bad: true, name: fl.name }; drawPreview(); return; }
          const x = f.file = { file: fl, kind, name: fl.name, size: fl.size, url: URL.createObjectURL(fl), tooBig: kind !== 'image' && fl.size > MAX_BYTES };
          if (!f.pickedKind) { f.kind = kind; after.querySelector('#wl-kind').value = kind; kn(); }
          f.msg = ''; drawPreview();
          if (kind === 'image' || x.tooBig) return;
          const m = document.createElement(kind === 'audio' ? 'audio' : 'video'); m.preload = 'metadata';
          m.onloadedmetadata = () => { if (f.file !== x) return; if (isFinite(m.duration)) { x.secs = Math.round(m.duration); x.tooLong = m.duration > (kind === 'audio' ? MAX_AUDIO : MAX_VIDEO) + .5; } drawPreview(); };
          m.onerror = () => { if (f.file !== x) return; x.bad = true; drawPreview(); };
          m.src = x.url;
        });
        // a custom cover
        const drop = after.querySelector('#wl-drop'), cf = after.querySelector('#wl-covfile');
        drop.addEventListener('click', e => { if (e.target.closest('.wl-dropx')) { e.stopPropagation(); if (f.cover && f.cover.url) URL.revokeObjectURL(f.cover.url); f.cover = null; cf.value = ''; drawCover(); drawPreview(); return; } cf.click(); });
        drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cf.click(); } });
        drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
        drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag'); setCover(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
        cf.addEventListener('change', e => { setCover(e.target.files && e.target.files[0]); e.target.value = ''; });
        // pin
        after.querySelector('#wl-pin').addEventListener('click', async () => {
          const p = pvPost(); if (!p || f.busy) return;
          if (B.preview) { f.msg = 'Previewing another member, so nothing saves.'; drawPreview(); return; }
          f.busy = true; f.msg = 'Pinning…'; drawPreview();
          const up = [];   // files uploaded so far, removed again if the pin fails
          try {
            const put = async (blob, kind, ext, type) => { const path = `${me.id}/${crypto.randomUUID()}.${ext}`; const { error } = await FY.sb.storage.from(BUCKET).upload(path, blob, { contentType: type, cacheControl: '3600' }); if (error) throw new Error('The ' + kind + ' did not upload: ' + error.message); up.push(path); return path; };
            let media = null, mediaKind = null, mediaSecs = null, cover = null;
            const file = hasFile() ? f.file : null;
            if (file) {
              f.msg = 'Uploading…'; drawPreview();
              if (file.kind === 'image') media = await put(await shrink(file.file, 1280, .8), 'photo', 'jpg', 'image/jpeg');
              else media = await put(file.file, file.kind === 'audio' ? 'song' : 'video', extOf(file.file, file.kind), file.file.type || (file.kind === 'audio' ? 'audio/mpeg' : 'video/mp4'));
              mediaKind = file.kind; mediaSecs = file.secs || null;
            }
            if (hasCover()) cover = await put(await shrink(f.cover.file, 900, .82), 'cover', 'jpg', 'image/jpeg');
            const args = { p_url: p.url, p_kind: kindOf(p.kind), p_title: f.title.trim() || f.pvTitle || null, p_image: file ? null : (f.pvPics[f.pick] ? f.pvPics[f.pick][1] : null) };
            if (f.note.trim()) args.p_note = f.note.trim();
            if (cover) args.p_cover = cover;
            if (media) { args.p_media = media; args.p_media_kind = mediaKind; if (mediaSecs) args.p_media_secs = mediaSecs; }
            await FY.rpc('create_wall_post', args);
            if (f.file && f.file.url) URL.revokeObjectURL(f.file.url);
            if (f.cover && f.cover.url) URL.revokeObjectURL(f.cover.url);
            Object.assign(f, { url: '', kind: 'other', title: '', note: '', pvTitle: '', pvPics: [], pick: 0, file: null, cover: null, pickedKind: false, busy: false, msg: 'Pinned. It is the first square on the wall.' });
            ['#wl-url', '#wl-title', '#wl-note'].forEach(s => { after.querySelector(s).value = ''; }); after.querySelector('#wl-kind').value = 'other';
            kn(); drawCover(); off = 0; await loadFeed(true);
            const t = grid.querySelector('.wl-t[data-i="0"]'); if (t) { t.dataset.manual = '1'; setOn(t, true); }
            drawPreview();
          } catch (err) {
            if (up.length) FY.sb.storage.from(BUCKET).remove(up).catch(() => {});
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
        try { const m = await FY.rpc('wall_type_icons'); if (m && typeof m === 'object') { icons = m; v2 = true; } } catch (e) { v2 = false; }   // custom link type icons (also tells us round 2 is switched on)
        autoBtn.hidden = !on;
        drawAfter(); drawGrid();
      })();
      // New posts from other members: checked every minute, applied only when no square is open, so nothing flips shut while it is being read.
      setInterval(async () => {
        if (!on || document.visibilityState !== 'visible' || grid.querySelector('.wl-t.on')) return;
        try { await loadFeed(false); } catch (e) { /* keep what is showing */ }
      }, 60000);
    }
  };
})();
