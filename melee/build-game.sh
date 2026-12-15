#!/usr/bin/env bash
# Build the local Melee3D source tree as a single-threaded game object set.
# Usage: MELEE_EMSDK=/path/to/emsdk LLVM_ROOT=/path/to/llvm-22 \
#   ./build-game.sh /path/to/build/native-proof/melee-pc /empty/output
# GAME_HOOK points to an optional local Python patch script run in the output
# directory before compilation. Other objects: ./compile --source src/pc/foo.c
set -eo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="$(cd "${1:?melee-pc source directory required}" && pwd)"
out="${2:?build output directory required}"
sdk="${MELEE_EMSDK:-${EMSDK:-$here/../campaign/emsdk}}"
export MELEE_EMSDK="$(cd "$sdk" && pwd)"
export PYTHONDONTWRITEBYTECODE=1
if [[ -n "${GAME_HOOK:-}" ]]; then
    hook="$(cd "$(dirname "$GAME_HOOK")" && pwd)/$(basename "$GAME_HOOK")"
fi
mkdir -p "$out"
cd "$out"
if [[ -e local || -e compile || -e game.rsp || -e dvd.c || -e dvd.o ]]; then
    echo "Build files already exist in $PWD. Choose a fresh output directory." >&2
    exit 1
fi
source "$MELEE_EMSDK/emsdk_env.sh" >/dev/null 2>&1
mkdir -p local/{tools,platforms,native,extern/aurora}
cp -R "$src/src" local/
cp -R "$src/tools/browser" local/tools/
cp -R "$src/platforms/browser" local/platforms/
cp -R "$src/extern/aurora/include" local/extern/aurora/
mkdir -p local/extern/aurora/lib/dolphin
cp -R "$src/extern/aurora/lib/dolphin/"{mtx,os} local/extern/aurora/lib/dolphin/
if [[ -d "$src/../mac-runtime" ]]; then
    cp -R "$src/../mac-runtime" local/native/vm
fi
python3 - <<'PY'
from pathlib import Path
def patch(name, substitutions):
    path = Path('local', name)
    text = path.read_text()
    for original, changed, count in substitutions:
        if text.count(original) != count:
            raise SystemExit(f'Melee3D sources differ from expected version in {name}: {original}')
        text = text.replace(original, changed)
    path.write_text(text)
extra = "    sources.append(ROOT / 'src/pc/vtxarray.c')"
patch('tools/browser/compile_game.py', [
    ("'-pthread', ", '', 2),
    ("'-DTARGET_PC=1'", "'-DM3D_THEATER_ENABLED=0', '-DTARGET_PC=1'", 1),
    ("'-Iextern/aurora/include'", "'-Inative/vm', '-Iextern/aurora/include'", 1),
    (extra, extra + """
    if (ROOT / 'src/pc/m3d_env.c').exists():
        sources.append(ROOT / 'src/pc/m3d_env.c')
    for sub in ('world','libm'):
        sources.extend(sorted((ROOT / 'src/pc' / sub).glob('*.c')))""", 1),
])
# The larger in-memory IfAll.usd needs a larger resident-file allocation.
patch('src/melee/lb/lbheap.c', [
    ('LbHeapKind_Seq, 0x4F8800', 'LbHeapKind_Seq, 0x800000', 1),
])
patch('src/pc/world/m3d_reference.c', [
    ('#ifndef _WIN32\n', '#if !defined(_WIN32) && !defined(__EMSCRIPTEN__)\n', 2),
])
PY
if [[ -n "${hook:-}" ]]; then python3 "$hook"; fi
# Record the absolute SDK location for incremental builds from a fresh shell.
{
    printf '#!/usr/bin/env bash\nset -e\nexport MELEE_EMSDK=%q LLVM_ROOT=%q\n' \
        "$MELEE_EMSDK" "${LLVM_ROOT:-/opt/homebrew/opt/llvm@22}"
    cat <<'SH'
cd "$(dirname "$0")/local"
source "$MELEE_EMSDK/emsdk_env.sh" >/dev/null 2>&1
exec python3 -B tools/browser/compile_game.py --jobs "${JOBS:-7}" "$@"
SH
} >compile
chmod +x compile
python3 "$here/dvd-worker.py" local/platforms/browser/dvd.c dvd.c
emcc -Ilocal/extern/aurora/include -Ilocal/src -Ilocal/src/sdk_include \
    -DTARGET_PC=1 -DMELEE_PC=1 -O2 -Wno-everything -c dvd.c -o dvd.o
python3 local/tools/browser/build_lower.py
./compile
python3 - <<'PY'
from pathlib import Path
import json, shlex
base = Path('local/build/browser/game').resolve()
report = json.loads((base / 'report.json').read_text())
objects = [base / Path(r['source']).with_suffix('.o') for r in report if r['status']=='passed']
if not objects or len(objects)!=len(report) or not all(p.is_file() for p in objects):
    raise SystemExit('Missing game objects')
Path('game.rsp').write_text(''.join(shlex.quote(str(p))+'\n' for p in objects))
PY
