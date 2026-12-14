/* Worms (RAY, 10-11 Dec). Nobody installs Worms: this room gets the crew onto Hedgewars, the free
   open-source game in the same format, and into one online game together. Built as variation 11
   (P13.062 REV.03): Hank Poster 02 runs full width and fades into the page; the two downloads are
   neon parachutes falling out of the poster's foot; the how-to is a row of round cards. The
   carousel never moves on its own. The Score Card below it (RAY, 13 Dec) is the page's only database
   read: fy.worms_board, from supabase/worms-scores.sql. Until that has been run the section stays away. */
(async function () {
  const B = await Barn.open('worms'); if (!B) return;
  const { main } = B;
  const esc = FY.esc;

  const steps = [
    { i: 'ph-download-simple', t: 'Download & Install', p: 'Tap your button above. Free, no account. Then name your team and give them a hat.', os: [['Windows', 'open the file from Downloads and click through'], ['iPhone', 'tap Get, it installs itself']] },
    { i: 'ph-globe-hemisphere-west', t: 'Go online', p: 'Open the online multiplayer section and pick any nickname. There is no sign-up.', os: [['Windows', 'on the main menu, click the globe, then Official server']] },
    { i: 'ph-flag-banner', t: 'Find FARMYARD', p: 'The host creates a room called FARMYARD. Everyone else finds it in the room list and joins.', os: [['Tip', 'only a few games are open worldwide, so it is easy to spot']] }
  ];
  const links = [
    { cls: '', href: 'https://www.hedgewars.org/download/releases/Hedgewars-1.0.0.exe', icon: 'ph-windows-logo', name: 'Windows' },
    { cls: ' wm-t', href: 'https://apps.apple.com/gb/app/hedgewars/id391234866', icon: 'ph-apple-logo', name: 'iPhone · iPad' }
  ];

  /* A neon chute: scalloped dome, rigging down to the label's top corners. The canopy is cut into
     panels along the curved seams (hem x, control, crown end), alternating see-through pink and
     white; the outer two run wide and are clipped by the dome. */
  const DOME = 'M10 72 C10 6 190 6 190 72 Q172 84 154 72 Q136 84 118 72 Q100 84 82 72 Q64 84 46 72 Q28 84 10 72 Z';
  const SEAMS = [[-20, -20, 0, 90, 0], [46, 58, 28, 94, 11], [82, 88, 28, 99, 9], [118, 112, 28, 101, 9], [154, 142, 28, 106, 11], [220, 220, 0, 110, 0]];
  let cid = 0;
  const panels = () => {
    const id = 'wm-dome' + (++cid);
    return `<clipPath id="${id}"><path d="${DOME}"/></clipPath><g clip-path="url(#${id})">${SEAMS.slice(0, 5).map((a, i) => {
      const b = SEAMS[i + 1];
      return `<path class="${i % 2 ? 'wm-pw' : 'wm-pp'}" d="M${a[0]} 96 L${a[0]} 72 Q${a[1]} ${a[2]} ${a[3]} ${a[4]} L${b[3]} ${b[4]} Q${b[1]} ${b[2]} ${b[0]} 72 L${b[0]} 96 Z"/>`;
    }).join('')}</g>`;
  };
  const chute = () => `<svg class="wm-chute" viewBox="0 0 200 150" aria-hidden="true" focusable="false">${panels()}
      <path class="wm-dome" d="${DOME}"/>
      <path class="wm-line" d="M10 72 L60 150 M46 78 L72 150 M82 78 L90 150 M118 78 L110 150 M154 78 L128 150 M190 72 L140 150"/></svg>`;
  const drop = l => `<a class="wm-drop${l.cls}" href="${l.href}"><span class="wm-sway">${chute()}
      <span class="wm-load"><i class="ph ${l.icon}" aria-hidden="true"></i><span><b>Download</b><small>${esc(l.name)}</small></span></span></span></a>`;

  const card = (s, n) => `<div class="wm-rc" role="group" aria-label="Step ${n + 1} of ${steps.length}: ${esc(s.t)}">
      <span class="wm-ic"><i class="ph ${s.i}" aria-hidden="true"></i></span><span class="wm-rn">Round ${n + 1}</span>
      <h3>${esc(s.t)}</h3><p>${esc(s.p)}</p>${s.os.map(o => `<span class="wm-os"><b>${esc(o[0])}:</b> ${esc(o[1])}</span>`).join('')}</div>`;

  main.innerHTML = `
    <div class="fy-page wm"><div class="wm-wrap">
      <h1 class="wm-sr">Worms night: Hedgewars</h1>
      <div class="wm-hero"><img src="assets/worms/header.worms.webp?v=20261210a" width="1600" height="534" decoding="async" alt="Hank the boar charging through explosions with a grenade and a bazooka, under the title Hedge-wars Arrmagedon"></div>
      <div class="wm-drops">${links.map(drop).join('')}</div>
      <section class="wm-how" aria-labelledby="wm-how-h">
        <div class="wm-head"><h2 id="wm-how-h">How To Play...</h2>
          <div class="wm-arrows"><button type="button" class="wm-ring" data-dir="-1" aria-label="Previous step"><i class="ph ph-caret-left" aria-hidden="true"></i></button><button type="button" class="wm-ring" data-dir="1" aria-label="Next step"><i class="ph ph-caret-right" aria-hidden="true"></i></button></div></div>
        <div class="wm-track" id="wm-track" tabindex="0" aria-label="Steps, use the left and right arrow keys">${steps.map(card).join('')}</div>
        <div class="wm-dots">${steps.map((s, n) => `<button type="button" class="wm-dot" data-go="${n}" aria-label="Step ${n + 1}: ${esc(s.t)}" aria-current="${n === 0}"></button>`).join('')}</div>
      </section>
      <section class="wm-score" id="wm-score" aria-labelledby="wm-score-h" hidden></section>
    </div></div>`;

  // The carousel: arrows, dots and the arrow keys only. Nothing advances it on a timer.
  const t = document.getElementById('wm-track');
  const dots = [...main.querySelectorAll('.wm-dot')];
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at = 0;   // the step showing; arrows count from it, so a quick double-click is not read mid-scroll
  const mark = n => { at = n; dots.forEach(b => b.setAttribute('aria-current', String(Number(b.dataset.go) === n))); };
  // key: an arrow-key move jumps without animating
  const go = (n, key) => {
    n = Math.max(0, Math.min(steps.length - 1, n));
    mark(n);
    t.scrollTo({ left: t.children[n].offsetLeft - t.children[0].offsetLeft, behavior: still() || key ? 'auto' : 'smooth' });
  };
  main.querySelectorAll('.wm-ring').forEach(b => b.addEventListener('click', () => go(at + Number(b.dataset.dir))));
  dots.forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));
  t.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1, true); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1, true); }
  });
  // A swipe moves the track by hand; the dots follow the nearest card once it settles. At the far end
  // a wide panel shows the last three cards at once, so there the current card keeps the dot while in view.
  const settle = () => {
    const c = t.children[at], tr = t.getBoundingClientRect(), cr = c && c.getBoundingClientRect();
    const atEnd = t.scrollLeft >= t.scrollWidth - t.clientWidth - 1;
    if (atEnd && cr && cr.left >= tr.left - 1 && cr.right <= tr.right + 1) return;
    const x = t.scrollLeft, o = t.children[0].offsetLeft; let k = 0;
    [...t.children].forEach((c, i) => { if (Math.abs(c.offsetLeft - o - x) < Math.abs(t.children[k].offsetLeft - o - x)) k = i; });
    mark(k);
  };
  if ('onscrollend' in t) t.addEventListener('scrollend', settle);
  else { let tm; t.addEventListener('scroll', () => { clearTimeout(tm); tm = setTimeout(settle, 120); }, { passive: true }); }

  // ---- Score Card --------------------------------------------------------------
  // Shown only once the first read works, so a missing database script or a failed call leaves the page as it was.
  const box = document.getElementById('wm-score');
  const UNDO = 15 * 60;
  let sc = null, scAt = 0, crew = [], form = null, tick = 0;
  const load = async () => { const d = await FY.rpc('worms_board'); if (!d || !Array.isArray(d.rows) || !Array.isArray(d.recent)) throw new Error('no board'); sc = d; scAt = Date.now(); };
  const left = r => Math.max(0, (Number(r.left_secs) || 0) - (Date.now() - scAt) / 1000);
  const canUndo = r => B.leader || (r.entered_by === B.me.id && left(r) > 0);
  const day = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  // 1st gold crown, 2nd silver queen, 3rd copper bishop, as on the poker board; none without a win.
  const medal = r => !(r.won > 0) ? '' : r.pos === 1 ? '<i class="ph-fill ph-crown" aria-hidden="true"></i>'
    : r.pos === 2 ? '<span class="wm-medal silver" aria-hidden="true">&#9819;&#xFE0E;</span>' : r.pos === 3 ? '<span class="wm-medal copper" aria-hidden="true">&#9821;&#xFE0E;</span>' : '';
  const row = r => `<tr><td class="pos">${String(Number(r.pos)).padStart(2, '0')}</td>
      <th scope="row"><span class="wm-pl"><span class="mk">${medal(r)}</span><span aria-hidden="true">${FY.faceRing(r, 28)}</span><span class="nm">${esc(r.nickname)}</span></span></th>
      <td>${Number(r.played)}</td><td>${Number(r.won)}</td></tr>`;
  const past = r => {
    const mins = Math.ceil(left(r) / 60);
    const note = !B.leader && canUndo(r) ? `<small>${mins <= 1 ? 'Under a minute left to undo' : mins + ' min left to undo'}</small>` : '';
    return `<li><span class="what"><time datetime="${esc(r.at)}">${esc(day(r.at))}</time> <b>${esc(r.winner)}</b> beat ${esc((r.others || []).join(', '))}${note}</span>${canUndo(r)
      ? `<button type="button" class="wm-btn ghost" data-undo="${esc(r.id)}" aria-label="Undo: ${esc(r.winner)} beat ${esc((r.others || []).join(', '))}">Undo</button>` : ''}</li>`;
  };
  const drawList = () => {
    clearTimeout(tick);
    const el = box.querySelector('#wm-past'); if (!el) return;
    el.innerHTML = sc.recent.length ? `<h3>Last results</h3><ul>${sc.recent.map(past).join('')}</ul>` : '';
    // Redraw as the minutes run down, so Undo goes when the server would refuse it.
    if (!B.leader && sc.recent.some(canUndo)) tick = setTimeout(drawList, 20000);
  };
  const draw = () => {
    box.hidden = false;
    box.innerHTML = `<div class="wm-card"><h2 id="wm-score-h">Score Card</h2>
      ${sc.rows.length ? `<table><thead><tr><th scope="col">Pos</th><th scope="col">Player</th><th scope="col">Played</th><th scope="col">Won</th></tr></thead><tbody>${sc.rows.map(row).join('')}</tbody></table>`
        : '<p class="wm-empty">No games yet. The first result starts the card.</p>'}
      <div id="wm-add">${crew.length > 1 ? '<button type="button" class="wm-btn" id="wm-open"><i class="ph ph-plus" aria-hidden="true"></i>Add a result</button>' : ''}</div>
      <div id="wm-past"></div></div>`;
    if (form) drawForm();
    drawList();
  };

  // The form: tap who played, tap who won, Save. Taps change the buttons in place, so focus never jumps.
  const face = (m, kind, on, lock) => `<button type="button" class="wm-face" data-${kind}="${esc(m.id)}" aria-pressed="${on}"${lock ? ' aria-disabled="true"' : ''}><span aria-hidden="true">${FY.faceRing(m, 48)}</span><span class="nm">${esc(m.nickname)}${m.id === B.me.id ? ' (you)' : ''}</span></button>`;
  const drawForm = () => {
    box.querySelector('#wm-add').innerHTML = `<form class="wm-form" id="wm-form" aria-label="Add a result">
      <fieldset><legend>Who played?</legend><div class="wm-faces">${crew.map(m => face(m, 'in', form.in.has(m.id), m.id === B.me.id && !B.leader)).join('')}</div></fieldset>
      <fieldset id="wm-won"><legend>Who won?</legend><div class="wm-faces"></div></fieldset>
      <p class="wm-why" id="wm-why" role="status"></p>
      <div class="wm-acts"><button type="submit" class="wm-btn" id="wm-save">Save</button><button type="button" class="wm-btn ghost" id="wm-cancel">Cancel</button></div></form>`;
    drawWon();
  };
  const drawWon = () => {
    const inn = crew.filter(m => form.in.has(m.id));
    if (!form.in.has(form.won)) form.won = null;
    box.querySelector('#wm-won').hidden = inn.length < 2;
    box.querySelector('#wm-won .wm-faces').innerHTML = inn.map(m => face(m, 'won', form.won === m.id)).join('');
    why();
  };
  const why = msg => {
    const need = form.in.size < 2 ? 'Tap everyone who played. A game needs at least two.' : !form.won ? 'Tap the winner.' : '';
    const el = box.querySelector('#wm-why'); el.textContent = msg || need; el.classList.toggle('bad', !!msg);
    box.querySelector('#wm-save').disabled = !!need || form.busy;
  };
  const again = async () => { try { await load(); } catch (e) { FY.toast('Saved, but the card did not refresh. Reload the page.'); } draw(); };

  box.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b || b.disabled) return;
    if (b.id === 'wm-open') {
      form = { in: new Set(crew.some(m => m.id === B.me.id) ? [B.me.id] : []), won: null, busy: false };
      drawForm(); box.querySelector('[data-in]').focus(); return;
    }
    if (b.id === 'wm-cancel') { if (form.busy) return; form = null; draw(); box.querySelector('#wm-open').focus(); return; }
    if (form && !form.busy && b.dataset.in) {
      if (b.getAttribute('aria-disabled') === 'true') { why('You can only add games you played in.'); return; }
      const id = b.dataset.in; if (!form.in.delete(id)) form.in.add(id);
      b.setAttribute('aria-pressed', String(form.in.has(id))); drawWon(); return;
    }
    if (form && !form.busy && b.dataset.won) {
      form.won = b.dataset.won;
      box.querySelectorAll('[data-won]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.won === form.won))); why(); return;
    }
    if (b.dataset.undo) {
      if (b.dataset.armed !== '1') {   // two taps: the first one asks
        clearTimeout(tick); b.dataset.armed = '1'; b.textContent = 'Tap again to undo'; b.removeAttribute('aria-label');
        tick = setTimeout(drawList, 5000); return;
      }
      clearTimeout(tick); b.disabled = true;
      try { await FY.rpc('record_worms_undo', { p_game: b.dataset.undo }); FY.toast('Result undone.'); }
      catch (e) { if (!/^previewing/.test(e.message)) FY.toast(e.message); drawList(); return; }
      await again();
    }
  });
  box.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!form || form.busy || form.in.size < 2 || !form.won) return;
    form.busy = true; why();
    const name = (crew.find(m => m.id === form.won) || {}).nickname;
    // Named record_ so the app's preview guard stops it while an admin is viewing as a member.
    try { await FY.rpc('record_worms_game', { p_players: [...form.in], p_winner: form.won }); }
    catch (e) { form.busy = false; why(/^previewing/.test(e.message) ? 'Previewing another member, so nothing saves.' : 'Not saved: ' + e.message); return; }
    form = null; FY.toast(`Saved. ${name} won. 15 minutes to undo it.`);
    await again();
    const o = box.querySelector('#wm-open'); if (o) o.focus();
  });

  try {
    await load();
    const { data } = await FY.q('v_members_public').select('id,nickname,avatar,avatar_url').order('nickname');
    crew = data || [];
    crew.sort((a, b) => (b.id === B.me.id) - (a.id === B.me.id));   // you first, then by name
    draw();
  } catch (e) { console.info('Worms Score Card not available:', e.message); }
})();
