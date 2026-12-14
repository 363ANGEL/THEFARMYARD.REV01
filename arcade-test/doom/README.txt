WebDOOM test build (compiled 13 Dec 2026)

Source: https://github.com/AzazelN28/web-doom at commit 89a712b185ddf23038c272bea4a0922c71e1035d (GPL-2.0, see COPYING.txt)
Change made: one word in src/v_trans.h (see v_trans.patch.txt). Nothing else was modified.
Cheat codes, saves and all menus are still in this build. It is a proof that the port compiles and runs, not a leaderboard-ready build.

## Files
- doom.js, doom.wasm: the compiled game (about 1.4 MB together)
- index.html: minimal test page; logs game events into window.events
- v_trans.patch.txt: the source fix

## To run
1. Put freedoom1.wad next to index.html (from https://github.com/freedoom/freedoom/releases, v0.13.0, about 28 MB).
2. Serve the folder over http (GitHub Pages works; opening the file directly does not).
3. The page loads the WAD, then calls Module._start(). The game does not start on its own.

## Events the page receives (document.addEventListener)
- G_InitNew: { skill, episode, map } when a game starts
- G_DoLoadLevel: { mapname }
- G_DoCompleted: { mapname, killcount, maxkills, itemcount, maxitems, secretcount, maxsecret, leveltime, partime } (times in seconds)
- P_KillMobj: fires when the PLAYER dies; { mapname, source } where source is what killed them

## Verified in headless Chrome
- Game boots, renders and plays the attract demo with Freedoom Phase 1
- G_InitNew and G_DoLoadLevel reached the page with correct data
- Keyboard input reaches the menus
Not verified: G_DoCompleted (needs a human to finish a level), sound, touch, gamepad.

## How it was built
- Emscripten 3.1.6 (Ubuntu 24.04 package: apt install emscripten)
- emcmake cmake -DCMAKE_BUILD_TYPE=Release <repo> ; emmake make
- Newer Emscripten versions were not tried.
- With -fcommon instead of the patch, clang 15 crashes on sdl_mixer/music.c, so use the patch.

Update 14 Dec 2026: G_DoCompleted was verified in headless Chrome using a separate throwaway build with a forced level exit; that trigger is not in the doom.js/doom.wasm here.
freedoom1.wad is Freedoom Phase 1 v0.13.0 (BSD 3-clause, see FREEDOOM.COPYING.txt).
This folder is a test. Cheats and saves are still enabled. Delete it once the arcade room is built properly.
