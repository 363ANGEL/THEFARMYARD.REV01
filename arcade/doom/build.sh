#!/usr/bin/env bash
# Rebuilds doom.js and doom.wasm from ./source (WebDOOM + the Farmyard patch, GPL-2.0).
#
#   arcade/doom/build.sh                    builds in a scratch folder, then copies doom.js and doom.wasm here
#   WORK=/some/dir arcade/doom/build.sh     keeps the toolchain in that folder, so a second run is fast
#
# Needs: bash, git, python3, cmake, make, and the internet (emsdk and SDL are fetched).
# The toolchain is pinned: Emscripten 3.1.6 and SDL 2.0.20. SDL is fetched with git, because
# GitHub's zip archives no longer match the hash that Emscripten 3.1.6 expects for its own SDL port.
# Everything else is in ./source.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="${WORK:-$(mktemp -d)}"
EMSDK_VERSION=3.1.6
SDL_TAG=release-2.0.20
mkdir -p "$WORK"
echo "Working in $WORK"

# 1. Emscripten
if [ ! -x "$WORK/emsdk/emsdk" ]; then
  git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$WORK/emsdk"
fi
( cd "$WORK/emsdk" && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION" )
# shellcheck disable=SC1091
source "$WORK/emsdk/emsdk_env.sh" >/dev/null

# 2. SDL 2.0.20, handed to Emscripten as a local port
if [ ! -d "$WORK/SDL" ]; then
  git clone --depth 1 --branch "$SDL_TAG" https://github.com/libsdl-org/SDL.git "$WORK/SDL"
fi
export EMCC_LOCAL_PORTS="sdl2=$WORK/SDL"

# 3. Build from a copy: the project's CMake writes its output next to its sources.
rm -rf "$WORK/src" "$WORK/build"
cp -r "$HERE/source" "$WORK/src"
mkdir "$WORK/build"
( cd "$WORK/build" && emcmake cmake "$WORK/src" -DCMAKE_BUILD_TYPE=Release && emmake make -j"$(nproc)" )

cp "$WORK/src/doom.js" "$WORK/src/doom.wasm" "$HERE/"
sha256sum "$HERE/doom.js" "$HERE/doom.wasm"
