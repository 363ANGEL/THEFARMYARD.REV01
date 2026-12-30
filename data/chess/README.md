# Chess feed

One file per chess.com tournament: `assets/chess/<tournament-id>.json`, written by
`tools/chess_feed.py` through `.github/workflows/chess-feed.yml`, twice a day. The Farmyard reads it;
nothing there is edited by hand. It lives in `assets/` because `data/` is kept off the live site.

To follow a tournament, add its chess.com link to `tools/chess_tournaments.txt`.

```json
{
  "tournament": "https://www.chess.com/tournament/...",
  "updated": "2026-12-28T06:00:00Z",
  "name": "Farmyard Season Zero",
  "status": "in_progress",
  "days_per_move": 3,
  "standings": [
    { "username": "henrietta", "rank": 1, "score": 4.5, "tie_break": 9.25,
      "played": 5, "won": 4, "drawn": 1, "lost": 0 }
  ],
  "games": [
    { "url": "https://www.chess.com/game/daily/1", "round": 1,
      "white": "billy", "black": "henrietta", "fen": "full FEN string",
      "turn": "black", "move_by": "2026-12-29T21:00:00Z", "result": null }
  ]
}
```

- `status`: `registration`, `in_progress` or `finished`. A finished file is not rewritten.
- `turn`: `white`, `black`, or `null` once the game is over. `move_by` is also `null` on vacation.
- `result`: `null` while in play, else `white`, `black` or `draw`.
- With more than one round, `score` is from the last round the player reached and further-placed players rank first; `played`, `won`, `drawn` and `lost` count every round.
- `username` is lower case; match it to `member.chesscom_username` ignoring case.
- chess.com refreshes this data at most every 12 hours, so show `updated` near the boards.
