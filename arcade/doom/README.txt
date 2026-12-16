Engine for the Doom room (doom.html, doom-room.js). Not a page of its own.

- doom.js, doom.wasm: WebDOOM (https://github.com/AzazelN28/web-doom, commit 89a712b1, GPL-2.0, see COPYING.txt),
  compiled with Emscripten 3.1.6, with the one-word fix in v_trans.patch.txt plus three page hooks added 14 Dec 2026:
    _FY_Stat(n)   live run stats for the page: 0 kills, 1 items, 2 secrets, 3 level time in tics, 4-6 the map's totals,
                  7 = 1 while a level is being played, 9 = 1 while the player is dead
    _FY_EndRun()  ends the game and drops back to the title screen (used at the time limit)
    every weapon and full ammo at spawn
  The page starts a game with Module._G_InitNew(skill, episode, map), skipping the game's own menus.
- freedoom1.wad: Freedoom Phase 1 v0.13.0 (BSD 3-clause, see FREEDOOM.COPYING.txt).

Events the page listens for (document.addEventListener): G_InitNew {skill, episode, map}, G_DoLoadLevel {mapname},
G_DoCompleted {mapname, killcount, maxkills, itemcount, maxitems, secretcount, maxsecret, leveltime, partime},
P_KillMobj (player death) {mapname, source}.

Cheats, saves and the game's own menus are still in the build. Runs on other maps or skills are not scored.
