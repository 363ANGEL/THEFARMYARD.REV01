/* Doom room touch controls (16 Dec). Phones and tablets only: shown when the main pointer is a finger
   ((pointer: coarse)), or with ?touch=1 on the page address for testing. A keyboard and mouse never see it.
   It adds no engine code: it sends the same key presses the game already listens for.
     left thumb  a floating stick: up/down = W/S (forward/back), left/right = arrow keys (turn)
     FIRE = Q (hold)   USE = E (hold; also starts a fresh run after dying)   1 to 7 = weapons
   Portrait: the pad sits under the picture. Landscape: it floats over the picture's edges.
   Usage: FYDoomTouch.mount(stageElement); the stage holds the canvas and the start cover. */
(function () {
  'use strict';

  const KEYS = {
    up: ['KeyW', 'w', 87], down: ['KeyS', 's', 83], left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39],
    fire: ['KeyQ', 'q', 81], use: ['KeyE', 'e', 69],
  };
  for (let n = 1; n <= 7; n++) KEYS['w' + n] = ['Digit' + n, String(n), 48 + n];

  const WEAPONS = [['1', 'Fist or chainsaw'], ['2', 'Pistol'], ['3', 'Shotgun'], ['4', 'Chaingun'], ['5', 'Rocket launcher'], ['6', 'Plasma gun'], ['7', 'BFG']];

  const wantsTouch = () => /[?&]touch=1\b/.test(location.search) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);

  // The engine listens on the window for real key events; these are the same thing, made by hand.
  const send = (type, id) => {
    const [code, key, keyCode] = KEYS[id];
    document.dispatchEvent(new KeyboardEvent(type, { code, key, keyCode, which: keyCode, bubbles: true, cancelable: true }));
  };

  function mount(stage) {
    if (!stage || stage.querySelector('.dm-touch')) return null;

    const held = new Set();
    const down = id => { if (!held.has(id)) { held.add(id); send('keydown', id); } };
    const up = id => { if (held.has(id)) { held.delete(id); send('keyup', id); } };
    const tap = id => { down(id); setTimeout(() => up(id), 90); };   // long enough for the game to see it (one tic is 29 ms)
    const releaseAll = () => { [...held].forEach(up); };

    const layer = document.createElement('div');
    layer.className = 'dm-touch';
    layer.setAttribute('role', 'group');
    layer.setAttribute('aria-label', 'Touch controls');
    layer.hidden = true;
    layer.innerHTML = `
      <div class="dm-t-weapons">${WEAPONS.map(([n, name]) => `<button type="button" class="dm-t-btn dm-t-wpn" data-w="${n}" aria-label="${name}">${n}</button>`).join('')}</div>
      <div class="dm-t-zone" aria-label="Move and turn: drag"><span class="dm-t-hint" aria-hidden="true">MOVE</span>
        <span class="dm-t-base" aria-hidden="true"><span class="dm-t-knob"></span></span></div>
      <div class="dm-t-acts">
        <button type="button" class="dm-t-btn dm-t-use" data-hold="use" aria-label="Use: open doors, press switches">USE</button>
        <button type="button" class="dm-t-btn dm-t-fire" data-hold="fire" aria-label="Fire">FIRE</button>
      </div>`;
    stage.appendChild(layer);

    // ---- Weapons: tap ----
    layer.querySelectorAll('[data-w]').forEach(b => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('on'); tap('w' + b.dataset.w); });
      const off = () => b.classList.remove('on');
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    });

    // ---- FIRE and USE: held while the finger is down ----
    layer.querySelectorAll('[data-hold]').forEach(b => {
      const id = b.dataset.hold;
      b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) {} b.classList.add('on'); down(id); });
      const off = () => { b.classList.remove('on'); up(id); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    });

    // ---- Stick: floats to wherever the thumb lands in the left zone ----
    const zone = layer.querySelector('.dm-t-zone'), base = layer.querySelector('.dm-t-base'), knob = layer.querySelector('.dm-t-knob');
    const R = 56, ON = 0.35;              // stick radius in px; how far (0..1) it must be pushed before a direction counts
    let pid = null, ox = 0, oy = 0;
    const setDir = (dx, dy) => {
      const n = Math.hypot(dx, dy) || 1, k = Math.min(1, n / R) , vx = dx / n * k, vy = dy / n * k;
      knob.style.transform = `translate(${vx * R}px, ${vy * R}px)`;
      (vy < -ON ? down : up)('up');
      (vy > ON ? down : up)('down');
      (vx < -ON ? down : up)('left');
      (vx > ON ? down : up)('right');
    };
    const stop = () => { pid = null; base.classList.remove('on'); knob.style.transform = ''; ['up', 'down', 'left', 'right'].forEach(up); };
    zone.addEventListener('pointerdown', e => {
      if (pid !== null) return;
      e.preventDefault(); pid = e.pointerId;
      try { zone.setPointerCapture(pid); } catch (_) {}
      const r = zone.getBoundingClientRect();
      ox = e.clientX; oy = e.clientY;
      base.style.left = (ox - r.left) + 'px'; base.style.top = (oy - r.top) + 'px';
      base.classList.add('on'); setDir(0, 0);
    });
    zone.addEventListener('pointermove', e => { if (e.pointerId === pid) setDir(e.clientX - ox, e.clientY - oy); });
    const end = e => { if (e.pointerId === pid) stop(); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);

    // ---- Housekeeping ----
    layer.addEventListener('contextmenu', e => e.preventDefault());
    // While the controls are on, a finger on the picture must not reach the engine (it would read a tap as a mouse click: fire).
    ['touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(t =>
      stage.addEventListener(t, e => { if (!layer.hidden && e.target.tagName === 'CANVAS') { e.stopPropagation(); e.preventDefault(); } }, { capture: true, passive: false }));
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

    const sync = () => {
      const on = wantsTouch();
      layer.hidden = !on;
      stage.classList.toggle('dm-touch-on', on);
      if (!on) releaseAll();
    };
    sync();
    if (window.matchMedia) { const mq = matchMedia('(pointer: coarse)'); (mq.addEventListener ? mq.addEventListener('change', sync) : mq.addListener(sync)); }
    return { sync, releaseAll, isOn: () => !layer.hidden };
  }

  window.FYDoomTouch = { mount, wantsTouch };
})();
