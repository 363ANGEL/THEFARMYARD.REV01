Engine for the Doom room (doom.html, doom-room.js, doom-touch.js). Not a page of its own.

FILES
- doom.js, doom.wasm   the game engine, built from ./source by ./build.sh
- freedoom1.wad        Freedoom Phase 1 v0.13.0 (BSD 3-clause, see FREEDOOM.COPYING.txt)
- source/              the complete source of doom.js and doom.wasm: WebDOOM (https://github.com/AzazelN28/web-doom,
                       commit 89a712b1, GPL-2.0, see COPYING.txt) plus the Farmyard changes below
- patches/             the Farmyard changes on their own, as one diff against WebDOOM 89a712b1
- build.sh             rebuilds doom.js and doom.wasm from ./source (Emscripten 3.1.6, SDL 2.0.20; needs the internet)

GPL-2.0: doom.js and doom.wasm are covered by it. The source that produced them is in ./source in this repository;
anyone who is given the binaries can be given that folder. If you change ./source, run build.sh and commit the new
binaries in the same commit, so the source and the binaries always match.

WHAT THE FARMYARD CHANGED (all in patches/webdoom-89a712b-farmyard.patch)
- src/v_trans.h: "enum" becomes "typedef enum" (one-word compile fix).
- CMakeLists.txt: -s INVOKE_RUN=0, so the engine does not start itself; the page calls Module._start() once the
  WAD is in place.
- src/doom/g_game.c:
    every weapon the game has, and full ammo (200 bullets, 50 shells, 300 cells, 50 rockets), at every spawn,
    with the chaingun already in hand so players see they have more than the pistol
    (no plasma gun or BFG in shareware, super shotgun only in Doom II);
    _FY_Stat(n)   live run stats for the page: 0 kills, 1 items, 2 secrets, 3 level time in tics (35 a second),
                  4-6 the map's totals (kills, items, secrets), 7 = 1 while a level is being played for real
                  (not menus, intermission or a title demo), 8 health, 9 = 1 while the player is dead, else -1
    _FY_EndRun()  ends the run and drops back to the title screen (used at the time limit); does nothing unless
                  a level is being played for real
    _FY_SetMute(m) 1 silences all sound (music and effects), 0 restores it (sdl_mixer/mixer.c); the game carries on.
    music is mixed at a tenth of its original level (opl/opl_sdl.c) and sound effects at half (sdl_mixer/mixer.c).
    the up and down arrow keys also move forward and back, as well as W and S (G_BuildTiccmd).
The page starts a game with Module._G_InitNew(skill, episode, map), skipping the game's own menus.

Events the engine already sent before the Farmyard touched it, and the page listens for (document.addEventListener):
G_InitNew {skill, episode, map}, G_DoLoadLevel {mapname},
G_DoCompleted {mapname, killcount, maxkills, itemcount, maxitems, secretcount, maxsecret, leveltime, partime},
P_KillMobj (player death) {mapname, source}.

KEYS in this build: W/S or up/down arrows move, A and D sidestep, left and right arrows turn, Q fire, E use, 1 to 7
weapons, Esc menu. Touch: doom-touch.js sends these same keys from an on-screen pad, on touch devices only.

Cheats, saves and the game's own menus are still in the build. Runs on other maps or skills are not scored.
