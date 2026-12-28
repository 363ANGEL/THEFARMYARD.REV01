/* The Humidor · real cigars for the last step of Roll your own (RAY, 16 Dec: "Build it that way").
   Two lists, joined here: RAY's 61 hand-picked cigars from the members' table fy.cigar (supabase/cigar-library.sql), and
   assets/humidor/humidor-cigars.json, 859 more from two shops' catalogues (tools/humidor_catalogue.py). The second is a public
   file: RAY does not mind (25 Dec). If one list fails to load, the other still shows.
   What each answer does (RAY, 25 Dec: a different set of preferences should bring up a different selection):
   - Budget, time and shape are limits. Budget also aims: inside the ceiling, cigars nearer it come first, so raising it
     changes what you see. The cheapest used to win every tie, whatever the ceiling.
   - Strength, leaf and flavour rank what is left. How well you know cigars nudges size and strength, and stands in for
     any preference left open, using the page's own steer (REC and LFIT in humidor-roll.js).
   - Nothing is random: the same answers always give the same cigars.
   Rules for a row:
   - Not live stock: price and stock are as read off the shop's own page on checked_on.
   - Size, strength, leaf and flavour only where a shop page states them. null = not known: it is never scored as a match,
     the card says so when that detail was asked for, and a cigar with an unknown limit only fills a gap.
   - Strength: 1 mild, 2 medium, 3 full (x.5 = between). Davidoff of London's x/5: 1-2 mild, 3 medium, 4-5 full.
   - Burn time uses humidor-shelf.js's formula, so a pick never disagrees with the size counter. */
