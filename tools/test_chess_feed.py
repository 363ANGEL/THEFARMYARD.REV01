"""Checks for chess_feed.build(). Run: python tools/test_chess_feed.py"""
import unittest

from chess_feed import build, slug

P = "https://api.chess.com/pub/player/"
TOURNAMENT = {
    "name": "Season Zero", "url": "https://www.chess.com/tournament/season-zero",
    "status": "in_progress", "settings": {"time_control": "1/259200"},
    "players": [{"username": "Billy"}, {"username": "henrietta"}],
}
LIVE = {"url": "g/1", "white": P + "billy", "black": P + "henrietta", "fen": "f1", "turn": "black", "move_by": 86400}
DONE = {"url": "g/2", "fen": "f2", "white": {"username": "Henrietta", "result": "win"},
        "black": {"username": "Billy", "result": "resigned"}}
DRAW = {"url": "g/3", "fen": "f3", "white": {"username": "Billy", "result": "agreed"},
        "black": {"username": "Henrietta", "result": "agreed"}}
GROUP = {"games": [LIVE, DONE, DRAW], "players": [
    {"username": "Billy", "points": 0.5, "tie_break": 1},
    {"username": "Henrietta", "points": 1.5, "tie_break": 2}]}
NOW = "2026-12-30T06:00:00Z"


class Build(unittest.TestCase):
    def test_games_and_standings(self):
        feed = build(TOURNAMENT, [[GROUP]], NOW)
        self.assertEqual((feed["name"], feed["status"], feed["days_per_move"], feed["updated"]),
                         ("Season Zero", "in_progress", 3, NOW))
        live, done, draw = feed["games"]
        self.assertEqual(live, {"url": "g/1", "round": 1, "white": "billy", "black": "henrietta", "fen": "f1",
                                "turn": "black", "move_by": "1970-01-02T00:00:00Z", "result": None})
        self.assertEqual((done["turn"], done["move_by"], done["result"]), (None, None, "white"))
        self.assertEqual(draw["result"], "draw")
        self.assertEqual(feed["standings"][0], {"username": "henrietta", "rank": 1, "score": 1.5, "tie_break": 2,
                                                "played": 2, "won": 1, "drawn": 1, "lost": 0})
        self.assertEqual(feed["standings"][1]["lost"], 1)

    def test_vacation_has_no_deadline(self):
        feed = build(TOURNAMENT, [[{"games": [dict(LIVE, move_by=0)], "players": []}]], NOW)
        self.assertIsNone(feed["games"][0]["move_by"])

    def test_registration_lists_players_with_zeros(self):
        feed = build(dict(TOURNAMENT, status="registration"), [], NOW)
        self.assertEqual(feed["games"], [])
        self.assertEqual([(r["username"], r["rank"], r["score"]) for r in feed["standings"]],
                         [("billy", 1, 0), ("henrietta", 1, 0)])

    def test_later_round_ranks_first(self):
        first = {"games": [], "players": [{"username": "billy", "points": 3, "tie_break": 1},
                                          {"username": "henrietta", "points": 2, "tie_break": 1}]}
        final = {"games": [], "players": [{"username": "henrietta", "points": 0, "tie_break": 0}]}
        feed = build(TOURNAMENT, [[first], [final]], NOW)
        self.assertEqual([r["username"] for r in feed["standings"]], ["henrietta", "billy"])

    def test_swiss_ranks_by_points_even_if_a_player_missed_the_last_round(self):
        first = {"games": [], "players": [{"username": "billy", "points": 3, "tie_break": 1}]}
        final = {"games": [], "players": [{"username": "henrietta", "points": 1, "tie_break": 1}]}
        swiss = dict(TOURNAMENT, settings={"type": "swiss", "time_control": "1/259200"})
        feed = build(swiss, [[first], [final]], NOW)
        self.assertEqual([r["username"] for r in feed["standings"]], ["billy", "henrietta"])

    def test_slug_takes_url_or_id(self):
        self.assertEqual(slug("https://www.chess.com/tournament/season-zero/"), "season-zero")
        self.assertEqual(slug("season-zero"), "season-zero")


if __name__ == "__main__":
    unittest.main()
