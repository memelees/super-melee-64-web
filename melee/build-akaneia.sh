#!/usr/bin/env bash
# Run inside a prepared Melee3D build directory after build-game.sh.
set -eo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
test -f local/native/vm/m3d_native_calls.c || {
    echo 'The sibling mac-runtime directory is required for the optional Akaneia VM.' >&2
    exit 1
}
# The simulation never outputs the desktop game's audio mix. Don't access
# character sound banks from the supplied disc.
python3 -B - <<'PYTHON'
from pathlib import Path
path = Path('local/src/pc/m3d_akaneia.c')
source = path.read_text()
start = source.index('static void audio_loaded(')
end = source.index('static struct Actor* actor(HSD_GObj* object)\n{',start)
path.with_name('m3d_akaneia_web.c').write_text(source[:start]+
    'void m3d_akaneia_audio_load(void) {}\n'+source[end:])
PYTHON
args=()
for f in src/pc/m3d_{akaneia_web,effects,engine_calls,hitboxes,items,math,scene,targets}.c native/vm/{gw_ppc,gw_mex_ftfunction,m3d_vm}.c; do
    args+=(--source "$f")
done
./compile "${args[@]}"
python3 -B "$here/wasm-abi.py"
./compile --source native/vm/m3d_wasm_calls.c --source native/vm/m3d_wasm_memory.c
