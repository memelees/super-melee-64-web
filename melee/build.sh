#!/usr/bin/env bash
# Build from pinned source only. Use a fresh working directory per build.
set -eo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?Provide a new scratch directory}
export MELEE_EMSDK="${MELEE_EMSDK:-${EMSDK:?Activate Emscripten 3.1.64 first}}"
if [[ -z "${LLVM_ROOT:-}" ]]; then
  export LLVM_ROOT="$(brew --prefix llvm@22)"
fi
test -x "$LLVM_ROOT/bin/clang++"
mkdir "$dest"
cd "$dest"
fetch_revision() {
    local name="$1" url="$2" key="$3" rev
    rev=$(sed -n "s/^$key = '\([0-9a-f]*\)'$/\1/p" "$here/public-sources.py")
    [[ ${#rev} == 40 ]]
    git init -q "$name"
    git -C "$name" fetch --quiet --depth 1 --filter=blob:none "$url" "$rev"
}
if [[ -z "${ROYALE_REPO:-}" ]]; then
    fetch_revision royale-src https://github.com/memelees/smash-royale.git ROYALE
    ROYALE_REPO=$PWD/royale-src
fi
if [[ -z "${MELEE_REPO:-}" ]]; then
    fetch_revision pc-src https://github.com/999sian/melee-pc.git ENGINE
    MELEE_REPO=$PWD/pc-src
fi
python3 -B "$here/public-sources.py" "$ROYALE_REPO" "$MELEE_REPO" sources
GAME_HOOK="$here/hook.py" "$here/build-game.sh" sources/melee-pc "$PWD"
"$here/build-akaneia.sh"
cp "$here/headless.c" local/src/pc/
./compile --source src/pc/headless.c --source src/pc/discfont.c --source src/pc/region.c
cp -R "$here/port" port
MELEE_PC="$PWD/local" ./port/build.sh
source "$MELEE_EMSDK/emsdk_env.sh" >/dev/null 2>&1
game=local/build/browser/game/src
emcc --js-library "$here/platform.js" @game.rsp @akaneia.rsp dvd.o \
    "$game"/pc/{headless,region,discfont}.o port/*.o -O1 \
    -sEMULATE_FUNCTION_POINTER_CASTS=1 -sSTACK_SIZE=8388608 -sINITIAL_MEMORY=335544320 \
    -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sEXIT_RUNTIME=0 -sASSERTIONS=0 \
    -sMODULARIZE=1 -sEXPORT_NAME=MeleeRuntime -sEXPORTED_FUNCTIONS=_battleInit,_battleBuffer,_battleStep,_battleNet,_battleSync,_battleEnvironment,_battleItems,_battlePickup,_battleSettle,_battleCompanion,_worldBuffer,_worldInit,_worldStep,_worldDrop,_campaignInit,_campaignSlots,_campaignState,_campaignOrigin,_campaignItems \
    -sEXPORTED_RUNTIME_METHODS=FS,HEAPF32 -sERROR_ON_UNDEFINED_SYMBOLS=1 -Wl,--error-limit=0 -o battle.js
echo "Set MELEE_BUILD=$PWD to use this build."
