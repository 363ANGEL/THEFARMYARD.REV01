/* Worms (RAY, 10 Dec). Nobody installs Worms: this room gets the crew onto Hedgewars, the free
   open-source game in the same format, and into one online game together. An arcade cabinet:
   Hank Poster 02 as the marquee, the how-to on the screen one step at a time, two arcade buttons
   on the deck. The carousel never moves on its own. No database reads beyond Barn.open. */
(async function () {
  const B = await Barn.open('worms'); if (!B) return;
  const { main } = B;
  const esc = FY.esc;

  const steps = [
    { i: 'ph-download-simple', t: 'Download it', p: 'Pick your button below. It is free, with no account and nothing to buy.', os: [['Windows', 'the installer saves to Downloads'], ['iPhone and iPad', 'tap Get on the App Store']] },
    { i: 'ph-package', t: 'Install it', p: 'Open the file and click through the installer. On iPhone it installs itself.', os: [] },
    { i: 'ph-users-three', t: 'Make your team', p: 'Name your team and your hedgehogs. Give them a hat. This is the important bit.', os: [] },
    { i: 'ph-globe-hemisphere-west', t: 'Go online', p: 'Open the online multiplayer section and pick any nickname. There is no sign-up.', os: [['Windows', 'on the main menu, click the globe, then Official server']] },
    { i: 'ph-flag-banner', t: 'Find FARMYARD', p: 'The host creates a room called FARMYARD. Everyone else finds it in the room list and joins.', os: [['Tip', 'only a few games are open worldwide, so it is easy to spot']] }
  ];

  const card = (s, n) => `<div class="wm-step" role="group" aria-roledescription="step" aria-label="Step ${n + 1} of ${steps.length}: ${esc(s.t)}">
      <i class="ph ${s.i} wm-step-i" aria-hidden="true"></i><h3>${esc(s.t)}</h3><p>${esc(s.p)}</p>
      ${s.os.map(o => `<span class="wm-os"><b>${esc(o[0])}:</b> ${esc(o[1])}</span>`).join('')}</div>`;

  main.innerHTML = `
    <div class="fy-page wm">
      <h1 class="wm-sr">Hedge-wars Arrmagedon</h1>
      <div class="wm-cab">
        <div class="wm-marquee"><img src="assets/worms/header.worms.webp?v=20261210a" width="1600" height="534" decoding="async" alt="Hank the boar charging through explosions with a grenade and a bazooka, under the title Hedge-wars Arrmagedon"></div>
        <section class="wm-screen" aria-label="How to get playing">
          <div class="wm-track" id="wm-track" tabindex="0" aria-label="Steps, use the left and right arrow keys">${steps.map(card).join('')}</div>
        </section>
        <div class="wm-bar">
          <button type="button" class="wm-arrow" data-dir="-1" aria-label="Previous step"><i class="ph ph-caret-left" aria-hidden="true"></i></button>
          <div class="wm-dots">${steps.map((s, n) => `<button type="button" class="wm-dot" data-go="${n}" aria-label="Step ${n + 1}: ${esc(s.t)}" aria-current="${n === 0}"></button>`).join('')}</div>
          <button type="button" class="wm-arrow" data-dir="1" aria-label="Next step"><i class="ph ph-caret-right" aria-hidden="true"></i></button>
        </div>
        <div class="wm-deck">
          <a class="wm-ab" href="https://www.hedgewars.org/download/releases/Hedgewars-1.0.0.exe"><span class="wm-cap"><i class="ph ph-windows-logo" aria-hidden="true"></i></span><b>Windows</b><small>Installer, 1.0.0</small></a>
          <a class="wm-ab wm-t" href="https://apps.apple.com/gb/app/hedgewars/id391234866"><span class="wm-cap"><i class="ph ph-apple-logo" aria-hidden="true"></i></span><b>iPhone · iPad</b><small>App Store</small></a>
          <div class="wm-coin">FREE PLAY</div>
        </div>
      </div>
    </div>`;

  // The carousel: arrows, dots and the arrow keys only. Nothing advances it on a timer.
  const t = document.getElementById('wm-track');
  const dots = [...main.querySelectorAll('.wm-dot')];
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const idx = () => { const w = t.clientWidth; return w ? Math.round(t.scrollLeft / w) : 0; };
  let at = 0;   // the step showing; arrows count from it, so a quick double-click is not read mid-scroll
  const mark = n => { at = n; dots.forEach(b => b.setAttribute('aria-current', String(Number(b.dataset.go) === n))); };
  const go = n => {
    n = Math.max(0, Math.min(steps.length - 1, n));
    mark(n);
    t.scrollTo({ left: t.children[n].offsetLeft - t.children[0].offsetLeft, behavior: still() ? 'auto' : 'smooth' });
  };
  main.querySelectorAll('.wm-arrow').forEach(b => b.addEventListener('click', () => go(at + Number(b.dataset.dir))));
  dots.forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));
  t.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
  });
  // A swipe moves the track by hand; the dots follow once it settles (scrollend where supported).
  const settle = () => mark(idx());
  if ('onscrollend' in t) t.addEventListener('scrollend', settle);
  else { let tm; t.addEventListener('scroll', () => { clearTimeout(tm); tm = setTimeout(settle, 120); }, { passive: true }); }
})();
