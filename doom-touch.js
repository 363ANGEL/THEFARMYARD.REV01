/* Doom room touch controls (16 Dec). Phones and tablets only: shown when the main pointer is a finger
   ((pointer: coarse)) or a screen under 860 px, or with ?touch=1 on the page address for testing (?touch=0 turns it off). A keyboard and mouse never see it.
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
  // Weapon pictures for the buttons. 1 and 3 to 7 are the Freedoom sprites (BSD 3-clause, see arcade/doom/FREEDOOM.COPYING.txt),
  // cut out of freedoom1.wad; 2 (pistol) is drawn by hand. No id Software artwork.
  const PICS = {
      "1": "data:image/png;base64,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",
      "3": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACYAAAANCAYAAADFVhxbAAACGklEQVR42s2VMYrjMBSGPwcXKlQIoiJgFwFPGUgTSG6QNgfIAfYCe6cpU84B0gSmCbhIIIEUY3DhgAsVrzB4i420dmZndmHCsmpkoeenT///nh3xn4zlctk2TYNzDhEh7m5Op9NWKcVoNEJEUEohIgDUdQ2AMSasRYT9fh89Aqwsy3Cec47oHur+YD+cc2ite8mUUsRxjHMOay1a6zD7+L+Z8zxnsVhgrUUpxeVyYQAwn8/b0WjUo59MJqzXa1arFbPZLMB5oK6azjmqqsI5x2azoaoqXl+eMcbw+vJMmqZsNpuwbpomxB0OB0SEPM/J85ztdsvpdPqpmFera19VVQCICMaYsKe1RikVVPXxx+ORLMuw1gIEdX+nUlmWYe2tA4jjOFw8WJkkSXt/sAfzwd0hIiFp1/KPxvV67a2Hw2EoG5/rFhcBv4q/KIooy7LW03uLzuezr8F3sE3TBEXjOKZpmt7Nuxe6V72rZl3XGGNCg/XAfKBvgLIsWby98Q34foPsHuihlFLUdc31emU4HH46J0mC1jqAdUW45QgOhocsy1prbYDyL3mZb1Z89dPQJkmCiJCmaSiDoije5Y19fT09PaGUClDWWna7XeT3HwAFEIlIq5TyZfJhzjjLsh5UVVXUdd17qSiKf/4nGIgIp9OJsiwxxqC17nkNPEqt0AzW2j928qAoish/t7yNN+vaR0N1u3Q8Hn8a9wP7YYC3m8G4ewAAAABJRU5ErkJggg==",
      "4": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADIAAAAZCAYAAABzVH1EAAAEcUlEQVR42tWXP2jbWBzHPz4yCOJB0DcE/IYH9aAhYA2CdPCQIYPBGTxouCHDDRkC7XBjh0JbyNChYwsdDFk7ZPCQgIcedDCkgwcZMnjwoOEJfPAGFSTQTbrB1bskjn3c9ZJrfiC+4n3Fe/rq91dwD9bdaZTdnUZ5l2f8dB8idCFA+LQam+WDFaJ1ipSSMAyZpQ/YI5Mkr6VpShzH5Hlee7BCALIsYzwe86Bz5L5sratbrVZZr9cBcF2X6r76ygBKKUajEcYYhBC3YmVCCCaTyZ2E18Y6Aa7r4rounucxn88BKIoCgHq9juM4BEFAFEUA/CymePtbQMr0i2Hk+ABWlJSSyWSyusJ1u2UQBLx+/br2T/ml0Go0GlaEUgrXdZnP5wRBQBzHHBwcMJ/POTg4IAgCxuMxrusC0Hvexttt4u02GTl7aK35+FZY4Uopnj59Wp6cnJQXFxdlq9W6hkEQoJTi5cuX5cnJyd/yFxcX9rqmrNXYLKV00YWg3W4zGo2o1+vEcYzv+3w4P+eo27UIEEURvV6POI45OzsCYH//A1prougYAN9/QbvdRgjBYDBASglgP0SFYRjieR5HR0dIKVfyx8fHKKVuDy0rQqcYsCJc10UIgdaaPlzDKu6FEMRxfKuIwYtnwGKPTqdDv9+3h6dpSpZlFj3PQyll82oVH0WRPX9JiOM4FiUFxbeEzrIMKSVRFDFotTDGWKxMKcV4PMb3X2CM4ZlneLMXAvDReEgp2d7eRghhc2ZxM1sUDgMGl+l0avc0xixyi3SJT9OUJElqS0Jajc1SCAetUxzHoSgKTGFslZFSlgBSSowxFn3fJ4oi+v2+9ci7XzaALQBenbn2pT9//oyUEt/3CYJg4a3BgF6vx2Aw4LDX4/T0lDAM7TML/nCJ393dJQiCcknIVW8s4qWJAFsqtdYIIQiCAK01YRhewyr8nEzz5uNii6Iur3ktjmOGwyFKKZRSeJ7HeDym0+lYHAwGDIdDqqSWUq7lPc/7q49czQ3rDVySJKm1Wq3yaih0Oh2Gw+ESKqVsQYii6FasYvpqKb6ZzIWOQHhMp1PrlVV8FaZWyM7jR6UQDsYUFEXBLOXWmajRaJSegKmBm1g1vsPDw2vhchXPTt/hbjj8NklWNsRGo1Gua5rr+I3LecH2t0a3bjpN0xQjmqTpbAkrvpqnbkOtM+Z1Z213TpKkliTJv+I38jyvXc6xibNqQs3zvDabzcpms4mU0vYCgNlsRp7ntUJHpTEgMNzE37/+UeNrcrdDY57ntepa93Ce5zUn00RRxKF/ydtfC6SUVrxBLDx3C/6vQ+Mq23n8qCzqcjFbPdniU7rP+/fva91ut2wXnxg5exz6lwCW+yGFVGKE94R28QmAkbPH+fl5rdvtlmb6hYqr1u9ayHf/j3hPtug9bxOGoV3rqcxyN2eiH84jV0PMybRtgk6mubl2V/8g/5lHLueFffGeyni1n1LlDoAunHsR8d0eAdjc3Cy3txx0segR0imsiJuD3V3an5WK8Wti7kadAAAAAElFTkSuQmCC",
      "5": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADsAAAAUCAYAAAAz30VQAAAD+klEQVR42t1XLWzjSBT+IkXaSDYwMIjkAQMMDCrVYKRGakCkHLCUqxRQsKCwsKAg5FjAnpYEhFQqKChcEBCprRRwJxWkUsEAVwowMMhJLhswIJZyyAe6M+dk4/y020p3j8zEM54333vf955TwgfY4eFhRimFZVn62Xg8BiEEd3d3JXyQlT8K6P39PWzbhmmaAABCCE79Ce7ugP8F2CKgAHDqT+A1XOD3v94VYKvVygCAMfZ+YB3H0UABQAgBIYRejx4FurfWTwXFGEMQBACA0WgEzrmWzruAdRwnAwDbtgEA7XZ7YZ0xpueVLx18bX7KAOC3P/8uvRbgaDSCGhXQIAgWfDHGUFLOEu904+HT6XRjQXEcJ1umbJH9WuHwalWc9AUajQYopXpNBWuVxXEMKSWurq7AOcfR0RFubm5+GDnnGjBjDGWvVkX31sJ5LgpFxhhDkiRZEZDZbAYhBEzThO/7uL6+Xnte5/wFqOu6oJQuZGKdUUoxGAw0mIODg5Uj53whaOXurQVCCDzP2+gkiiKYprnQQlaZ7/vaieu6iON45b7urYVGYw9JkmA8HuPk5ESD2YZlnHNwztHv93F5efnDuHxWqdVqZaf+BL17stHBbDYrvLgy13XRbrdBKUW/34dpmgjDEK7rFlLS9319PiEElNK1NAYAzrkueLZtQwixclRsCYIA5d75HIALK6ysPFRKqekppUSapms1SwjJVEUEAMuytB6n0ynq8z/g1aq4CvdAKQUhZCGY8yRElIRb0VmJaZ4kMFeMYZgsdIDS1+an7JvwFpzuCjBv+/v7Wb1eh23b4Jzj+PgYZ2dnOrPKT5Ik+h3FhMFggDAM39wRpJSwLAtSStTcF8lV9xoofxMe4jjW1TMP0rIs1Go1AMgArNV1FEWIokjrSenF8zx0Oh2973N9DO+Xc3S7HEEQ6Dah9odhqHU2nU43zh8eHooSkQFA9D2xYjJByTCMbK9awdwkGmSegq+JqNIbIQSMMfR6vY2Zzesw/2GgNJdvI/n5xcXFWtYZhpFpGud/bENX1UcB4OnpqZSnryoMy4AUaM65/kzs9Cv6WR54vmCFYagDrgK5PH9+ft5aYjt9tRiGkakMCSEWHCmtDodDnVkhBDwbeIzl2mqsdBWJ4ss3m83M8zwMh8OdAL76j0Ce1lJKnc28ZqWUWgqWZUHAhuvaIIQgSV6q45knkC+K/9ZLUcgmIcSbgO4E1jCMLJ+xNE1LcRxncRzryqeeLxcJtaaC8OWxDCDWPTtPz1Wm/Bat/3Sw6kL5SytgaZoqDS+88309S9O0pPasq5yraob6Y7EikO8HVgHcte9us3fdHlX03prV/4Q5jpPlO8Zb7B9PcFd2z14u7wAAAABJRU5ErkJggg==",
      "6": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADMAAAAQCAYAAAC7mUeyAAAD/0lEQVR42s2VsWscRxTGf2sOdootrphi4RZyoANvIdAVAqtQEaFGhQIq0tmFSoFcpPPfcLWi0jjFFSmuS4yuiJAKFSlUrGCLLSRYwwouMIIpppiFg00hz3jvbClOcBI/OG5mZ2fnfe993zcBXzC2t7cbIQRxHCOEIIoipJQopRiNRgH/cnzRA3q9XtOeCyEAPKh+v8/r16//0ZnPnz9vtNYURcHGxgZaa7IsI01TTk9Pg88A80tzeDjl+HiHo6OS1dVVptMpo9H3HB7+xPHxDvBdAHB0dNREUYQxhqqqGI0iYJ9Xr35ESslkMmF3d9ePrbWkacpwOKQoCq6vr0mShM3NTYqiQClFWZasr68zHo85ODggSRKstSilUEphjMFai9aat2/fBsFjlDk9/Zazs022ti6A/fcrMwDOzgxbWxc8fTrGGMPe3h7WWmaz+3Vrre9OHMdcXl4ihGAwGDCZTEiSBAApJVmWPThP0xSlFIPBwFNWa41SCikl1lqMMUgpP3Tm5OSkmU6nnJ+fc3V1FTx79qxRSlFVFVJKpJQLYN3HAIwx7OzsUJYlwuT01TuyeBullNeOUsonmwjD3u4OeX7Jr9PfieMuP7x8SZZd8PPknDjusv/iBZeXGb+dX6Do+hzaQF1uxhhubm7uO/PmzZsmyzLyPEcpRT+aE8eSjd19yrJEa40x5j5ZIXzVjTFeE2maUpYlG3mOjt5Rym+IM81Fvw9AURS+EJupK4JlZizDQR9jtJ/HkSCKhJ93opgoinwR23QTQlBVFXVdBx2ANhApJbMyYzabIZIMYwyz2cy3s81VF+7jAOeDAd05DEvI1weg5r4jvqtIkiShH8eQ5xgRIbp9P4+i6N48rKX7Xh+uaLe3t74bDlhd1wFAp9frNXmeY4zx1Yu7HeadLuPx+CNncrR5LOJMk68PKE0HmPsKOv4rpSiKgqqq/Jq1diFJZyauA0mSYIwhDEPPCAcwDMOmrusg6PV6TZIkKKX8xrqugzAMF2xWSumBVFWFEMILEmA4HPrutQ2gvR5FkXcqay3dbnfBKLTWftzuvBO4K6hbm3cUnfkHEwjCMGyGwyFVVXF7e/tJdwvDsEmSxAtOCMHNzU0QhmHjHOVT94s7xAFxhrIcxhjf7eXxckGXw51R13UQuESttQ+CWVlZ8XeI1pq7u7vAXZJSygVxL0fbedrUcMk6vj9URGCBKd0Y9L37+7HXjEMnhPDcW75vnOjbQFylHC0fSsaBaL9T1/Vn3fpLewKAP959WG+PAZ602yWlpK2Vx4C09z2WjPvxH8STuq4DJ1L376Isy4+euVhbW/NAv5YIPsXP9jMnOmet1lqKolgQ3lcH5q9E+HeE+3/Fn3dkxzU3bDsLAAAAAElFTkSuQmCC",
      "7": "data:image/png;base64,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",
      "2": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAcCAYAAAAnbDzKAAAArUlEQVR42mNgGAUDCxhhDAkJuf9DwcEvXjxiROYzDbsYqGvqG5QObaorwio+5GOABV3g0oVzg9rBZhYODAwMDAynThwYpjHw7NkTrAphPkYPAWL51AIwc4dvHhitB0Zr4pEaA+gAFiMdYSoMDAwMDDcevMFr0IJTH6gSoqSC0VKIUMjCYhI9pKmV54Z8DIx6YNjmAfQ0Tqt6ZjQGqF2uj2biUQ8MtrbQaB6gMQAAKD9A+5StMF4AAAAASUVORK5CYII="
  };

  // The pad is chosen by the device, not by the window: a touch screen as the main pointer (phones, tablets), or a screen smaller than the site's
  // desktop width (860 px, longest side). A narrow browser window on a computer keeps the keys and the mouse, a touch laptop too. ?touch=1 / ?touch=0 force it.
  const smallScreen = () => { const m = Math.max(window.screen ? screen.width : 0, window.screen ? screen.height : 0); return m > 0 && m < 860; };
  const wantsTouch = () => {
    if (/[?&]touch=0\b/.test(location.search)) return false;
    return /[?&]touch=1\b/.test(location.search) || (window.matchMedia && matchMedia('(pointer: coarse)').matches) || smallScreen();
  };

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
      <div class="dm-t-weapons">${WEAPONS.map(([n, name]) => `<button type="button" class="dm-t-btn dm-t-wpn" data-w="${n}" aria-label="${name}"><span class="n" aria-hidden="true">${n}</span><img src="${PICS[n]}" alt="" draggable="false"></button>`).join('')}</div>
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
    window.addEventListener('resize', sync); window.addEventListener('orientationchange', sync);
    if (window.matchMedia) { const mq = matchMedia('(pointer: coarse)'); (mq.addEventListener ? mq.addEventListener('change', sync) : mq.addListener(sync)); }
    return { sync, releaseAll, isOn: () => !layer.hidden };
  }

  window.FYDoomTouch = { mount, wantsTouch };
})();
