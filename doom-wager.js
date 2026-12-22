/* The Doom wager button and its two popups (RAY, 18 Dec), under the week boxes on the Wall of Doom page.
   A member bets 1 to 10 IOU tokens that they will top the Doom board in one Monday to Sunday week; up to 9 others join at the same stake.
   Everything is in supabase/wall-of-doom-4.sql (rules at the top of that file). The money is written as ordinary IOUs when the week is over.
   Until that script has been run the button is hidden (admins get a note). */
window.FYWager = (function () {
  const esc = s => FY.esc(s);
  const RULES = 'IOU\u2019S are the sites digital currency. Your site wide score will total your standing and debits across all games. Scores can be settled by the revo link on your profile page.';
  const COIN = 'assets/iou.coin.pink.sm.png';
  const DAY = 86400000;

  // ---- dates: a week is named by its Monday as 'YYYY-MM-DD'; the week number is the ISO week of the year ----
  const ms = ymd => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const ymd = t => new Date(t).toISOString().slice(0, 10);
  const isoWeek = s => {
    const th = ms(s) + 3 * DAY, y = new Date(th).getUTCFullYear(), j = Date.UTC(y, 0, 4), jm = j - ((new Date(j).getUTCDay() + 6) % 7) * DAY;
    return { y, w: 1 + Math.round((ms(s) - jm) / DAY / 7) };
  };
  const fmtD = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const range = s => 'Mon ' + fmtD(ms(s)) + ' to Sun ' + fmtD(ms(s) + 6 * DAY);
  const weekLabel = (s, curYear) => { const k = isoWeek(s); return String(k.w) + (k.y !== curYear ? ' (' + k.y + ')' : ''); };
  const tokens = n => n + (n === 1 ? ' token' : ' tokens');
  const closesTxt = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'long', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', timeZone: 'Europe/London' }) + ' (UK time)';

  const face = (m, px) => FY.faceRing(m, px, m.nickname || '');

  async function mount(el, B) {
    if (!el) return;
    let st = null, settled = false, off = 0, stake = 3, pop = null, pops = 0, busy = false, v4 = true;

    const load = async () => {
      if (!settled && !B.preview) { settled = true; try { await FY.rpc('settle_doom_wagers'); } catch (e) { /* not run yet, or nothing due */ } }
      try { st = await FY.rpc('doom_wager'); v4 = st && typeof st === 'object'; }
      catch (e) { st = null; v4 = false; }
    };

    // The wager this member should be looking at: one they are in, else one they can join. Otherwise they may open one.
    const mine = () => (st && st.wagers || []).find(w => w.joined) || (st && st.wagers || []).find(w => w.can_join) || null;
    const curYear = () => isoWeek(st.current_week).y;

    // Weeks you may pick: the current one only on its Monday, then on to the last week of this year (at least the next week).
    const weeks = () => {
      const cur = ms(st.current_week), first = st.can_pick_current ? 0 : 1;
      const dec28 = Date.UTC(isoWeek(st.current_week).y, 11, 28), lastMon = dec28 - ((new Date(dec28).getUTCDay() + 6) % 7) * DAY;
      const last = Math.max(first, Math.round((lastMon - cur) / DAY / 7));
      return { first, last, at: Math.min(last, Math.max(first, off || first)) };
    };

    const draw = () => {
      if (!v4) {
        el.innerHTML = B.leader ? '<p class="wg-note">Admin note: the wager is switched off until <code>supabase/wall-of-doom-4.sql</code> has been run.</p>' : '';
        return;
      }
      const w = mine();
      let label = 'Place a wager', cls = 'wg-btn';
      if (w && w.joined) { label = 'Your wager: week ' + weekLabel(w.week_start, curYear()); cls += ' wg-green'; }
      else if (w) { label = w.week_start === st.current_week ? "Join current wk's wager" : 'Accept the wager'; cls += ' wg-green'; }   // RAY 21 Dec
      el.innerHTML = `<div class="wg-row"><button type="button" class="${cls}" id="wg-open">${esc(label)}</button></div>`;
      el.querySelector('#wg-open').addEventListener('click', () => { pop = mine() ? 'accept' : 'place'; pops = 0; render(); });
    };

    // ---- the popup ----
    const root = () => document.getElementById('wg-modal');
    const close = () => { pop = null; const m = root(); if (m) m.remove(); document.documentElement.classList.remove('wl-lock'); };
    const render = () => {
      let m = root();
      if (!pop) { close(); return; }
      if (!m) { m = document.createElement('div'); m.id = 'wg-modal'; m.className = 'wg-modal'; document.body.appendChild(m); document.documentElement.classList.add('wl-lock'); }
      m.innerHTML = pop === 'place' ? placeHtml() : acceptHtml();
      wire(m);
    };
    const head = t => `<div class="wg-head"><div class="wg-title">${esc(t)}</div><button type="button" class="wg-x" data-act="close" aria-label="Close">×</button></div>`;
    const coin = (px, spin) => `<span class="wg-bob" style="width:${px}px;height:${px}px"><span class="${spin ? 'wg-spin' : ''}" style="display:inline-block;width:${px}px;height:${px}px"><img src="${COIN}" alt="IOU coin" width="${px}" height="${px}"></span></span>`;
    const arrows = (a, b, offA, offB, la, lb) => `<span class="wg-arrs"><button type="button" class="wg-arr" data-act="${a}" aria-label="${la}"${offA ? ' aria-disabled="true"' : ''}>${'<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'}</button><button type="button" class="wg-arr" data-act="${b}" aria-label="${lb}"${offB ? ' aria-disabled="true"' : ''}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></span>`;
    // The challenger's own picture in a ring, 144px, bobbing and spinning like the coin (mock-up 18 Dec night).
    const bubble = (m, px) => `<span class="wg-bob" style="width:${px}px;height:${px}px"><span class="wg-spin wg-me" style="display:inline-block;width:${px}px;height:${px}px">${FY.faceRing(m, px, m.nickname || '')}</span></span>`;
    const wrap = (title, body) => `<div class="wg-box" role="dialog" aria-modal="true" aria-label="${esc(title)}">${head(title)}<div class="wg-body">${body}</div></div>`;

    const placeHtml = () => {
      const W = weeks(), mon = ymd(ms(st.current_week) + W.at * 7 * DAY), taken = (st.taken || []).includes(mon);
      return wrap('Place a wager', `
        <div class="wg-lede">Bet IOUs that you will be the top scorer in a week of the year. Others can join your wager. A week runs from Monday to Sunday. You can only pick the current week on its first day (Monday); after that, pick next week or later.</div>
        <div class="wg-pick"><span class="wg-lab">I will be top scorer in</span>
          <b class="wg-big">Week ${esc(weekLabel(mon, curYear()))}<span class="wg-sub">(${esc(range(mon))})</span></b>
          ${arrows('wk-', 'wk+', W.at <= W.first, W.at >= W.last, 'Earlier week', 'Later week')}</div>
        <div class="wg-pick"><span class="wg-lab">My stake (max 10)</span>
          <b class="wg-big wg-coinbox">${coin(144, true).replace('class="wg-bob"', 'class="wg-bob ' + (pops ? (pops % 2 ? 'pa' : 'pb') : '') + '"')}<span>${tokens(stake)}</span></b>
          ${arrows('st-', 'st+', stake <= 1, stake >= 10, 'Lower stake', 'Raise stake')}</div>
        <div class="wg-rules">${esc(RULES)}</div>
        ${taken ? '<div class="wg-warn" role="status">A wager is already set for that week. Pick another week.</div>' : ''}
        <button type="button" class="wg-btn wg-wide" data-act="place"${taken || busy ? ' disabled' : ''}>Place the wager</button>`);
    };

    const acceptHtml = () => {
      const w = mine(); if (!w) return wrap('Place a wager', '<p>That wager is gone.</p>');
      const n = w.players.length, opener = w.players.find(p => p.id === w.opener) || w.players[0];
      const slots = [];
      for (let i = 0; i < Math.max(5, n > 5 ? 10 : 5); i++) {
        const p = w.players[i];
        slots.push(p ? `<div class="wg-pl">${face(p, 56)}<span class="wg-pn">${esc(p.nickname)}${p.id === w.opener ? ' (challenger)' : ''}</span></div>`
                     : '<div class="wg-pl"><span class="wg-open" aria-hidden="true">+</span><span class="wg-pn wg-pnx">Open</span></div>');
      }
      const joinLbl = w.joined ? 'You are in. Good luck' : 'Join the wager: ' + w.stake + ' IOU';
      const mon = w.week_start;
      return wrap('Accept the wager', `
        <div class="wg-who"><span>${esc(opener.nickname)} bets</span>${bubble(opener, 144)}<span class="wg-stk">${tokens(w.stake)}</span><span>for week ${esc(weekLabel(mon, curYear()))} top scorer</span><span class="wg-sub2">(${esc(range(mon))})</span></div>
        <div class="wg-pls">${slots.join('')}</div>
        <div class="wg-pot"><div><span class="wg-lab">Total pot</span><img src="${COIN}" alt="" width="72" height="72"><b>${tokens(w.pot)}</b></div>
          <div><span class="wg-lab">${w.joined ? 'Your stake' : 'Your stake to join'}</span><img src="${COIN}" alt="" width="72" height="72"><b>${tokens(w.stake)}</b></div></div>
        <div class="wg-close">Payout: 2 players, the winner takes the pot. 3 or more, first gets 70% (rounded up) and second the rest.</div>
        <div class="wg-close">Joining closes ${esc(closesTxt(w.closes_at))}. ${n < 2 ? 'It needs at least 2 players to count.' : ''}</div>
        <div class="wg-rules">${esc(RULES)}</div>
        <button type="button" class="wg-btn wg-green wg-wide" data-act="join"${w.joined || !w.can_join || busy ? ' disabled' : ''}>${esc(joinLbl)}</button>
        ${w.can_cancel ? '<button type="button" class="wg-cancel" data-act="cancel">Cancel my wager</button>' : ''}`);
    };

    const guard = () => { if (B.preview) { FY.toast('Previewing another member, so nothing saves.'); return true; } return false; };
    const act = async a => {
      const W = st && weeks();
      if (a === 'close') { close(); return; }
      if (a === 'wk-') { off = Math.max(W.first, W.at - 1); pops = 0; render(); return; }
      if (a === 'wk+') { off = Math.min(W.last, W.at + 1); pops = 0; render(); return; }
      if (a === 'st-') { stake = Math.max(1, stake - 1); pops++; render(); return; }
      if (a === 'st+') { stake = Math.min(10, stake + 1); pops++; render(); return; }
      if (guard()) return;
      busy = true; render();
      try {
        if (a === 'place') {
          const mon = ymd(ms(st.current_week) + W.at * 7 * DAY);
          await FY.rpc('create_doom_wager', { p_week: mon, p_stake: stake });
          FY.toast('Wager placed: week ' + weekLabel(mon, curYear()) + ', ' + tokens(stake) + '. Others can now join it.');
        } else if (a === 'join') {
          await FY.rpc('create_doom_wager_player', { p_id: mine().id });
          FY.toast('You are in. Good luck.');
        } else if (a === 'cancel') {
          await FY.rpc('delete_doom_wager', { p_id: mine().id });
          FY.toast('Your wager is cancelled.');
        }
        busy = false; await load(); close(); draw();
      } catch (e) {
        busy = false; FY.toast(String(e.message || e).replace(/^.*?:\s*/, '')); await load(); render(); draw();
      }
    };
    const wire = m => {
      m.addEventListener('mousedown', e => { if (e.target === m) close(); });
      m.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') === 'true' || b.disabled) return; act(b.dataset.act); }));
      const f = m.querySelector('.wg-wide:not([disabled])') || m.querySelector('.wg-x'); if (f) f.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop) close(); });

    await load(); draw();
    // Quiet refresh when someone else joins while the page is open.
    setInterval(async () => { if (document.hidden || pop) return; await load(); draw(); }, 60000);
  }
  return { mount };
})();
