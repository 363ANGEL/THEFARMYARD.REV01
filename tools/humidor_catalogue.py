#!/usr/bin/env python3
"""Build assets/humidor/humidor-cigars.json, the bigger half of the Roll your own picker, from the merged shop catalogue.

    python tools/humidor_catalogue.py <P15.022 CIGAR CATALOGUE REV.01.json>

The catalogue lives in 0.0-WORKSPACE\\P15.HUMIDOR\\0.1 OUT. The 61 hand-picked cigars stay in fy.cigar and are not
repeated here (SAME lists the ones the catalogue also holds). In stock or not does not matter (RAY, 25 Dec); a row
says which it was. No photos are taken: the picker draws these cigars to size.

A cigar shows when at least 60% of its details are known (RAY, 25 Dec). The details are the six the picker asks about:
price, size, shape, strength, wrapper leaf and flavour, so four of the six. A missing one is left out of the row and
the card says "not known"; it is never guessed.

Price is a single where a shop sells one, else the cheapest pack divided by its count, and "pack" says how many you
have to buy. A pack of unknown size gives no price. "mins" is only there when the size is missing and a shop states
the smoking time; otherwise the picker works it out from the size.
Strength, leaf and flavour are the shops' own words put on the picker's scales, not tasting notes.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "assets" / "humidor" / "humidor-cigars.json"  # not data/: _config.yml keeps that off the live site
SHOP = {"the-tobacconist.co.uk": "The Tobacconist", "simplycigars.co.uk": "Simply Cigars"}
DETAILS = 6
STRENGTH = {"Mild": 1, "Mild to Medium": 1.5, "Medium": 2, "Medium to Full": 2.5, "Full": 3}
LOGO = {"Alec Bradley": "alec-bradley.jpg", "Arturo Fuente": "arturo-fuente.png", "Bolivar": "boli-var.png",
        "Camacho": "camacho.png", "Cohiba": "cohiba.png", "Cuaba": "cuaba.png", "Davidoff": "davidoff.png",
        "Drew Estate": "drew-estate.png", "La Flor Dominicana": "la-flor-dominicana.png",
        "Montecristo": "montecristo.png", "My Father": "my-father.png", "Oliva": "oliva.png",
        "Padrón": "padro-n.jpg", "Partagas": "partaga-s.png", "Perdomo": "perdomo.webp",
        "Rocky Patel": "rocky-patel.png", "Romeo y Julieta": "romeo-y-julieta.png",
        "Sancho Panza": "sancho-panza.png", "Tatuaje": "tatuaje.png"}
# Shop word -> the picker's six flavours, following the flavour wheel (FLAV_WHEEL in humidor-roll.js).
# Words with no home on the wheel (floral, citrus, coconut) are left out rather than forced.
FLAVOUR = {"cream": "Creamy", "nuts": "Nutty", "cedar": "Woody", "wood": "Woody", "oak": "Woody", "bread": "Woody",
           "spice": "Spicy", "pepper": "Spicy", "anise": "Spicy", "cocoa": "Sweet", "chocolate": "Sweet",
           "fruit": "Sweet", "honey": "Sweet", "caramel": "Sweet", "molasses": "Sweet", "vanilla": "Sweet",
           "earth": "Earthy", "coffee": "Earthy", "leather": "Earthy", "hay": "Earthy", "mineral": "Earthy",
           "smoke": "Earthy"}
# Already in the hand-picked 61, judged by name and size.
SAME = set("""joya.de.nicaragua.antano.1970.coronet camacho.connecticut.machitos curivari.buenaventura.picadores.corona
chinchalero.picadillos chinchalero.novillo.torpedo regius.media.half.corona davidoff.winston.churchill.belicoso
oliva.serie.g.special.g.aged.cameroon zino.nicaragua.short.torpedo regius.grandido plasencia.reserva.original.robusto
la.flor.dominicana.double.ligero.chiselito tatuaje.10th.anniversary.belle.encre.perfecto h.upmann.coronas.j.tubo
cuaba.divinos oliva.serie.v.lancero arturo.fuente.chateau.fuente my.father.connecticut.toro partagas.shorts
aging.room.quattro.nicaragua.maestro perdomo.10th.anniversary.maduro.super.toro romeo.y.julieta.short.churchill
davidoff.aniversario.short.perfecto bolivar.belicosos.finos cuaba.exclusivos
my.father.le.bijou.1922.torpedo.box.pressed padron.1964.anniversary.torpedo.natural
la.flor.dominicana.andalusian.bull drew.estate.liga.privada.no.9.coronet por.larranaga.petit.coronas
oliva.serie.v.melanio.edicion.ano.2026.perfecto montecristo.no.4 hoyo.de.monterrey.petit.robusto
hoyo.de.monterrey.double.coronas""".split())
SHAPES = [("chisel", r"chisel"), ("pyramid", r"p[iy]r[aá]mid"), ("belicoso", r"belicoso"), ("torpedo", r"torped"),
          ("perfecto", r"perfecto|diadema|salomon|double figurado")]
# Names that promise a shape the size label does not settle: leave the shape unstated.
UNSURE = re.compile(r"figurado|shark|culebra", re.I)


def plain(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def shape_of(r):
    for text in (plain(r["name"]), plain(r["vitola"] or "")):
        for shape, pattern in SHAPES:
            if re.search(pattern, text):
                return shape
    if not r["vitola"]:
        return "parejo" if re.search(r"robusto|toro\b|corona\b|churchill|gordo|panatela|lancero", plain(r["name"])) else None
    return None if UNSURE.search(r["vitola"] + " " + r["name"]) else "parejo"


def leaf_of(r):
    """Light, Medium or Dark from the wrapper's trade name; None when it is not given or could be either."""
    w = plain(r["wrapper"] or "")
    if re.search(r" or |barber|candela", w):
        return None
    text = w or plain(r["name"])
    if re.search(r"maduro|oscuro|broadleaf|san andres|negro|negrito|arapiraca|mata.?fina|\bdark\b", text):
        return None if re.search(r"shade", text) else "Dark"
    if not w:   # only the plain words in a name are safe
        return "Light" if re.search(r"connecticut|\bclaro\b", text) else None
    if re.search(r"habano|corojo|sumatra|cameroon|criollo|sun.?grown|rosado|colorado", text):
        return "Medium"
    return "Light" if re.search(r"connecticut|shade|claro", text) else None


