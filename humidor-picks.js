/* The Humidor · real cigars for the last step of Roll your own (RAY, 16 Dec: "Build it that way").
   A hand-picked list, not live stock: the site is static, so prices and stock are as read off the shops' own
   pages on CHECKED. To refresh, re-read each shop page, correct the price here and move CHECKED on.
   Rules for a row:
   - Size, strength, leaf and flavour only where a shop page states them. null = not stated, so not scored.
   - Strength: 1 mild, 2 medium, 3 full (x.5 = between). Davidoff of London's x/5: 1-2 mild, 3 medium, 4-5 full.
   - photo: the size photo already in assets/humidor/cigars/ when it shows this very cigar, else assets/humidor/picks/<id>.webp.
   - Burn time uses humidor-shelf.js's formula, so a pick never disagrees with the size counter. */
(function (root) {
  const CHECKED = '16 Dec 2026';
  const SHOPS = {
    K: { name: 'Smoke-King', url: 'https://www.smoke-king.co.uk/products/' },
    D: { name: 'Davidoff of London', url: 'https://www.davidofflondon.com/products/' },
    S: { name: 'Simply Cigars', url: 'https://www.simplycigars.co.uk/' }
  };
  // id, shop, shop page, brand, cigar, price, length in, ring, shape, strength, leaf, flavours, logo, photo
  const ROWS = [
    ['jdn-antano-coronet', 'K', 'joya-de-nicaragua-antano-1970-coronet-cigar-single', 'Joya de Nicaragua', 'Antaño 1970 Coronet', 6, 4, 32, 'parejo', 3, 'Dark', ['Earthy', 'Woody', 'Spicy']],
    ['liga-no9-coronet', 'K', 'drew-estate-liga-privada-no-9-coronet-cigar-single', 'Drew Estate', 'Liga Privada No. 9 Coronet', 6, 4, 32, 'parejo', 2.5, 'Dark', ['Creamy', 'Spicy'], 'drew-estate.png'],
    ['camacho-ct-machitos', 'K', 'single-camacho-connecticut-machitos-cigar', 'Camacho', 'Connecticut Machitos', 8.5, 4, 32, 'parejo', 2, 'Light', ['Woody', 'Creamy', 'Nutty', 'Spicy']],
    ['fuente-exquisitos', 'K', 'arturo-fuente-gran-reserva-exquisitos-maduro-cigar-single', 'Arturo Fuente', 'Exquisitos Maduro', 9, 4.5, 33, 'parejo', 2, 'Dark', ['Spicy'], 'arturo-fuente.png'],
    ['padilla-fumas-petit', 'K', 'padilla-fumas-honduran-petit-robusto-cigar-single', 'Padilla', 'Fumas Petit Robusto', 9.25, 4, 50, 'parejo', 2.5, null, ['Earthy', 'Woody', 'Sweet', 'Spicy']],
    ['curivari-picadores', 'K', 'curivari-buenaventura-picadores-42-corona-cigar-single-cigar', 'Curivari', 'Buenaventura Picadores 42', 10, 5.5, 42, 'parejo', 2, null, ['Nutty', 'Sweet', 'Creamy', 'Spicy']],
    ['chinchalero-picadillos', 'K', 'chinchalero-picadillos-single-cigar', 'Chinchalero', 'Picadillos', 10.75, 4, 52, 'parejo', null, 'Light', ['Woody', 'Earthy']],
    ['smoke-king-perfecto', 'K', 'smoke-king-new-world-nicaraguan-perfecto-cigar-single-x-1', 'Smoke-King', 'New World Perfecto', 11.5, 4, 58, 'perfecto', 1.5, 'Light', ['Creamy', 'Earthy', 'Spicy']],
    ['padilla-fumas-toro', 'K', 'padilla-fumas-honduran-toro-cigar-single', 'Padilla', 'Fumas Toro', 12.25, 6, 50, 'parejo', 2.5, null, ['Earthy', 'Woody', 'Sweet', 'Spicy']],
    ['chinchalero-novillo', 'K', 'chinchalero-novillo-torpedo-maduro-fuerte-cigars-single', 'Chinchalero', 'Novillo Torpedo Maduro', 12.95, 4, 60, 'torpedo', 1.5, 'Dark', []],
    ['regius-media-corona', 'D', 'regius-media-corona', 'Regius', 'Media Corona', 14, 3.5, 46, 'parejo', 2, null, ['Creamy']],
    ['diadem-half-corona', 'D', 'chateau-diadem-half-corona', 'Château Diadem', 'Half Corona', 15, 4, 42, 'parejo', 2, null, ['Sweet', 'Earthy', 'Nutty', 'Creamy']],
    ['padilla-robusto', 'D', 'padilla-robusto', 'Padilla', 'Robusto', 15, 5, 52, 'parejo', 3, null, ['Spicy', 'Woody', 'Sweet']],
    ['churchill-traveller', 'K', 'single-davidoff-winston-churchill-the-traveller-belicoso-cigar', 'Davidoff', 'Winston Churchill Traveller Belicoso', 15.5, 4.375, 46, 'belicoso', 2.5, null, ['Creamy', 'Woody', 'Sweet'], 'davidoff.png'],
    ['oliva-special-g', 'K', 'oliva-serie-g-special-g-perfecto-cigar-single', 'Oliva', 'Serie G Special G', 15.5, 3.75, 48, 'perfecto', 2.5, 'Medium', ['Woody', 'Earthy', 'Spicy', 'Creamy'], 'oliva.png'],
    ['padilla-toro', 'D', 'padilla-toro', 'Padilla', 'Toro', 16, 6, 52, 'parejo', 3, null, ['Spicy', 'Woody', 'Sweet', 'Earthy']],
    ['cusano-churchill', 'K', 'davidoff-cusano-dominican-selection-churchill-cigar-single', 'Cusano', 'Dominican Selection Churchill', 16.75, 7, 48, 'parejo', 2, null, ['Creamy', 'Earthy', 'Woody', 'Spicy']],
    ['juliany-maduro-torpedo', 'K', 'juliany-maduro-torpedo-cigar-single', 'Juliany', 'Maduro Torpedo', 18.5, 6, 52, 'torpedo', 2, 'Dark', ['Creamy']],
    ['juliany-corojo-torpedo', 'K', 'juliany-corojo-torpedo-cigar-single', 'Juliany', 'Corojo Torpedo', 18.5, 6, 52, 'torpedo', 2, null, ['Spicy']],
    ['zino-short-torpedo', 'D', 'zino-nicaragua-short-torpedo', 'Zino', 'Nicaragua Short Torpedo', 19, 4, 52, 'torpedo', 2, null, ['Woody', 'Earthy', 'Spicy']],
    ['quorum-double-gordo', 'K', 'single-quorum-maduro-double-gordo-cigar', 'Quorum', 'Maduro Double Gordo', 23.25, 6, 60, 'parejo', 2.5, 'Dark', ['Earthy', 'Sweet', 'Spicy']],
    ['regius-grandido', 'D', 'regius-grandido', 'Regius', 'Grandido', 24, 7, 47, 'parejo', 2, null, []],
    ['plasencia-reserva', 'D', 'plasencia-reserva-original-robusto', 'Plasencia', 'Reserva Original Robusto', 25, 4.75, 52, 'parejo', 1, null, ['Nutty', 'Sweet', 'Woody']],
    ['la-galera-perfecto', 'D', 'la-galera-gavillero-maduro-perfecto', 'La Galera', 'Gavillero Maduro Perfecto', 25, 6, 48, 'perfecto', 2, 'Dark', ['Spicy', 'Earthy', 'Sweet']],
    ['lfd-chiselito', 'S', 'flor-dominicana-double-ligero-chiselito-single-cigar-p-4183.html', 'La Flor Dominicana', 'Double Ligero Chiselito', 25.13, 5, 44, 'chisel', 3, null, ['Earthy', 'Spicy', 'Sweet'], 'la-flor-dominicana.png'],
    ['viva-la-vida-diadema', 'K', 'aj-fernandez-viva-la-vida-diadema-limited-edition-single', 'A.J. Fernandez', 'Viva La Vida Diadema', 25.5, 6.5, 52, 'perfecto', 2.5, 'Dark', ['Spicy', 'Earthy']],
    ['diadem-petit-belicoso', 'D', 'chateau-diadem-petit-belicoso', 'Château Diadem', 'Petit Belicoso', 26, 4, 55, 'belicoso', 2, null, ['Sweet', 'Earthy', 'Nutty', 'Creamy']],
    ['tatuaje-belle-encre', 'D', 'tatuaje-10th-anniversary-belle-encre-perfecto', 'Tatuaje', '10th Anniversary Belle Encre', 26, 5.375, 48, 'perfecto', 3, null, ['Earthy', 'Sweet', 'Nutty'], 'tatuaje.png'],
    ['upmann-coronas-j', 'D', 'h-upmann-coronas-j-tubes', 'H. Upmann', 'Coronas J (tube)', 26, 4.5, 36, 'parejo', 1, null, []],
    ['pdr-vinyet-belicoso', 'K', 'pdr-el-vinyet-2024-belicoso-fino-dominican-cigar-single', 'PDR', 'El Vinyet 2024 Belicoso Fino', 26.25, 6.5, 52, 'belicoso', 2, 'Dark', ['Woody', 'Spicy', 'Earthy', 'Nutty']],
    ['cuaba-divinos', 'D', 'cuaba-divinos', 'Cuaba', 'Divinos', 26.5, 4, 43, 'perfecto', 2, null, [], 'cuaba.png', 'size-photo-perfecto-petit-bouquet.png'],
    ['oliva-v-lancero', 'D', 'oliva-serie-v-lancero', 'Oliva', 'Serie V Lancero', 27, 7, 38, 'parejo', 3, null, ['Earthy', 'Sweet', 'Spicy'], 'oliva.png'],
    ['west-tampa-white', 'D', 'west-tampa-tobacco-co-white-robusto', 'West Tampa Tobacco Co.', 'White Robusto', 27, 5, 50, 'parejo', 2, null, ['Creamy', 'Spicy']],
    ['avo-classic-toro', 'K', 'avo-classic-no-2-toro-cigar-single', 'AVO', 'Classic No. 2 Toro', 27.25, 6, 50, 'parejo', 1, null, ['Creamy']],
    ['tabernacle-torpedo', 'D', 'foundation-the-tabernacle-torpedo', 'Foundation', 'The Tabernacle Torpedo', 29, 4.5, 52, 'torpedo', 3, 'Dark', []],
    ['fuente-858', 'D', 'arturo-fuente-gran-reserva-8-5-8', 'Arturo Fuente', 'Gran Reserva 8-5-8', 29, 6, 47, 'parejo', 2, null, ['Creamy', 'Woody', 'Sweet', 'Earthy'], 'arturo-fuente.png', 'size-photo-parejo-presidente.png'],
    ['fuente-chateau', 'D', 'arturo-fuente-chateau-fuente-nt', 'Arturo Fuente', 'Chateau Fuente', 31, 4.5, 50, 'parejo', 1, null, ['Creamy', 'Woody', 'Nutty', 'Sweet'], 'arturo-fuente.png'],
    ['my-father-ct-toro', 'K', 'my-father-connecticut-toro-cigar-single', 'My Father', 'Connecticut Toro', 31.25, 6.25, 54, 'parejo', 2, null, ['Creamy', 'Nutty']],
    ['partagas-shorts', 'D', 'partagas-shorts', 'Partagás', 'Shorts', 32, 4.375, 42, 'parejo', 3, null, [], 'partaga-s.png'],
    ['por-larranaga-petit', 'D', 'por-larranaga-petit-coronas', 'Por Larrañaga', 'Petit Coronas', 32, 5.125, 42, 'parejo', 1, null, ['Creamy']],
    ['oliva-melanio-2026', 'K', 'oliva-serie-v-melanio-edicin-ao-2026-perfecto-cigar-single', 'Oliva', 'Serie V Melanio Edición Año 2026', 32.5, 5.75, 54, 'perfecto', 2.5, null, ['Woody', 'Earthy', 'Nutty', 'Spicy', 'Creamy'], 'oliva.png'],
    ['aging-room-maestro', 'D', 'aging-room-quattro-maestro', 'Aging Room', 'Quattro Maestro', 36, 6, 52, 'torpedo', 3, null, ['Sweet', 'Spicy', 'Earthy', 'Woody']],
    ['montecristo-no-4', 'D', 'montecristo-no-4', 'Montecristo', 'No. 4', 37, 5.125, 42, 'parejo', 2, null, [], 'montecristo.png', 'size-photo-parejo-petit-corona.png'],
    ['perdomo-10th-maduro', 'K', 'perdomo-10th-anniversary-maduro-super-toro-cigar-single', 'Perdomo', '10th Anniversary Maduro Super Toro', 38, 6, 60, 'parejo', 2.5, 'Dark', ['Earthy', 'Sweet', 'Spicy', 'Creamy'], 'perdomo.webp'],
    ['ryj-short-churchill', 'K', 'romeo-y-julieta-short-churchill-cuban-cigar', 'Romeo y Julieta', 'Short Churchill', 41, 4.875, 50, 'parejo', 2, null, [], 'romeo-y-julieta.png'],
    ['hoyo-petit-robusto', 'D', 'hoyo-de-monterrey-petit-robusto', 'Hoyo de Monterrey', 'Petit Robusto', 42, 4, 50, 'parejo', 1, null, [], null, 'size-photo-parejo-petit-robusto.png'],
    ['davidoff-short-perfecto', 'D', 'dominican-davidoff-short-perfecto', 'Davidoff', 'Aniversario Short Perfecto', 42, 4.875, 52, 'perfecto', 1, 'Light', ['Earthy', 'Nutty', 'Spicy'], 'davidoff.png'],
    ['bolivar-belicosos', 'K', 'bolivar-belicosos-finos-cuban-cigar', 'Bolívar', 'Belicosos Finos', 42, 5.5, 52, 'belicoso', 3, null, [], 'boli-var.png', 'size-photo-belicoso-campana.png'],
    ['cuaba-exclusivos', 'D', 'cuaba-exclusivos', 'Cuaba', 'Exclusivos', 48, 5.75, 46, 'perfecto', 2, null, [], 'cuaba.png', 'size-photo-perfecto-exquisito.png'],
    ['my-father-bijou', 'D', 'my-father-le-bijou-1922-torpedo-box-pressed', 'My Father', 'Le Bijou 1922 Torpedo', 53, 6.125, 52, 'torpedo', 3, null, []],
    ['foundation-salomon', 'K', 'foundation-cigars-10-year-aniversario-salomon-cigar-limited-edition-single', 'Foundation', '10 Year Aniversario Salomon', 53.5, 7, 58, 'perfecto', 2.5, 'Dark', ['Sweet', 'Earthy', 'Woody', 'Spicy']],
    ['oliva-year-snake', 'D', 'oliva-year-of-the-snake', 'Oliva', 'Year of the Snake Churchill', 54, 7, 50, 'parejo', 3, 'Dark', ['Sweet', 'Creamy', 'Earthy', 'Spicy'], 'oliva.png'],
    ['millennium-piramides', 'D', 'piramides-millennium-blend', 'Davidoff', 'Millennium Blend Piramides', 61, 6.125, 52, 'pyramid', 2.5, null, ['Earthy'], 'davidoff.png'],
    ['davidoff-special-t', 'D', 'special-t', 'Davidoff', "Aniversario Special 'T'", 62, 6, 52, 'pyramid', 1, 'Light', [], 'davidoff.png'],
    ['yamasa-piramides', 'D', 'davidoff-yamasa-piramides', 'Davidoff', 'Yamasá Piramides', 63, 6.125, 52, 'pyramid', 3, null, ['Spicy', 'Sweet'], 'davidoff.png'],
    ['padron-1964-torpedo', 'D', 'padron-1964-anniversary-torpedo', 'Padrón', '1964 Anniversary Torpedo', 63, 6, 52, 'torpedo', 3, null, ['Sweet', 'Earthy', 'Nutty', 'Woody'], 'padro-n.jpg'],
    ['davidoff-double-r', 'K', 'single-davidoff-aniversario-series-double-r-cigar', 'Davidoff', "Aniversario Double 'R'", 67.25, 7.5, 50, 'parejo', 1, 'Light', ['Earthy', 'Spicy'], 'davidoff.png'],
    ['lfd-andalusian-bull', 'D', 'la-flor-dominicana-andalusian-bull', 'La Flor Dominicana', 'Andalusian Bull', 68, 6.5, 64, 'perfecto', 3, null, [], 'la-flor-dominicana.png'],
    ['davidoff-no-1-2023', 'D', 'aniversario-no-1-2023-limited-edition', 'Davidoff', 'Aniversario No. 1 (2023)', 100, 8.667, 48, 'parejo', 2, null, [], 'davidoff.png'],
    ['hoyo-double-coronas', 'D', 'hoyo-de-monterrey-double-coronas', 'Hoyo de Monterrey', 'Double Coronas', 106, 7.625, 49, 'parejo', 1, null, ['Creamy'], null, 'size-photo-parejo-double-corona.png'],
    ['davidoff-salomones', 'D', 'davidoff-royal-salomones', 'Davidoff', 'Royal Salomones', 168, 8.25, 57, 'perfecto', 2, null, [], 'davidoff.png']
  ];
  const PICKS = ROWS.map(r => { const [id, s, page, brand, name, price, len, ring, shape, strength, leaf, flav, logo, photo] = r;
    return { id, brand, name, price, len, ring, shape, strength, leaf, flav, mins: Math.round(len * ring * 0.24 / 5) * 5, shop: SHOPS[s].name, url: SHOPS[s].url + page,
      img: photo ? 'assets/humidor/cigars/' + photo : 'assets/humidor/picks/' + id + '.webp', logo: logo ? 'assets/humidor/logos/brand-logo-' + logo : null }; });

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
  root.HumidorPicks = { CHECKED, PICKS, match, money, strengthWord };
})(globalThis);
