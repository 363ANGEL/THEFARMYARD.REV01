/* Doom (RAY, 15 Dec). One Freedoom map a week, every weapon from the start, one fixed skill. A run ends three
   ways (finish, die, time limit) and every ending is saved with its raw stats. The week's map, skill and limit
   come from fy.doom_board (supabase/doom-scores.sql), worked out from the date, so nothing needs switching.
   Score = 10 a kill + 100 a secret, plus for finishers a bonus bigger than any non-finisher can reach and
   2 a second left on the clock. Worked out here and taken as sent (RAY, 15 Dec: no anti-cheat).
   The engine (arcade/doom/) is WebDOOM with three page hooks: _FY_Stat(n), _FY_EndRun() and all weapons at spawn. */
(async function () {
  const B = await Barn.open('doom'); if (!B) return;
  const { main } = B;
  const esc = FY.esc;
  const ENGINE = 'arcade/doom/';
  const SKILLS = ["I'm too young to die", 'Hey, not too rough', 'Hurt me plenty', 'Ultra-Violence', 'Nightmare'];
  const PTS_KILL = 10, PTS_SECRET = 100, PTS_SECOND = 2;
  // Used only when the database script has not been run: the page still plays, nothing saves.
  const FALLBACK = { episode: 4, map: 3, name: 'Central Computing', skill: 2, limit_secs: 900 };

  let board = null, week = FALLBACK, M = null;

  main.innerHTML = `
    <div class="fy-page dm"><div class="dm-wrap">
      <header class="dm-head">
        <h1>Doom</h1>
        <p class="dm-week" id="dm-week">Loading this week's map…</p>
      </header>
      <div class="dm-stage" id="dm-stage">
        <canvas id="canvas" width="640" height="400" tabindex="0" aria-label="Doom game screen"></canvas>
        <div class="dm-cover" id="dm-cover">
          <div class="dm-brief" id="dm-brief"></div>
          <button type="button" class="dm-btn" id="dm-go" disabled>Play this week's map</button>
          <p class="dm-fine">First load downloads about 30 MB. Keyboard, or the on-screen pad on a phone.</p>
        </div>
      </div>
      <p class="dm-goal" id="dm-goal"></p>
      <p class="dm-status" id="dm-status" role="status"></p>
      <p class="dm-live" id="dm-live" aria-live="off"></p>
      <section class="dm-result" id="dm-result" hidden aria-live="polite"></section>
      <details class="dm-keys"><summary>Controls</summary>
        <table><tbody>
          <tr><th scope="row">Move forward and back</th><td>W and S, or the up and down arrow keys</td></tr>
          <tr><th scope="row">Turn</th><td>Left and right arrow keys</td></tr>
          <tr><th scope="row">Sidestep</th><td>A and D</td></tr>
          <tr><th scope="row">Fire</th><td>Q</td></tr>
          <tr><th scope="row">Open doors, press switches</th><td>E</td></tr>
          <tr><th scope="row">Weapons</th><td>1 to 7, all of them from the start</td></tr>
          <tr><th scope="row">Menu</th><td>Esc</td></tr>
        </tbody></table>
        <p>On a phone or tablet: drag on the left to move and turn, FIRE and USE on the right, 1 to 7 along the top (each shows its gun). No sidestep on the pad.</p>
        <p>A run ends when you finish the level, die, or reach the time limit, and it is saved straight away. Dying and pressing E starts a fresh run.</p>
      </details>
      <section class="dm-boards" id="dm-boards" aria-label="Scoreboards"></section>
    </div></div>`;

  const $ = id => document.getElementById(id);
  const touch = window.FYDoomTouch && FYDoomTouch.mount($('dm-stage'));   // phones and tablets only; does nothing on a keyboard
  const status = t => { $('dm-status').textContent = t || ''; };
  const mmss = s => { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const code = w => 'E' + w.episode + 'M' + w.map;
  const when = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
  const month = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

  // ---- Boards ------------------------------------------------------------------
  const medal = p => p === 1 ? '<i class="ph-fill ph-crown" aria-hidden="true"></i>' : '';
  const who = r => `<span class="dm-pl"><span class="mk">${medal(r.pos)}</span><span aria-hidden="true">${FY.faceRing(r, 28)}</span><span class="nm">${esc(r.nickname)}${r.member_id === B.me.id ? ' (you)' : ''}</span></span>`;
  const ENDED = { finish: 'Finished', death: 'Died', time: 'Out of time' };
  const drawBoards = () => {
    const el = $('dm-boards');
    if (!board) { el.innerHTML = B.leader ? '<p class="dm-empty">Scoreboard not switched on yet: run supabase/doom-scores.sql. Runs are not saved until then.</p>' : ''; return; }
    const wk = board.weekly || [], mo = board.monthly || [], ch = board.champions || [];
    el.innerHTML = `
      <div class="dm-card"><h2>This week · ${esc(code(week))}</h2>
        ${wk.length ? `<table><thead><tr><th scope="col">Pos</th><th scope="col">Player</th><th scope="col">Score</th><th scope="col">Time</th><th scope="col" class="dm-wide">Kills</th><th scope="col" class="dm-wide">Secrets</th></tr></thead><tbody>
        ${wk.map(r => `<tr${r.member_id === B.me.id ? ' class="me"' : ''}><td class="pos">${Number(r.pos)}</td><th scope="row">${who(r)}</th><td><b>${Number(r.score)}</b><small>${esc(ENDED[r.ended] || '')}</small></td><td>${mmss(r.secs)}</td><td class="dm-wide">${Number(r.kills)}/${Number(r.max_kills)}</td><td class="dm-wide">${Number(r.secrets)}/${Number(r.max_secrets)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="dm-empty">No runs yet this week. The first one takes the top spot.</p>'}
        <p class="dm-fine">Your best run counts. Level scores go to the faster time. Closes at midnight at the end of ${esc(when(new Date(Date.parse(week.ends_at) - 60000)))}.</p></div>
      <div class="dm-card"><h2>This month · week ${Number(week.in_month) || 1} of 4</h2>
        ${mo.length ? `<table><thead><tr><th scope="col">Pos</th><th scope="col">Player</th><th scope="col">Points</th><th scope="col">Wins</th></tr></thead><tbody>
        ${mo.map(r => `<tr${r.member_id === B.me.id ? ' class="me"' : ''}><td class="pos">${Number(r.pos)}</td><th scope="row">${who(r)}</th><td><b>${Number(r.points)}</b></td><td>${Number(r.wins)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="dm-empty">No points yet this month.</p>'}
        <p class="dm-fine">Each week: 1st 10 points, 2nd 7, 3rd 5, 4th 3, 5th 2, anyone else who played 1. This week's points are live until it closes. Month ends ${esc(when(board.month_ends_at))}.</p></div>
      ${ch.length ? `<div class="dm-card dm-roll"><h2>Champions</h2><ul>${ch.map(c => `<li><span>Month from ${esc(month(c.month_start))}</span><b>${esc((c.names || []).join(' & '))}</b></li>`).join('')}</ul></div>` : ''}`;
  };
  const drawWeek = () => {
    const nx = week.next;
    $('dm-week').innerHTML = `This week: <b>${esc(code(week))} ${esc(week.name || '')}</b> on ${esc(SKILLS[week.skill] || 'skill ' + week.skill)}, ${Math.round(week.limit_secs / 60)}-minute limit.`
      + (week.ends_at ? ` Changes ${esc(when(week.ends_at))}.` : '')
      + (nx && nx.map ? ` Next up: ${esc(code(nx))} ${esc(nx.name || '')}.` : '');
  };
  // The briefing over the Play button, and the one-line goal that stays under the picture.
  const drawBrief = () => {
    const mins = Math.round(week.limit_secs / 60);
    $('dm-brief').innerHTML = `<h2>Your mission</h2><ul>
      <li><b>Goal:</b> fight through ${esc(week.name || code(week))} (${esc(code(week))}) and reach the exit before the ${mins}-minute clock runs out.</li>
      <li><b>Score:</b> ${PTS_KILL} for every monster and ${PTS_SECRET} for every secret. Reaching the exit pays a big bonus plus ${PTS_SECOND} for every second left, so finishing always beats not finishing.</li>
      <li><b>Tip:</b> you start with every weapon and full ammo, chaingun in hand. Switch guns with 1 to 7.</li></ul>`;
    $('dm-goal').innerHTML = `<b>Goal:</b> reach the exit before the ${mins}-minute clock runs out. Monsters and secrets score points; finishing scores most.`;
  };
  const load = async () => {
    const d = await FY.rpc('doom_board');
    if (!d || !d.week || !d.week.map) throw new Error('no board');
    board = d; week = d.week;
  };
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

  const score = (d, finished) => {
    const kills = d.killcount * PTS_KILL, secrets = d.secretcount * PTS_SECRET;
    // One more than the most a non-finisher can reach, so finishing always wins.
    const finish = finished ? d.maxkills * PTS_KILL + d.maxsecret * PTS_SECRET + 1 : 0;
    const time = finished ? Math.max(0, Math.round(week.limit_secs - d.leveltime)) * PTS_SECOND : 0;
    return { kills, secrets, finish, time, total: kills + secrets + finish + time };
  };
  const snapshot = () => {
    const f = M._FY_Stat;
    return { killcount: f(0), itemcount: f(1), secretcount: f(2), leveltime: f(3) / 35, maxkills: f(4), maxitems: f(5), maxsecret: f(6) };
  };

  const closeRun = async (ended, d) => {
    runOpen = false;
    const sc = score(d, ended === 'finish');
    const title = ended === 'finish' ? 'Level complete' : ended === 'death' ? 'Run over: you died' : 'Run over: time limit reached';
    const box = $('dm-result');
    const line = (k, v) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`;
    box.className = 'dm-result' + (ended === 'finish' ? '' : ' over');
    box.innerHTML = `<h2>${esc(title)}</h2><table><tbody>
      ${line('Time', mmss(d.leveltime))}${line('Kills', d.killcount + ' / ' + d.maxkills + '  →  ' + sc.kills)}${line('Secrets', d.secretcount + ' / ' + d.maxsecret + '  →  ' + sc.secrets)}
      ${line('Finish bonus', String(sc.finish))}${line('Time bonus', sc.time + (ended === 'finish' ? '  (' + PTS_SECOND + ' a second left)' : ''))}
      <tr class="total"><th scope="row">Score</th><td>${sc.total}</td></tr></tbody></table>
      <p class="dm-save" id="dm-save">${board ? 'Saving…' : 'Not saved: the scoreboard is not switched on yet.'}</p>
      <button type="button" class="dm-btn" id="dm-again">Play again</button>`;
    box.hidden = false;
    $('dm-again').addEventListener('click', newGame);
    if (!board) return;
    try {
      await FY.rpc('record_doom_run', {
        p_episode: week.episode, p_map: week.map, p_skill: week.skill, p_ended: ended, p_secs: Math.round(d.leveltime * 100) / 100,
        p_kills: d.killcount, p_max_kills: d.maxkills, p_items: d.itemcount, p_max_items: d.maxitems,
        p_secrets: d.secretcount, p_max_secrets: d.maxsecret, p_score: sc.total });
      const best = board.mine && board.mine.best;
      $('dm-save').textContent = best == null || sc.total > best ? 'Saved. Your best this week.' : 'Saved. Your best this week is still ' + best + '.';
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
    if (!M || !M._FY_Stat || M._FY_Stat(7) !== 1) { live.textContent = ''; return; }
    const d = snapshot(), dead = M._FY_Stat(9) === 1;
    if (!runOpen && !dead && d.leveltime < 2) {
      if (isWeek()) { runOpen = true; $('dm-result').hidden = true; }
    }
    if (runOpen) {
      live.textContent = `Run ${mmss(d.leveltime)} of ${mmss(week.limit_secs)} · kills ${d.killcount}/${d.maxkills} · secrets ${d.secretcount}/${d.maxsecret} · score so far ${score(d, false).total}`;
      if (dead) closeRun('death', d);
      else if (d.leveltime >= week.limit_secs) { closeRun('time', d); M._FY_EndRun(); }
    } else if (!isWeek()) {
      live.textContent = `Not scored: this week is ${code(week)} on ${SKILLS[week.skill]}. Press Play again to go back to it.`;
    } else {
      live.textContent = 'Run over. Press Play again, or die and press E, for a new run.';
    }
  }, 1000);

  // Straight into this week's map at this week's skill, skipping the game's own menus.
  function newGame() {
    if (!M) return;
    $('dm-result').hidden = true;
    M._G_InitNew(week.skill, week.episode, week.map);
    $('canvas').focus();
    if (touch && touch.isOn()) $('dm-stage').scrollIntoView({ block: 'start' });
  }

  const fetchWithProgress = async (url, label) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(label + ' failed to download (' + res.status + ')');
    const total = +res.headers.get('Content-Length') || 0;
    const reader = res.body.getReader(), chunks = []; let got = 0;
    for (;;) {
      const r = await reader.read(); if (r.done) break;
      chunks.push(r.value); got += r.value.length;
      status(label + ': ' + (total ? Math.round(got / total * 100) + '%' : Math.round(got / 1048576) + ' MB'));
    }
    const out = new Uint8Array(got); let off = 0;
    chunks.forEach(c => { out.set(c, off); off += c.length; });
    return out;
  };
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('the game engine did not load')); document.head.appendChild(s); });

  $('dm-go').addEventListener('click', async function () {
    this.disabled = true;
    try {
      status('Loading the game engine…');
      if (!window.Module) await loadScript(ENGINE + 'doom.js?v=20261216f');
      M = await window.Module({ canvas: $('canvas'), locateFile: p => ENGINE + p, print() {}, printErr(t) { console.warn(t); } });
      window.M = M;
      const wad = await fetchWithProgress(ENGINE + 'freedoom1.wad', 'Downloading the levels');
      M.FS.writeFile('/freedoom1.wad', wad);
      $('dm-cover').hidden = true;
      status('');
      M._start();
      // The engine needs a moment to reach its title screen before a new game can start.
      setTimeout(newGame, 1200);
    } catch (err) {
      status('Could not start: ' + err.message);
      this.disabled = false;
    }
  });
})();