(function (root) {
  const PICKS = [];
  const num = v => v == null ? null : +v;
  // One row of either list → one pick, in the shape match() and the cards use.
  const fromRow = r => { const len = num(r.len_in), ring = num(r.ring); return { id: r.id, brand: r.brand, name: r.name, price: num(r.price_gbp), pack: r.pack || 1,
    len, ring, shape: r.shape || null, strength: num(r.strength), leaf: r.leaf || null, flav: r.flavours || [],
    mins: len && ring ? Math.max(5, Math.round(len * ring * 0.24 / 5) * 5) : num(r.mins), shop: r.shop, url: r.url, stock: r.in_stock !== false,
    img: r.photo ? 'assets/humidor/' + r.photo : null, logo: r.logo ? 'assets/humidor/logos/brand-logo-' + r.logo : null }; };
  // The hand-picked cigars, as the signed-in member. A page of 1,000 at a time: the API returns no more per call.
  const PAGE = 1000;
  async function handPicked() {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await root.FY.q('cigar').select('*').eq('in_picker', true).order('price_gbp').order('id').range(from, from + PAGE - 1);
      if (error) throw new Error(error.message || String(error));
      rows.push(...data);
      if (data.length < PAGE) return rows;
    }
  }
  async function catalogue() {
    const res = await fetch('assets/humidor/humidor-cigars.json?v=20261228a');
    if (!res.ok) throw new Error('catalogue ' + res.status);
    return res.json();
  }
  // Load both once. status: 'idle' | 'loading' | 'ready' | 'failed'. A failed load can be tried again.
  async function load() {
    if (api.status === 'loading' || api.status === 'ready') return;
    api.status = 'loading';
    const got = await Promise.allSettled([handPicked(), catalogue()]);
    got.forEach(g => { if (g.status === 'rejected') console.error('Humidor cigars:', g.reason.message); });
    const rows = got.flatMap(g => g.value || []);
    if (!rows.length) { api.status = 'failed'; return; }
    PICKS.splice(0, PICKS.length, ...rows.map(fromRow));
    const oldest = rows.map(r => r.checked_on).sort()[0];   // one date for the whole list: the oldest is the honest one
    api.CHECKED = new Date(oldest + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    api.status = 'ready';
  }

  // The page's limits, in numbers.
  const CAP = { 'Up to £10': 10, 'Up to £18': 18, 'Up to £30': 30 };
  const BAND = { 'Half an hour': [0, 40], 'About an hour': [41, 65], 'An hour and a half': [66, 95], 'All night': [96, Infinity] };
  const STR = { Mild: 1, Medium: 2, Full: 3 }, FLOOR = { 'Up to £10': 0, 'Up to £18': 10, 'Up to £30': 18, 'No ceiling': 30 }, LEAF = { Light: 0, Medium: 1, Dark: 2 };
  // What each level leans to when a preference is left open, and how far it leans inside the one asked for.
  const LEAN = { 'Beginner': { strength: 1, leaf: 'Light', shape: 'parejo', by: -0.2 }, 'Fairly new': { strength: 1.5, leaf: 'Medium', shape: 'parejo', by: -0.1 },
    'Some experience': { strength: 2, leaf: 'Dark', shape: 'torpedo', by: 0.1 }, 'Knowledgeable': { strength: 3, leaf: 'Dark', shape: 'perfecto', by: 0.2 } };
  const money = n => '£' + (n % 1 ? n.toFixed(2) : n);
  const strengthWord = s => s == null ? '' : s < 1.5 ? 'mild' : s === 1.5 ? 'mild to medium' : s === 2 ? 'medium' : s < 3 ? 'medium to full' : 'full';

  // Which limits a cigar breaks: [] means it fits. cost orders the near misses.
  const breaks = (c, a) => { const out = [], cap = CAP[a.budget], b = BAND[a.time];
    if (cap && c.price != null && c.price > cap) out.push({ text: money(+(c.price - cap).toFixed(2)) + ' over your budget', cost: 1 + (c.price - cap) / cap, alt: 1 + 2 * (c.price - cap) / cap });
    if (b && c.mins != null && (c.mins < b[0] || c.mins > b[1])) out.push({ text: (c.mins < b[0] ? 'shorter' : 'longer') + ' than you wanted, about ' + c.mins + ' min', cost: 1 + (c.mins < b[0] ? b[0] - c.mins : c.mins - b[1]) / 30 });
    if (a.shape && !/^Any/.test(a.shape) && c.shape && c.shape !== a.shape.toLowerCase()) out.push({ text: 'a ' + c.shape + ', not a ' + a.shape.toLowerCase(), cost: 3, alt: 1 });
    return out; };
  // Limits we cannot check, because the shops do not say. Not a fit: worth about as much as a miss, and said on the card.
  const unknown = (c, a) => { const out = [];
    if (c.price == null) out.push({ text: 'price for one not known', limit: !!CAP[a.budget], cost: 2 });
    if (c.mins == null) out.push({ text: 'smoking time not known', limit: !!BAND[a.time], cost: 2 });
    if (!c.shape) out.push({ text: 'shape not known', limit: !!a.shape && !/^Any/.test(a.shape), cost: 3.5 });
    return out.filter(x => x.limit); };
  // The strength to aim for, 0 = none.
  const wanted = a => STR[a.strength] || (a.level === 'Beginner' || a.level === 'Fairly new' ? 1 : 0);
  const near = (c, want) => c.strength != null && Math.abs(c.strength - want) <= 0.5;
  // What a card says about the preferences, in plain words: ok = met, off = not met or not known.
  const prefs = (c, a, flav) => { const ok = [], off = [], want = wanted(a), asked = STR[a.strength], newer = a.level === 'Beginner' || a.level === 'Fairly new';
    const word = strengthWord(c.strength), Word = word && word[0].toUpperCase() + word.slice(1);
    if (want && c.strength == null) off.push('Strength not known');
    else if (asked && c.strength === asked) ok.push(Word + ', as you asked');
    else if (asked && near(c, asked)) ok.push(Word + ', close to the ' + a.strength.toLowerCase() + ' you asked for');
    else if (asked) off.push(Word + (c.strength > asked ? ', stronger' : ', milder') + ' than the ' + a.strength.toLowerCase() + ' you asked for');
    else if (want && near(c, want)) ok.push(Word + ', a gentle place to start');
    else if (want) off.push(Word + ', not the mildest place to start');
    if (newer && c.strength >= 2.5) off.push('Eat first and take it slowly');
    if (a.wrapper in LEAF && c.leaf) (c.leaf === a.wrapper ? ok : off).push(c.leaf === a.wrapper ? c.leaf + ' leaf, as you asked' : c.leaf + ' leaf, not ' + a.wrapper.toLowerCase());
    if (a.wrapper in LEAF && !c.leaf) off.push('Leaf colour not known');
    const f = (flav || []).filter(x => c.flav.includes(x)), no = (flav || []).filter(x => !c.flav.includes(x));
    if (f.length) ok.push(f.join(' and ') + ', as you asked');
    if (no.length) off.push(c.flav.length ? 'Not described as ' + no.join(' or ').toLowerCase() : 'Flavour not known');
    return { ok, off }; };
  // How close to the answers. An unknown detail is never a match, and costs a little when it was asked for, so it cannot
  // outrank an equal cigar we know about. Strength costs a newer smoker more: a surprise there is the unpleasant one.
  const score = (c, a, flav) => { let s = 0; const lean = LEAN[a.level] || {}, asked = STR[a.strength], aim = asked ? asked + (lean.by || 0) : lean.strength;
    if (aim && c.strength != null) s += (asked ? 5 : 2.5) * (1 - Math.abs(c.strength - aim));
    else if (aim && c.strength == null) s -= a.level === 'Beginner' || a.level === 'Fairly new' ? 1.5 : asked ? 0.5 : 0;
    const leaf = a.wrapper in LEAF ? a.wrapper : lean.leaf;
    if (a.wrapper in LEAF && !c.leaf) s -= 0.5;
    if ((flav || []).length && !c.flav.length) s -= 0.5;
    if (leaf && c.leaf) s += (a.wrapper in LEAF ? 1.4 : 0.4) * (2.5 - 2.25 * Math.abs(LEAF[c.leaf] - LEAF[leaf]));
    // A flavour counts for more when it is one of few: "creamy" alone is a creamier cigar than a list of six.
    (flav || []).forEach(f => { if (c.flav.includes(f)) s += 1.8 + 2.4 / c.flav.length; });
    const floor = FLOOR[a.budget];
    if (floor != null && c.price != null) s += 1.5 * Math.min(1, floor ? c.price / floor : 1);
    const b = BAND[a.time];
    if (b && c.mins != null && b[1] < Infinity) s += 0.4 * (1 - Math.abs(c.mins - (b[0] + b[1]) / 2) / (b[1] - b[0]));
    if (lean.shape && (!a.shape || /^Any/.test(a.shape)) && c.shape === lean.shape) s += 0.8;
    if (c.len && (a.level === 'Beginner' || a.level === 'Fairly new')) s += (c.ring >= (a.level === 'Beginner' ? 46 : 42) ? 0.6 : 0) + (c.len <= (a.level === 'Beginner' ? 5.7 : 6.2) ? 0.6 : 0);
    return s; };
  // → { fit, list: [{ c, why: [text], pref: { ok, off } }], miss, alt }. fit = how many of the list meet every limit; the
  // rest are the nearest misses, each saying what it misses. miss = the strength word when nothing that would have shown is
  // near the strength aimed for. alt = true when the last card is then swapped (or added) for the nearest cigar that is.
  function match(a, flav, n) {
    n = n || 3;
    const all = PICKS.map(c => { const b = breaks(c, a).concat(unknown(c, a)); return { c, b, cost: b.reduce((t, x) => t + x.cost, 0), s: score(c, a, flav) }; });
    const inside = all.filter(x => !x.b.length).sort((x, y) => y.s - x.s);
    const list = [], brandNew = x => !list.some(y => y.c.brand === x.c.brand);   // one per brand first, then fill up
    inside.forEach(x => { if (list.length < n && brandNew(x)) list.push(x); });
    inside.forEach(x => { if (list.length < n && !list.includes(x)) list.push(x); });
    // A miss is worth more the better it suits the preferences.
    if (list.length < n) { const rest = all.filter(x => x.b.length).sort((x, y) => (x.cost - x.s * 0.15) - (y.cost - y.s * 0.15));
      rest.forEach(x => { if (list.length < n && brandNew(x)) list.push(x); }); }
    const want = wanted(a); let miss = '', alt = false;
    if (want && !list.some(x => near(x.c, want))) {
      // Here strength is the point: a different shape counts for less than it does above, overspending for more (alt).
      const gap = x => x.b.reduce((t, y) => t + (y.alt || y.cost), 0);
      const best = all.filter(x => near(x.c, want)).sort((x, y) => gap(x) - gap(y) || y.s - x.s)[0];
      if (best && list.length >= n) list.pop();
      if (best) list.push(best);
      if (!best || best.b.length) { miss = strengthWord(want); alt = !!best; }   // else it fits every limit: nothing to own up to
    }
    list.forEach(x => { x.why = x.b.map(y => y.text); x.pref = prefs(x.c, a, flav); });
    return { fit: list.filter(x => !x.b.length).length, list, miss, alt };
  }
  const api = { status: 'idle', CHECKED: '', PICKS, load, match, money, strengthWord };
  root.HumidorPicks = api;
})(globalThis);
