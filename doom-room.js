/* Doom (RAY, 15 Dec). One Freedoom map a week, every weapon from the start, one fixed skill. A run ends three
   ways (finish, die, time limit) and every ending is saved with its raw stats. The week's map, skill and limit
   come from fy.doom_board (supabase/doom-scores.sql), worked out from the date, so nothing needs switching.
   Objective (RAY, 16 Dec): kill the most monsters before dying or the clock running out. Score = kills. A tie goes to the run with the
   most health left at the end (dead = 0), then the earlier post (the order is in fy._doom_places; the score is set in fy.record_doom_run).
   The engine (arcade/doom/) is WebDOOM with the Farmyard changes: _FY_Stat(n), _FY_EndRun(), every weapon (chaingun in hand) at spawn. */
(async function () {
  const B = await Barn.open('doom'); if (!B) return;
  const { main } = B;
  const esc = FY.esc;
  const ENGINE = 'arcade/doom/';
  const SKILLS = ["I'm too young to die", 'Hey, not too rough', 'Hurt me plenty', 'Ultra-Violence', 'Nightmare'];
  // Used only when the database script has not been run: the page still plays, nothing saves.
  const FALLBACK = { episode: 4, map: 3, name: 'Central Computing', skill: 2, limit_secs: 300 };

  // The keys the build answers to (checked against arcade/doom/source/src/m_controls.c and g_game.c); Space and the left mouse button fire through the page (see fireHold); the mouse turns through the page too (see aim).
  // The full table as a sketch of the keyboard: keys sit where they sit on a real keyboard (RAY, comment on the test link).
  // cls: mv = movement, ac = action, sy = the rest. pos = grid row / column / row span / column span.
  const cap = (glyph, label, cls, r, c, cs) => `<div class="kc ${cls}" style="grid-row:${r};grid-column:${c}${cs ? ' / span ' + cs : ''}"><kbd>${glyph}</kbd><small>${label}</small></div>`;
  const keyboard = () => `<div class="dm-kbd">
    <div class="dm-kbd-main" role="group" aria-label="Letter keys">
      ${cap('Esc', 'Menu', 'sy', 1, 1)}${cap('1–7', 'Guns', 'sy', 1, 2, 3)}
      ${cap('Tab', 'Map', 'sy', 2, 1)}${cap('Q', 'Fire', 'ac', 2, 2)}${cap('W', 'Forward', 'mv', 2, 3)}${cap('E', 'Use', 'ac', 2, 4)}
      ${cap('A', 'Step left', 'mv', 3, 2)}${cap('S', 'Back', 'mv', 3, 3)}${cap('D', 'Step right', 'mv', 3, 4)}
      ${cap('Shift', 'Run', 'sy', 4, 1, 2)}${cap('Space', 'Fire', 'ac', 4, 3, 2)}
    </div>
    <div class="dm-kbd-arrows" role="group" aria-label="Arrow keys">
      ${cap('↑', 'Forward', 'mv', 1, 2)}
      ${cap('←', 'Turn left', 'mv', 2, 1)}${cap('↓', 'Back', 'mv', 2, 2)}${cap('→', 'Turn right', 'mv', 2, 3)}
      ${cap('Mouse', 'Turn · click fires · Esc frees it', 'ac', 3, 1, 3)}
    </div>
  </div>`;
  let board = null, yearBoard = null, week = FALLBACK, M = null, wagerNow = null;

  main.innerHTML = `
    <div class="fy-page dm"><div id="wl-root"></div><div class="dm-wrap">
      <div class="dm-divider" aria-hidden="true"></div>
      <section class="dm-strip" id="dm-week" aria-label="This week"></section>
      <div class="dm-stage" id="dm-stage">
        <canvas id="canvas" width="640" height="400" tabindex="0" aria-label="Doom game screen"></canvas>
        <div class="dm-tools"><button type="button" class="dm-snd" id="dm-snd" aria-pressed="false"></button><button type="button" class="dm-snd dm-fsb" id="dm-fs" hidden></button></div>
        <div class="dm-aim" id="dm-aim" hidden aria-hidden="true">Click the game to turn with the mouse</div>
        <div class="dm-clock" id="dm-clock" hidden aria-hidden="true"><span class="t" id="dm-clock-t">0:00</span><small id="dm-clock-k"></small></div>
        <div class="dm-cover" id="dm-cover">
          <button type="button" class="dm-play" id="dm-go" disabled aria-label="Play now: this week's map">
            <svg class="tri" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>
            <svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/><path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>
            <span class="txt" id="dm-go-txt">Play now</span>
          </button>
        </div>
        <div class="dm-result" id="dm-result" hidden role="dialog" aria-live="polite" aria-labelledby="dm-rt"></div>
      </div>
      <div class="dm-goalbox" id="dm-goal"></div>
      <section class="dm-keytable" aria-labelledby="dm-keys-h"><h2 id="dm-keys-h">Keys</h2>${keyboard()}</section>
      <p class="dm-status" id="dm-status" role="status"></p>
      <pre id="dm-steps" hidden style="margin:8px 0 0;padding:10px 12px;border:1px solid #5fe08a;border-radius:8px;background:#06140c;color:#b9ffd0;font:12px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;text-align:left"></pre>
      <p class="dm-live" id="dm-live" aria-live="off"></p>
      <div class="dm-keys">
        <p class="dm-touchhelp">On a phone or tablet: drag on the left to move and turn, FIRE and USE on the right, 1 to 7 along the top (each shows its gun). No sidestep on the pad.</p>
      </div>
      <section class="dm-board" aria-label="Leaderboard">
        <div id="dm-wager"></div>
        <div class="dm-boards" id="dm-boards" aria-label="Scoreboards"></div></section>
    </div></div>`;

  const $ = id => document.getElementById(id);
  // With ?debug=1 in the address every start step is timed and listed on screen, so one screenshot shows where a wait is.
  const DEBUG = /[?&]debug=1\b/.test(location.search);
  const T = { t0: 0, rows: [] };
  const step = (name, extra) => {
    const now = performance.now(); if (!T.t0) T.t0 = now;
    T.rows.push([name, Math.round(now - T.t0), extra || '']);
    const el = $('dm-steps'); if (!el || !DEBUG) return;
    el.hidden = false;
    el.textContent = 'START STEPS\n' + T.rows.map((r, i) => String(r[1] / 1000).padStart(7) + ' s  ' + r[0] + (r[2] ? '  [' + r[2] + ']' : '')).join('\n') + '\n' + navigator.userAgent.replace(/^.*?(Chrome\/[\d.]+|Firefox\/[\d.]+|Version\/[\d.]+ Safari).*$/, '$1') + ' · ' + (navigator.hardwareConcurrency || '?') + ' cores';
  };
  if (window.FYWall) FYWall.mount($('wl-root'), B);   // the Wall of Doom above the game (doom-wall.js)
  if (window.FYWager) FYWager.mount($('dm-wager'), B);   // the wager button under the week boxes (doom-wager.js, supabase/wall-of-doom-4.sql)
  const touch = window.FYDoomTouch && FYDoomTouch.mount($('dm-stage'));   // phones and tablets only; does nothing on a keyboard
  // Sound on/off (music and effects together). Remembered between visits; the engine does the muting (_FY_SetMute).
  let muted = false;
  try { muted = localStorage.getItem('fy.doom.muted') === '1'; } catch (e) {}
  const SPK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/>';
  const drawSound = () => {
    const b = $('dm-snd');
    b.setAttribute('aria-pressed', muted ? 'true' : 'false');
    b.setAttribute('aria-label', muted ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
    b.classList.toggle('off', muted);
    b.innerHTML = SPK + (muted
      ? '<path d="M15 9l6 6M21 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>'
      : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>') +
      '</svg><span>' + (muted ? 'Sound off' : 'Sound on') + '</span>';
  };
  const applySound = () => { try { if (M && M._FY_SetMute) M._FY_SetMute(muted ? 1 : 0); } catch (e) {} };
  $('dm-snd').addEventListener('click', () => {
    muted = !muted;
    try { localStorage.setItem('fy.doom.muted', muted ? '1' : '0'); } catch (e) {}
    drawSound(); applySound();
    $('canvas').focus({ preventScroll: true });   // keep the keyboard on the game
  });
  drawSound();
  // Full screen (RAY, 17 Dec): the stage (picture, clock, buttons, touch pad) goes full screen from a button; Esc leaves it. Hidden where the browser has no
  // element full screen (iPhone Safari): there the picture already fills the width, and the whole width in landscape.
  const stageEl = $('dm-stage'), fsBtn = $('dm-fs');
  const fsReq = stageEl.requestFullscreen || stageEl.webkitRequestFullscreen;
  const fsOk = !!fsReq && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const FSI = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  const FSO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  const drawFs = () => {
    const on = fsEl() === stageEl;
    stageEl.classList.toggle('dm-fs', on);
    fsBtn.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    fsBtn.innerHTML = (on ? FSO : FSI) + '<span>' + (on ? 'Exit' : 'Full screen') + '</span>';
    if (!on) { try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {} }
  };
  if (fsOk) {
    fsBtn.hidden = false; drawFs();
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(t => document.addEventListener(t, () => { drawFs(); $('canvas').focus({ preventScroll: true }); }));
    fsBtn.addEventListener('click', () => {
      if (fsEl() === stageEl) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      const r = fsReq.call(stageEl);
      const lockLandscape = () => { try { if (stageEl.classList.contains('dm-touch-on') && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} };
      if (r && r.then) r.then(lockLandscape, () => {}); else lockLandscape();
    });
  }
  // Fire on Space and on the left mouse button as well as Q (RAY, 17 Dec). Done here by sending the same key events as Q,
  // so the engine needs no change. Touch taps are ignored (the pad does its own).
  const fireHold = (() => {
    const src = new Set();
    const send = t => document.dispatchEvent(new KeyboardEvent(t, { code: 'KeyQ', key: 'q', keyCode: 81, which: 81, bubbles: true }));
    return {
      on(k) { if (!src.size) send('keydown'); src.add(k); },
      off(k) { if (src.delete(k) && !src.size) send('keyup'); },
      clear() { if (src.size) { src.clear(); send('keyup'); } },
    };
  })();
  // `gameOn` goes true once the first game has been started. Before that the engine is still starting up and must not be called into
  // (the mouse is now taken on the PLAY NOW click, so the turning loop runs during start-up; calling the engine then froze the page).
  let gameOn = false;
  const playing = () => !!(gameOn && M && M._FY_Stat && M._FY_Stat(7) === 1 && $('dm-cover').hidden);
  const canvasEl = $('canvas');
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat) return;
    if (e.target !== document.body && e.target !== canvasEl) return;   // Space on a focused button still presses that button
    e.preventDefault();                                                  // and does not scroll the page
    if (playing()) fireHold.on('space');
  });
  document.addEventListener('keyup', e => { if (e.code === 'Space') fireHold.off('space'); });
  canvasEl.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    canvasEl.focus({ preventScroll: true });
    if (playing()) { e.preventDefault(); aim.lock(); fireHold.on('mouse'); }
  });
  window.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) fireHold.off('mouse'); });
  window.addEventListener('blur', () => fireHold.clear());
  // Mouse turning on a computer (RAY, 17 Dec): a click on the game locks the pointer, and moving the mouse turns the player left and right.
  // A/D still sidestep and the arrow keys still turn. Esc frees the mouse (the browser does that itself); a run ending frees it too.
  // The engine keeps only the last mouse event between two game ticks, so the movement is added up here and sent once per tick (_I_TouchMoveEvent).
  const aim = (() => {
    const K = 2.5, CAP = 400;                      // engine turn units per pixel (about 0.11 degrees), and the most one tick may carry
    const canLock = !!canvasEl.requestPointerLock && window.matchMedia && matchMedia('(pointer: fine)').matches;
    let acc = 0, lastTic = -1, raf = 0;
    const isLocked = () => document.pointerLockElement === canvasEl;
    const touchOn = () => $('dm-stage').classList.contains('dm-touch-on');
    const unaccel = v => { const a = Math.abs(v), u = a > 10 ? (a - 10) / 2 + 10 : a; return Math.sign(v) * Math.round(u); };   // the engine doubles what is over 10; undo it so the turn stays even
    const move = e => { if (playing()) acc += e.movementX || 0; };
    const loop = () => {
      raf = isLocked() ? requestAnimationFrame(loop) : 0;
      if (!playing()) { acc = 0; return; }
      const t = M._FY_Stat(3);
      if (t === lastTic) return;                   // one event per game tick
      lastTic = t;
      const u = unaccel(Math.max(-CAP, Math.min(CAP, acc * K)));
      acc = 0;
      if (u && M._I_TouchMoveEvent) M._I_TouchMoveEvent(u, 0);
    };
    document.addEventListener('pointerlockchange', () => {
      if (isLocked()) { acc = 0; lastTic = -1; document.addEventListener('mousemove', move); if (!raf) raf = requestAnimationFrame(loop); }
      else { document.removeEventListener('mousemove', move); acc = 0; fireHold.clear(); }
      aim.hint();
    });
    return {
      lock() {
        if (!canLock || touchOn() || isLocked() || !playing() || !$('dm-result').hidden) return;
        try { const r = canvasEl.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) {}
      },
      // PLAY NOW is the one click (RAY, 23 Dec): take the mouse there and then, while the browser still counts the click, so no second click on the game is needed.
      grab() {
        if (!canLock || touchOn() || isLocked()) return;
        try { const r = canvasEl.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) {}
      },
      release() { if (isLocked()) { try { document.exitPointerLock(); } catch (e) {} } },
      hint() { const el = $('dm-aim'); if (el) el.hidden = !(canLock && !touchOn() && !isLocked() && playing() && $('dm-result').hidden); },
    };
  })();
  const status = t => { $('dm-status').textContent = t || ''; };
  const mmss = s => { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const mapName = w => w.name || code(w);   // players see the map's name; the E4M3 code is only for the engine
  // The week number in the year (ISO), from the Monday the week starts.
  const wkNo = () => {
    const base = week.starts_at ? new Date(new Date(week.starts_at).getTime() + 12 * 3600e3) : new Date();
    const t = new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate())), dow = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dow);
    return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  };
  const code = w => 'E' + w.episode + 'M' + w.map;
  const when = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
  const month = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

  // ---- Boards ------------------------------------------------------------------
  const CROWN = ['#ffc933', '#c9d1d9', '#cd7f32'];   // gold, silver, bronze for 1st, 2nd, 3rd (RAY, 17 Dec)
  const crown = p => (p >= 1 && p <= 3 ? `<span class="dm-crown" aria-label="${['Leader', 'Second place', 'Third place'][p - 1]}"><svg width="20" height="20" viewBox="0 0 24 24" style="fill:${CROWN[p - 1]}" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg></span>` : '<span class="dm-crown"></span>');
  const who = r => `<span class="dm-pl"><span aria-hidden="true">${FY.faceRing(r, 28)}</span><span class="dm-nm">${esc(r.nickname)}${r.member_id === B.me.id ? ' (you)' : ''}</span>${crown(Number(r.pos))}</span>`;
  const ENDED = { finish: 'Finished', death: 'Died', time: 'Out of time' };
  // The heat ladder's bands (kills in a member's best run of the last 12 months, hottest first). Edit the numbers here if scores turn out higher or lower than expected.
  const BANDS = [
    { name: 'WHITE HOT', lo: 50, hi: 9999, c: '#fff3c4', g: 'rgba(255,243,196,.6)', r: '#fff3c4' },
    { name: 'FURNACE', lo: 40, hi: 49, c: '#ffc45c', g: 'rgba(255,196,92,.5)', r: '#ffb02e' },
    { name: 'MOLTEN', lo: 30, hi: 39, c: '#ff8a3d', g: 'rgba(255,138,61,.5)', r: '#ff6a1a' },
    { name: 'EMBERS', lo: 15, hi: 29, c: '#ff6b5a', g: 'rgba(255,107,90,.45)', r: '#e0451a' },
    { name: 'PATHETIC', lo: 1, hi: 14, c: '#d98aa6', g: 'rgba(217,138,166,.35)', r: '#a03a52' },
    { name: 'NOT BURNED YET', lo: 0, hi: 0, c: '#9aa0b8', g: 'rgba(154,160,184,.25)', r: '#4a4e66' }
  ];
  // The generated fire behind the heat ladder (not traced from any poster): turbulence tongues, a glow and a few embers.
  const FIRE = `<svg viewBox="0 0 600 400" preserveAspectRatio="none"><defs><linearGradient id="hmA" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff"></stop><stop offset=".55" stop-color="#fff" stop-opacity=".8"></stop><stop offset="1" stop-color="#fff" stop-opacity="0"></stop></linearGradient><linearGradient id="hmB" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff"></stop><stop offset=".45" stop-color="#fff" stop-opacity=".55"></stop><stop offset=".75" stop-color="#fff" stop-opacity="0"></stop></linearGradient><mask id="hlmA"><rect width="600" height="400" fill="url(#hmA)"></rect></mask><mask id="hlmB"><rect width="600" height="400" fill="url(#hmB)"></rect></mask><radialGradient id="hlGlow" cx=".5" cy="1" r=".8"><stop offset="0" stop-color="#ffb347" stop-opacity=".9"></stop><stop offset=".5" stop-color="#e0400f" stop-opacity=".45"></stop><stop offset="1" stop-color="#7a0f0a" stop-opacity="0"></stop></radialGradient><filter id="hlfA" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.014 0.03" numOctaves="4" seed="11"></feTurbulence><feColorMatrix type="matrix" values="0 0 0 0 .95  0 0 0 0 .22  0 0 0 0 .04  3.4 0 0 0 -1.25"></feColorMatrix></filter><filter id="hlfB" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.02 0.045" numOctaves="3" seed="23"></feTurbulence><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 .78  0 0 0 0 .3  4 0 0 0 -1.8"></feColorMatrix></filter></defs><rect width="600" height="400" fill="url(#hlGlow)"></rect><rect width="600" height="400" filter="url(#hlfA)" mask="url(#hlmA)"></rect><rect width="600" height="400" filter="url(#hlfB)" mask="url(#hlmB)"></rect><g fill="#ffb347"><circle cx="70" cy="250" r="1.6"></circle><circle cx="150" cy="190" r="1.2"></circle><circle cx="240" cy="270" r="1.8"></circle><circle cx="330" cy="210" r="1.3"></circle><circle cx="420" cy="260" r="1.7"></circle><circle cx="510" cy="180" r="1.2"></circle><circle cx="560" cy="290" r="1.5"></circle><circle cx="110" cy="320" r="1.4"></circle><circle cx="470" cy="330" r="1.4"></circle></g></svg>`;
  const shortDate = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const lg = (l, sh) => `<span class="lg">${l}</span><span class="sh">${sh}</span>`;
  // RAY 21 Dec: the wager button lives with the boards. With a wager on this week it sits at the foot of the wager league card,
  // otherwise just above the heat ladder. The node is kept and moved, so doom-wager.js keeps drawing into it.
  let wgEl = null;
  const drawBoards = () => {
    const el = $('dm-boards');
    wgEl = wgEl || $('dm-wager');
    if (wgEl) { el.before(wgEl); wgEl.classList.remove('dm-wg-in'); }
    if (!board) { el.innerHTML = B.leader ? '<p class="dm-empty">Scoreboard not switched on yet: run supabase/doom-scores.sql. Runs are not saved until then.</p>' : ''; return; }
    const wk = board.weekly || [];
    const heatCard = () => {
      const heat = yearBoard.heat || [];
      return `<div class="dm-card dm-heatcard"><div class="dm-fire" aria-hidden="true">${FIRE}</div><h3 class="dm-ttl">The heat ladder</h3>
        <div class="dm-heat">${BANDS.map((b, bi) => {
          const mem = heat.filter(x => Number(x.kills) >= b.lo && Number(x.kills) <= b.hi);
          if (!mem.length) return '';
          const next = BANDS[bi + 1] ? BANDS[bi + 1].r : b.r;
          return `<div class="dm-band"><div class="dm-rail" aria-hidden="true" style="background:linear-gradient(180deg,${b.r},${next});box-shadow:0 0 10px ${b.g}"></div>
            <div class="dm-bandbody"><div class="dm-bandhead"><b style="color:${b.c};text-shadow:0 0 8px ${b.g}">${b.name}</b><span>${b.lo === 0 ? '0 kills' : b.hi >= 9999 ? b.lo + ' kills or more' : b.lo + ' to ' + b.hi + ' kills'} · ${mem.length} ${mem.length === 1 ? 'player' : 'players'}</span></div>
            <div class="dm-chips">${mem.map(x => `<div class="dm-chip" style="--bc:${b.c};--bg:${b.g}"><span aria-hidden="true">${FY.faceRing(x, 34)}</span><span class="dm-cn">${esc(x.nickname)}${x.member_id === B.me.id ? ' (you)' : ''}</span><b style="color:${b.c}">${Number(x.kills)}</b></div>`).join('')}</div></div></div>`;
        }).join('')}</div></div>`;
    };
    let h = '';
    if (wagerNow) {
      h += '<div class="dm-lbrow dm-one">';
      const ids = new Set((wagerNow.players || []).map(x => x.id)), wrows = wk.filter(r => ids.has(r.member_id)).map((r, i) => Object.assign({}, r, { pos: i + 1 })), np = (wagerNow.players || []).length;
      // RAY 23 Dec: everyone in the wager is listed as soon as they are in. No run yet = "Not played yet", under the ranked rows.
      const played = new Set(wrows.map(r => r.member_id)), idle = (wagerNow.players || []).filter(x => !played.has(x.id)).map(x => Object.assign({}, x, { member_id: x.id, pos: 0 }));
      h += `
      <div class="dm-card dm-wgcard"><h2 class="dm-ttl">${lg('Week ' + wkNo() + '<span class="dm-lc">\'s</span> current wager league', 'Wk ' + wkNo() + ' wager league')}</h2>
        <p class="dm-wgline">${np} ${np === 1 ? 'player' : 'players'} · ${Number(wagerNow.stake)} IOU ${Number(wagerNow.stake) === 1 ? 'token' : 'tokens'} each · pot ${Number(wagerNow.pot)}</p>
        ${wrows.length + idle.length ? `<table class="dm-wk"><thead><tr><th scope="col">${lg('Pos', '#')}</th><th scope="col">${lg('Player', 'Who')}</th><th scope="col">${lg('Tokens bet', 'Bet')}</th><th scope="col">${lg('Kills', 'K')}</th><th scope="col">${lg('Health', 'HP')}</th><th scope="col">${lg('Time', 'T')}</th></tr></thead><tbody>
        ${wrows.map(r => `<tr${r.member_id === B.me.id ? ' class="me"' : ''}><td class="pos">${Number(r.pos)}</td><th scope="row">${who(r)}</th><td class="dm-stake">${Number(wagerNow.stake)} ${lg(Number(wagerNow.stake) === 1 ? 'token' : 'tokens', 'tk')}</td><td><b>${Number(r.score)}</b><small>${esc(ENDED[r.ended] || '')}</small></td><td>${Number(r.health) || 0}%</td><td>${mmss(r.secs)}</td></tr>`).join('')}
        ${idle.map(r => `<tr${r.member_id === B.me.id ? ' class="me"' : ''}><td class="pos">–</td><th scope="row">${who(r)}</th><td class="dm-stake">${Number(wagerNow.stake)} ${lg(Number(wagerNow.stake) === 1 ? 'token' : 'tokens', 'tk')}</td><td colspan="3" style="font-size:var(--fs-xs);opacity:.8;white-space:nowrap">Not played yet</td></tr>`).join('')}
        </tbody></table>` : '<p class="dm-empty">Nobody is in this wager yet.</p>'}
        <div id="dm-wager-slot"></div></div></div>`;
    }
    // RAY 21 Dec: the wager board goes above the heat ladder
    if (yearBoard) h += heatCard();
    else if (B.leader) h += '<p class="dm-empty">The last-12-months board and the heat ladder are not switched on yet: run supabase/wall-of-doom.sql.</p>';
    el.innerHTML = h;
    const slot = $('dm-wager-slot');
    if (slot && wgEl) { slot.replaceWith(wgEl); wgEl.classList.add('dm-wg-in'); }
  };
  const drawWeek = () => {
    const mins = Math.round(week.limit_secs / 60);
    const chip = (k, v) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`;
    $('dm-week').innerHTML = chip("This week's map", mapName(week)) + chip('Wins by', 'Most kills') + chip('Time limit', mins + (mins === 1 ? ' minute' : ' minutes'))
      + (week.ends_at ? chip('Changes', new Date(week.ends_at).toLocaleDateString('en-GB', { weekday: 'long' })) : '');
  };
  // Under the picture: Goal, Score and Good to know in one module. fy.doom_map.briefing can hold this week's own text (plain; a blank line starts a
  // new paragraph); without it, the standard rules.
  const drawBrief = () => {
    const mins = Math.round(week.limit_secs / 60), custom = (week.briefing || '').trim();
    if (custom) {
      const paras = custom.split(/\n\s*\n/).map(t => t.trim()).filter(Boolean);
      $('dm-goal').innerHTML = paras.map((t, i) => `<p>${i === 0 ? '<b>Goal:</b> ' : ''}${esc(t)}</p>`).join('');
      return;
    }
    $('dm-goal').innerHTML = `<p><b>Goal:</b> kill as many monsters as you can before you die or the ${mins}-minute clock runs out.</p>`;   // RAY 21 Dec: Score and Good to know removed, Goal at double size
  };
  // Back to the PLAY NOW screen for another go (the engine stays loaded behind it).
  const showBrief = () => {
    $('dm-result').hidden = true;
    $('dm-cover').hidden = false;
    const go = $('dm-go'); go.disabled = false;
    go.focus();
  };
  const load = async () => {
    const d = await FY.rpc('doom_board');
    if (!d || !d.week || !d.week.map) throw new Error('no board');
    board = d; week = d.week;
    // The weekly board belongs to the week's wager (RAY, 21 Dec): it shows only while a wager is live for this week, and lists its players.
    try { const st = await FY.rpc('doom_wager'); const cur = st && st.current_week, now = Date.now();
      wagerNow = (st && Array.isArray(st.wagers) ? st.wagers : []).find(w => w.week_start === cur) || null;   // any open wager for this week: an admin can add players until the week ends
    } catch (e) { wagerNow = null; }
    try { yearBoard = await FY.rpc('doom_year_board'); } catch (e) { yearBoard = null; }   // the 12-month board and heat ladder (supabase/wall-of-doom.sql); the page works without it
  };
  // Finished weeks go to the league table (supabase/doom-league.sql). Once per visit; the page works without it.
  try { await FY.rpc('post_doom_weeks'); } catch (e) { console.info('Doom league posting not available:', e.message); }
  try { await load(); } catch (e) { console.info('Doom board not available:', e.message); board = null; }
  drawWeek(); drawBrief(); drawBoards();
  $('dm-go').disabled = false;
  // Live: the board refreshes after each of your runs and every 30 seconds while the page is open.
  setInterval(async () => {
    if (document.visibilityState !== 'visible' || !board) return;
    const before = week.no;
    try { await load(); drawBoards(); if (week.no !== before) { drawWeek(); drawBrief(); } } catch (e) { /* keep the last board */ }
  }, 30000);

  // ---- Runs --------------------------------------------------------------------
  let cur = null, lastMap = '', runOpen = false;
  const isWeek = () => !!cur && cur.skill === week.skill && cur.episode === week.episode && cur.map === week.map && lastMap.indexOf(code(week)) === 0;
  document.addEventListener('G_InitNew', e => { cur = e.detail; });
  document.addEventListener('G_DoLoadLevel', e => { lastMap = e.detail.mapname || ''; });

  // The score is the kills. (fy.record_doom_run works it out again on the server, so this is for show.)
  const score = d => d.killcount;
  const snapshot = () => {
    const f = M._FY_Stat;
    return { killcount: f(0), itemcount: f(1), secretcount: f(2), leveltime: f(3) / 35, maxkills: f(4), maxitems: f(5), maxsecret: f(6), health: Math.max(0, f(8)) };
  };

  const closeRun = async (ended, d) => {
    runOpen = false;
    aim.release();
    d.health = ended === 'death' ? 0 : Math.max(0, Math.min(200, Number(d.health != null ? d.health : M._FY_Stat(8)) || 0));   // read now: the engine moves on after this
    const sc = score(d);
    const title = ended === 'finish' ? 'YOU REACHED THE EXIT' : ended === 'death' ? 'YOU DIED' : "TIME'S UP";
    const box = $('dm-result');
    box.className = 'dm-result' + (ended === 'finish' ? '' : ' over');
    box.innerHTML = `<div class="dm-rbox">
      <h2 class="dm-rt" id="dm-rt">${esc(title)}</h2>
      <p class="dm-rstat">${sc} kill${sc === 1 ? '' : 's'} · ${d.health}% health · ${mmss(d.leveltime)}</p>
      <button type="button" class="dm-again" id="dm-again" aria-label="Play again"><svg viewBox="0 0 24 24" width="58" height="58" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v5h5"/></svg></button>
      <div class="dm-againlb">PLAY AGAIN</div>
      <button type="button" class="dm-toboard" id="dm-toboard">BACK TO THE BOARD</button>
      <p class="dm-save" id="dm-save">${board ? 'Saving…' : 'Not saved: the scoreboard is not switched on yet.'}</p></div>`;
    box.hidden = false;
    const shownAt = Date.now();   // a hand still mashing fire must not hit Play again by accident
    $('dm-toboard').addEventListener('click', () => {
      const go = () => { const h = $('dm-lb-h'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().then(go, go); else go();
    });
    $('dm-again').addEventListener('click', () => { if (Date.now() - shownAt > 700) showBrief(); });
    if (!board) return;
    try {
      await FY.rpc('record_doom_run', {
        p_episode: week.episode, p_map: week.map, p_skill: week.skill, p_ended: ended, p_secs: Math.round(d.leveltime * 100) / 100,
        p_kills: d.killcount, p_max_kills: d.maxkills, p_items: d.itemcount, p_max_items: d.maxitems,
        p_secrets: d.secretcount, p_max_secrets: d.maxsecret, p_score: sc, p_health: d.health });
      const best = board.mine && board.mine.best;
      $('dm-save').textContent = best == null || sc > best ? 'Saved. Your best this week.' : 'Saved. Your best this week is still ' + best + '.';
    } catch (e) {
      $('dm-save').textContent = /^previewing/.test(e.message) ? 'Previewing another member, so nothing saves.' : 'Not saved: ' + e.message;
      return;
    }
    try { await load(); drawBoards(); } catch (e) { FY.toast('Saved, but the board did not refresh. Reload the page.'); }
  };

  document.addEventListener('G_DoCompleted', e => {
    if (!runOpen) return;
    closeRun('finish', e.detail);
  });

  // Once a second: the live line, and the run closes on death or at the time limit.
  setInterval(() => {
    const live = $('dm-live');
    if (!gameOn || !M || !M._FY_Stat || M._FY_Stat(7) !== 1) { live.textContent = ''; return; }
    const d = snapshot(), dead = M._FY_Stat(9) === 1;
    if (!runOpen && !dead && d.leveltime < 2) {
      if (isWeek()) { runOpen = true; $('dm-result').hidden = true; }
    }
    if (runOpen) {
      live.textContent = `Run ${mmss(d.leveltime)} of ${mmss(week.limit_secs)} · kills ${d.killcount}/${d.maxkills}`;
      if (dead) closeRun('death', d);
      else if (d.leveltime >= week.limit_secs) { closeRun('time', d); M._FY_EndRun(); }
    } else if (!isWeek()) {
      live.textContent = `Not scored: this week is ${mapName(week)} on ${SKILLS[week.skill]}. Press Play again to go back to it.`;
    } else {
      live.textContent = 'Run over. Press Play again, or die and press E, for a new run.';
    }
  }, 1000);

  // The countdown over the picture: big, on phones too. It only shows while a run is open and the briefing is closed.
  setInterval(() => {
    aim.hint();
    const el = $('dm-clock');
    if (!gameOn || !M || !M._FY_Stat || !runOpen || M._FY_Stat(7) !== 1 || !$('dm-cover').hidden) { el.hidden = true; return; }
    const left = Math.max(0, Math.ceil(week.limit_secs - M._FY_Stat(3) / 35));
    $('dm-clock-t').textContent = mmss(left);
    $('dm-clock-k').textContent = 'KILLS ' + M._FY_Stat(0) + ' / ' + M._FY_Stat(4);
    el.classList.toggle('low', left <= 60);
    el.classList.toggle('last', left <= 10);
    el.hidden = false;
  }, 250);

  // Straight into this week's map at this week's skill, skipping the game's own menus.
  function newGame() {
    if (!M) return;
    $('dm-result').hidden = true;
    M._G_InitNew(week.skill, week.episode, week.map);
    gameOn = true;
    $('canvas').focus();
    aim.grab();
    try { const ac = M.SDL2 && M.SDL2.audioContext; if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); } catch (e) {}   // sound without waiting for a key press
    aim.hint();
    if (touch && touch.isOn()) $('dm-stage').scrollIntoView({ block: 'start' });
  }

  const fetchWithProgress = async (url, label, onPct) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(label + ' failed to download (' + res.status + ')');
    const total = +res.headers.get('Content-Length') || 0;
    const reader = res.body.getReader(), chunks = []; let got = 0;
    for (;;) {
      let timer; const stall = new Promise((_, no) => { timer = setTimeout(() => no(new Error(label + ': the download stopped for 30 seconds')), 30000); });
      let r; try { r = await Promise.race([reader.read(), stall]); } catch (e) { try { reader.cancel(); } catch (x) {} throw e; } finally { clearTimeout(timer); }
      if (r.done) break;
      chunks.push(r.value); got += r.value.length;
      if (onPct) onPct(total ? Math.min(99, Math.round(got / total * 100)) : null, got);
    }
    const out = new Uint8Array(got); let off = 0;
    chunks.forEach(c => { out.set(c, off); off += c.length; });
    return out;
  };
  // The levels file is 29 MB and the host sends it uncompressed, which made the first start slow (RAY, 23 Dec). So: a gzipped copy
  // (10 MB) is fetched and unpacked in the browser, with the plain file as the fallback, and the download starts quietly as soon
  // as the page is up, so by the time PLAY NOW is clicked it is usually done. One download is shared by the early start and the click.
  let wadJob = null, wadPct = 0, onWadPct = null; const wadInfo = {};
  const getWad = () => wadJob || (wadJob = (async () => {
    const pct = p => { if (p != null) wadPct = p; if (onWadPct) onWadPct(wadPct); };
    wadInfo.started = performance.now();
    if (window.DecompressionStream) {
      try {
        const gz = await fetchWithProgress(ENGINE + 'freedoom1.wad.gz?v=20261223a', 'The levels', pct);
        wadInfo.downloaded = performance.now(); wadInfo.bytes = gz.length; wadInfo.kind = 'compressed';
        const out = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        wadInfo.unpacked = performance.now();
        if (out.length < 20e6) throw new Error('unpacked file too small (' + out.length + ')');
        return out;
      } catch (e) { console.info('Compressed levels not used:', e.message); wadInfo.gzError = e.message; wadPct = 0; }
    }
    const raw = await fetchWithProgress(ENGINE + 'freedoom1.wad', 'The levels', pct);
    wadInfo.downloaded = wadInfo.unpacked = performance.now(); wadInfo.bytes = raw.length; wadInfo.kind = 'plain';
    return raw;
  })().catch(e => { wadJob = null; wadPct = 0; throw e; }));
  const early = () => { if (!M && !(navigator.connection && navigator.connection.saveData)) { wadInfo.early = true; getWad().catch(() => {}); } };
  setTimeout(early, 1500);
  // PLAY NOW shows that it is working from the moment it is clicked: a spinner in place of the triangle and the percentage loaded.
  const goLoading = on => {
    const go = $('dm-go'), t = $('dm-go-txt');
    go.classList.toggle('loading', !!on); go.setAttribute('aria-busy', on ? 'true' : 'false');
    onWadPct = on ? p => { t.textContent = 'Loading ' + p + '%'; } : null;
    t.textContent = on ? 'Loading ' + wadPct + '%' : 'Play now';
  };
  const goStage = txt => { onWadPct = null; $('dm-go-txt').textContent = txt; };
  const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what + ' took longer than ' + ms / 1000 + ' seconds')), ms))]);
  const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));   // let the screen catch up before a long step
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('the game engine did not load')); document.head.appendChild(s); });

  $('dm-go').addEventListener('click', async function () {
    if (M) { aim.grab(); $('dm-cover').hidden = true; newGame(); return; }   // engine already loaded: GO on a later briefing
    this.disabled = true;   // further clicks do nothing while it loads
    T.t0 = 0; T.rows = []; step('PLAY NOW clicked', wadInfo.early ? 'early download ' + (wadInfo.unpacked ? 'already finished' : 'at ' + wadPct + '%') : 'no early download');
    goLoading(true); status('');
    let at = 'loading the engine script';
    try {
      const wadP = getWad(); wadP.catch(() => {});
      if (!window.Module) await withTimeout(loadScript(ENGINE + 'doom.js?v=20261217l'), 60000, 'Loading the engine script');
      step('engine script loaded');
      at = 'preparing the engine';
      const mod = await withTimeout(window.Module({ canvas: $('canvas'), locateFile: p => ENGINE + p, print() {}, printErr(t) { console.warn(t); } }), 90000, 'Preparing the engine');
      step('engine ready');
      at = 'downloading the levels';
      const wad = await wadP;
      step('levels ready', wadInfo.kind + ' ' + (wadInfo.bytes / 1048576).toFixed(1) + ' MB, download ' + ((wadInfo.downloaded - wadInfo.started) / 1000).toFixed(1) + ' s, unpack ' + ((wadInfo.unpacked - wadInfo.downloaded) / 1000).toFixed(1) + ' s' + (wadInfo.gzError ? ', compressed copy failed: ' + wadInfo.gzError : ''));
      at = 'starting the engine';
      goStage('Starting…'); await paint();
      M = mod; window.M = M;
      applySound();
      M.FS.writeFile('/freedoom1.wad', wad);
      step('levels handed to the engine');
      M._start();
      step('engine started');
      // The engine needs a moment to reach its title screen before a new game can start.
      at = 'starting the level';
      await new Promise(r => setTimeout(r, 1200));
      newGame();
      step('level asked for');
      // The loading state stays until the level is really on screen (or 20 seconds pass), so there is no blank wait.
      const began = performance.now();
      await new Promise(done => { const iv = setInterval(() => {
        let inLevel = false; try { inLevel = M._FY_Stat(7) === 1 && M._FY_Stat(4) > 0 && M._FY_Stat(3) > 0; } catch (e) {}
        if (inLevel || performance.now() - began > 20000) { clearInterval(iv); step(inLevel ? 'IN THE LEVEL' : 'level not seen after 20 s, showing the game anyway'); done(); }
      }, 100); });
      $('dm-cover').hidden = true;
      goLoading(false);
      this.disabled = false;
      $('canvas').focus();
      aim.hint();
      setTimeout(() => step('mouse ' + (document.pointerLockElement === $('canvas') ? 'captured' : 'NOT captured (click the game once)') + ', sound ' + ((M.SDL2 && M.SDL2.audioContext && M.SDL2.audioContext.state) || 'unknown')), 600);
    } catch (err) {
      aim.release(); goLoading(false);
      step('FAILED while ' + at, err.message);
      status('The game did not load (' + at + '). Check your connection, then press PLAY NOW to try again. (' + err.message + ')');
      this.disabled = false;
    }
  });
})();