def offer_of(r):
    singles = [o for o in r["offers"] if o["unit"] == "single" and o["cigars"] == 1 and o["price_gbp"]]
    if singles:
        return min(singles, key=lambda o: (o["stock"] != "in_stock", o["price_gbp"]))
    packs = [o for o in r["offers"] if o["unit"] == "pack" and (o["cigars"] or 0) > 1 and o["price_per_cigar_gbp"]]
    return min(packs, key=lambda o: o["price_per_cigar_gbp"]) if packs else None


def short_name(r):
    brand, name = r["brand"], r["name"].strip()
    for b in (brand, brand.replace("AJ ", "A.J. ")):
        if plain(name).startswith(plain(b) + " ") and len(plain(b)) == len(b):
            return name[len(b):].lstrip(" -–")
    return name


def row_of(r):
    offer, sized = offer_of(r), r["length_in"] and r["ring_gauge"]
    known = {"price_gbp": offer and offer["price_per_cigar_gbp"], "len_in": r["length_in"] if sized else None,
             "shape": shape_of(r), "strength": STRENGTH.get(r["strength"]), "leaf": leaf_of(r),
             "flavours": sorted({FLAVOUR[f] for f in r["flavours"] if f in FLAVOUR}) or None}
    link = offer or r["offers"][0]
    smoke = r["smoke_time_min"] if not sized and "smoke_time_min" not in r["not_published_by_a_shop"] else None
    row = {"id": "c." + r["id"], "brand": r["brand"], "name": short_name(r), **known,
           "pack": offer["cigars"] if offer and offer["cigars"] > 1 else None, "ring": r["ring_gauge"] if sized else None,
           "mins": round(sum(smoke) / len(smoke) / 5) * 5 if smoke else None, "shop": SHOP[link["shop"]],
           "url": link["url"], "logo": LOGO.get(r["brand"]), "in_stock": link["stock"] == "in_stock",
           "checked_on": link["read_on"]}
    return sum(v is not None for v in known.values()), {k: v for k, v in row.items() if v is not None}


def main():
    rows = [r for r in json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))["cigars"] if r["kind"] == "cigar"]
    out, seen, left_out = [], set(), {"under 60% known": 0, "hand picked": 0, "possible duplicate": 0, "not one cigar": 0}
    for r in rows:
        known, row = row_of(r)
        if known < 0.6 * DETAILS:
            left_out["under 60% known"] += 1
        elif r["id"] in SAME:
            left_out["hand picked"] += 1
        elif any(d["id"] in seen or d["id"] in SAME for d in r["possible_duplicates"]):
            left_out["possible duplicate"] += 1
        elif "culebra" in r["id"]:   # three cigars twisted together, priced as one
            left_out["not one cigar"] += 1
        else:
            seen.add(r["id"])
            out.append(row)
    out.sort(key=lambda c: (c.get("price_gbp", 1e9), c["id"]))
    OUT.write_text("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in out) + "\n]\n",
                   encoding="utf-8")
    print(len(rows), "cigars in the catalogue;", len(out), "written; left out:", left_out)


if __name__ == "__main__":
    main()
