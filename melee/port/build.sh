#!/bin/bash
set -e
cd "$(dirname "$0")"
sdk="${MELEE_EMSDK:-$PWD/../campaign/emsdk}"
source "$sdk/emsdk_env.sh" >/dev/null 2>&1
pc="${MELEE_PC:-$PWD/../native-port/local}"
aur="$pc/extern/aurora/lib/dolphin"
flags=(-I"$pc/extern/aurora/include" -I"$pc/src" -I"$pc/src/sdk_include" -DTARGET_PC=1 -DMELEE_PC=1 -DNDEBUG=1 -Wno-everything -ffp-contract=off -fno-fast-math -fsigned-char -fno-strict-aliasing -fwrapv -ftrivial-auto-var-init=zero -O2 -c)
python3 -B prep.py "$pc"
for f in "$aur"/mtx/*.c; do
    emcc "${flags[@]}" -fno-builtin-sinf -fno-builtin-cosf -fno-builtin-tanf -fno-builtin-atanf -include "$pc/src/pc/libm/pc_trig.h" "$f" -o "$(basename "$f" .c).o"
done
for f in "$aur"/os/{OSCache,OSStopwatch}.cpp generated/{OSArena,OSAddress,OSAlloc}.cpp; do
    em++ "${flags[@]}" -std=c++20 -fno-exceptions -fno-rtti "$f" -o "$(basename "$f" .cpp).o"
done
emcc "${flags[@]}" "$pc/src/pc/misc.c" -o misc.o
emcc "${flags[@]}" generated/os.c -o os.o
emcc "${flags[@]}" memory.c -o memory.o
