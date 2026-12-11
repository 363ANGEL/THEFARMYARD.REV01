/* Worms (RAY, 10-11 Dec). Nobody installs Worms: this room gets the crew onto Hedgewars, the free
   open-source game in the same format, and into one online game together. Built as variation 11
   (P13.062 REV.03): Hank Poster 02 runs full width and fades into the page; the two downloads are
   neon parachutes falling out of the poster's foot; the how-to is a row of round cards. The
   carousel never moves on its own. No database reads beyond Barn.open. */
(async function () {
  const B = await Barn.open('worms'); if (!B) return;
  const { main } = B;
  const esc = FY.esc;

  const steps = [
    { i: 'ph-download-simple', t: 'Download it', p: 'Pick your button above. It is free, with no account and nothing to buy.', os: [['Windows', 'the installer saves to Downloads'], ['iPhone and iPad', 'tap Get on the App Store']] },
    { i: 'ph-package', t: 'Install it', p: 'Open the file and click through the installer. On iPhone it installs itself.', os: [] },
    { i: 'ph-users-three', t: 'Make your team', p: 'Name your team and your hedgehogs. Give them a hat. This is the important bit.', os: [] },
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
      <p class="wm-intro">Hedgewars is the same game as Worms, with hedgehogs. Free, no account, nothing to buy.</p>
      <section class="wm-how" aria-labelledby="wm-how-h">
        <div class="wm-head"><h2 id="wm-how-h">How the night runs</h2>
          <div class="wm-arrows"><button type="button" class="wm-ring" data-dir="-1" aria-label="Previous step"><i class="ph ph-caret-left" aria-hidden="true"></i></button><button type="button" class="wm-ring" data-dir="1" aria-label="Next step"><i class="ph ph-caret-right" aria-hidden="true"></i></button></div></div>
        <div class="wm-track" id="wm-track" tabindex="0" aria-label="Steps, use the left and right arrow keys">${steps.map(card).join('')}</div>
        <div class="wm-dots">${steps.map((s, n) => `<button type="button" class="wm-dot" data-go="${n}" aria-label="Step ${n + 1}: ${esc(s.t)}" aria-current="${n === 0}"></button>`).join('')}</div>
      </section>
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
})();
