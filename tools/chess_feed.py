"""Write assets/chess/<id>.json for each tournament in tools/chess_tournaments.txt.

Reads the chess.com Published Data API only. Format: data/chess/README.md.
"""
import json
import pathlib
import re
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIST = ROOT / "tools" / "chess_tournaments.txt"
OUT = ROOT / "assets" / "chess"
API = "https://api.chess.com/pub/tournament/"
DRAWS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}


def slug(text):
    return text.strip().rstrip("/").split("/")[-1]


def stamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def name_of(side):
    """A player is a profile URL while the game runs, an object once it is over."""
    return (side["username"] if isinstance(side, dict) else slug(side)).lower()


def result_of(game):
    white, black = game["white"], game["black"]
    if not isinstance(white, dict):
        return None
    if white.get("result") == "win":
        return "white"
    if black.get("result") == "win":
        return "black"
    return "draw" if white.get("result") in DRAWS else None


def build(tournament, rounds, now):
    """rounds is a list, one per round, of the round's group documents."""
    games, places = [], {}
    for p in tournament.get("players", []):
        places[p["username"].lower()] = (0, 0, 0)
    for number, groups in enumerate(rounds, 1):
        for group in groups:
            for p in group.get("players", []):
                places[p["username"].lower()] = (number, p.get("points", 0), p.get("tie_break", 0))
            for g in group.get("games", []):
                result = result_of(g)
                turn = None if result else g.get("turn")
                games.append({
                    "url": g["url"], "round": number,
                    "white": name_of(g["white"]), "black": name_of(g["black"]),
                    "fen": g.get("fen"), "turn": turn,
                    "move_by": stamp(g["move_by"]) if turn and g.get("move_by") else None,
                    "result": result,
                })

    # Swiss points are running totals and nobody is knocked out, so the round does not rank.
    if tournament.get("settings", {}).get("type") == "swiss":
        places = {name: (0, points, tie) for name, (_, points, tie) in places.items()}

    standings, previous, rank = [], None, 0
    order = sorted(places.items(), key=lambda kv: (-kv[1][0], -kv[1][1], -kv[1][2], kv[0]))
    for position, (username, place) in enumerate(order, 1):
        if place != previous:
            rank, previous = position, place
        row = {"username": username, "rank": rank, "score": place[1], "tie_break": place[2],
               "played": 0, "won": 0, "drawn": 0, "lost": 0}
        for g in games:
            if g["result"] and username in (g["white"], g["black"]):
                row["played"] += 1
                if g["result"] == "draw":
                    row["drawn"] += 1
                else:
                    row["won" if g[g["result"]] == username else "lost"] += 1
        standings.append(row)

    days = re.fullmatch(r"1/(\d+)", tournament.get("settings", {}).get("time_control", ""))
    return {
        "tournament": tournament["url"], "updated": now,
        "name": tournament["name"], "status": tournament["status"],
        "days_per_move": int(days[1]) // 86400 if days else None,
        "standings": standings, "games": games,
    }


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "farmyard-chess-feed"})
    with urllib.request.urlopen(request, timeout=30) as reply:
        return json.load(reply)


def fetch(tournament_id):
    tournament = get(API + tournament_id)
    rounds = []
    if tournament["status"] != "registration":
        for round_url in tournament.get("rounds", []):
            rounds.append([get(group_url) for group_url in get(round_url).get("groups", [])])
    return build(tournament, rounds, stamp(datetime.now(timezone.utc).timestamp()))


def main():
    lines = LIST.read_text(encoding="utf-8").splitlines()
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        tournament_id = slug(line)
        target = OUT / f"{tournament_id}.json"
        if target.exists() and json.loads(target.read_text(encoding="utf-8")).get("status") == "finished":
            continue
        # Any failed request raises here, so the last good file is left as it was.
        feed = fetch(tournament_id)
        OUT.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(feed, indent=1) + "\n", encoding="utf-8", newline="\n")
        print(f"{tournament_id}: {len(feed['standings'])} players, {len(feed['games'])} games")


if __name__ == "__main__":
    main()
