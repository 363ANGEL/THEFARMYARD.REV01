/* The Humidor · real cigars for the last step of Roll your own (RAY, 16 Dec: "Build it that way").
   The cigars themselves are private: they live in the database table fy.cigar and only a signed-in member can read
   them (supabase/cigar-library.sql). This repo is public, so NEVER put rows, prices or shop links back in this file.
   What is here is the matching only.
   Rules for a row:
   - A hand-picked list, not live stock: price and stock are as read off the shop's own page on checked_on.
   - Size, strength, leaf and flavour only where a shop page states them. null = not stated, so not scored.
   - Strength: 1 mild, 2 medium, 3 full (x.5 = between). Davidoff of London's x/5: 1-2 mild, 3 medium, 4-5 full.
   - Burn time uses humidor-shelf.js's formula, so a pick never disagrees with the size counter. */
(function (root) {
  const PICKS = [];
  // One table row → one pick, in the shape match() and the cards use.
  const fromRow = r => ({ id: r.id, brand: r.brand, name: r.name, price: +r.price_gbp, len: +r.len_in, ring: r.ring, shape: r.shape,
    strength: r.strength == null ? null : +r.strength, leaf: r.leaf, flav: r.flavours || [], mins: Math.round(r.len_in * r.ring * 0.24 / 5) * 5, shop: r.shop, url: r.url,
    img: 'assets/humidor/' + r.photo, logo: r.logo ? 'assets/humidor/logos/brand-logo-' + r.logo : null });
  // Fetch the picker's cigars once, as the signed-in member. A page of 1,000 at a time: the API returns no more per call.
  // status: 'idle' | 'loading' | 'ready' | 'failed'. A failed load can be tried again.
  const PAGE = 1000;
  async function load() {
    if (api.status === 'loading' || api.status === 'ready') return;
    api.status = 'loading';
    try {
      const rows = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await root.FY.q('cigar').select('*').eq('in_picker', true).order('price_gbp').order('id').range(from, from + PAGE - 1);
        if (error) throw new Error(error.message || String(error));
        rows.push(...data);
        if (data.length < PAGE) break;
      }
      if (!rows.length) throw new Error('no cigars came back');
      PICKS.splice(0, PICKS.length, ...rows.map(fromRow));
      const oldest = rows.map(r => r.checked_on).sort()[0];   // one date for the whole list: the oldest is the honest one
      api.CHECKED = new Date(oldest + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      api.status = 'ready';
    } catch (e) { api.status = 'failed'; console.error('Humidor cigars:', e.message); }
  }

  // The page's limits, in numbers.
  const CAP = { 'Up to £10': 10, 'Up to £18': 18, 'Up to £30': 30 };
  const BAND = { 'Half an hour': [0, 40], 'About an hour': [41, 65], 'An hour and a half': [66, 95], 'All night': [96, Infinity] };
  const STR = { Mild: 1, Medium: 2, Full: 3 }, LEAF = { Light: 0, Medium: 1, Dark: 2 };
  const money = n => '£' + (n % 1 ? n.toFixed(2) : n);
  const strengthWord = s => s == null ? '' : s < 1.5 ? 'mild' : s === 1.5 ? 'mild to medium' : s === 2 ? 'medium' : s < 3 ? 'medium to full' : 'full';

  // Which limits a cigar breaks: [] means it fits. cost orders the near misses.
  const breaks = (c, a) => { const out = [], cap = CAP[a.budget], b = BAND[a.time];
    if (cap && c.price > cap) out.push({ text: money(+(c.price - cap).toFixed(2)) + ' over your budget', cost: 1 + (c.price - cap) / cap, alt: 1 + 2 * (c.price - cap) / cap });
    if (b && (c.mins < b[0] || c.mins > b[1])) out.push({ text: (c.mins < b[0] ? 'shorter' : 'longer') + ' than you wanted, about ' + c.mins + ' min', cost: 1 + (c.mins < b[0] ? b[0] - c.mins : c.mins - b[1]) / 30 });
    if (a.shape && !/^Any/.test(a.shape) && c.shape !== a.shape.toLowerCase()) out.push({ text: 'a ' + c.shape + ', not a ' + a.shape.toLowerCase(), cost: 3, alt: 1 });
    return out; };
  // The strength to aim for, 0 = none.
  const wanted = a => STR[a.strength] || (a.level === 'Beginner' || a.level === 'Fairly new' ? 1 : 0);
  const near = (c, want) => c.strength != null && Math.abs(c.strength - want) <= 0.5;
  // What a card says about the preferences, in plain words: ok = met, off = not met or not known.
  const prefs = (c, a, flav) => { const ok = [], off = [], want = wanted(a), asked = STR[a.strength], newer = a.level === 'Beginner' || a.level === 'Fairly new';
    const word = strengthWord(c.strength), Word = word && word[0].toUpperCase() + word.slice(1);
    if (want && c.strength == null) off.push('Strength not stated. Ask the shop');
    else if (asked && c.strength === asked) ok.push(Word + ', as you asked');
    else if (asked && near(c, asked)) ok.push(Word + ', close to the ' + a.strength.toLowerCase() + ' you asked for');
    else if (asked) off.push(Word + (c.strength > asked ? ', stronger' : ', milder') + ' than the ' + a.strength.toLowerCase() + ' you asked for');
    else if (want && near(c, want)) ok.push(Word + ', a gentle place to start');
    else if (want) off.push(Word + ', not the mildest place to start');
    if (newer && c.strength >= 2.5) off.push('Eat first and take it slowly');
    if (a.wrapper in LEAF && c.leaf) (c.leaf === a.wrapper ? ok : off).push(c.leaf === a.wrapper ? c.leaf + ' leaf, as you asked' : c.leaf + ' leaf, not ' + a.wrapper.toLowerCase());
    const f = (flav || []).filter(x => c.flav.includes(x));
    if (f.length) ok.push(f.join(' and ') + ', as you asked');
    return { ok, off }; };
  // How close to the preferences. With no strength given, a newer smoker is steered to the milder end.
  const score = (c, a, flav) => { let s = 0;
    const want = wanted(a);
    if (want && c.strength != null) s += 3 - 2 * Math.abs(c.strength - want);
    if (a.wrapper in LEAF && c.leaf) s += 2 - 1.5 * Math.abs(LEAF[c.leaf] - LEAF[a.wrapper]);
    (flav || []).forEach(f => { if (c.flav.includes(f)) s += 1.5; });
    return s; };
  // → { fit, list: [{ c, why: [text], pref: { ok, off } }], miss, alt }. fit false = nothing meets every limit; list is
  // then the nearest few. miss = the strength word when nothing that would have shown is near the strength aimed for.
  // alt = true when the last card is then swapped (or added) for the nearest cigar that is, limits broken and named.
  function match(a, flav, n) {
    n = n || 3;
    const all = PICKS.map(c => { const b = breaks(c, a); return { c, why: b.map(x => x.text), pref: prefs(c, a, flav), cost: b.reduce((t, x) => t + x.cost, 0), s: score(c, a, flav) }; });
    const inside = all.filter(x => !x.why.length), fit = inside.length > 0;
    const pool = fit ? inside.sort((x, y) => y.s - x.s || x.c.price - y.c.price) : all.sort((x, y) => x.cost - y.cost || y.s - x.s);
    const list = [];   // one per brand first, then fill up
    pool.forEach(x => { if (list.length < n && !list.some(y => y.c.brand === x.c.brand)) list.push(x); });
    if (fit) pool.forEach(x => { if (list.length < n && !list.includes(x)) list.push(x); });
    const want = wanted(a); let miss = '', alt = false;
    if (want && !list.some(x => near(x.c, want))) {
      miss = strengthWord(want);
      // Here strength is the point: a different shape counts for less than it does above, overspending for more (alt).
      const gap = x => breaks(x.c, a).reduce((t, y) => t + (y.alt || y.cost), 0);
      const best = all.filter(x => near(x.c, want)).sort((x, y) => gap(x) - gap(y) || y.s - x.s)[0];
      if (best) { if (list.length >= n) list.pop(); list.push(best); alt = true; }
    }
    return { fit, list, miss, alt };
  }
  const api = { status: 'idle', CHECKED: '', PICKS, load, match, money, strengthWord };
  root.HumidorPicks = api;
})(globalThis);
