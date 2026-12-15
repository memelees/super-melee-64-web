#!/usr/bin/env bash
# Build the web engine in a separate, clean checkout. No game files required.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
target=${1:?Provide a new directory outside the project for the engine checkout}
revision=$(sed -n "s/^REVISION = '\([0-9a-f]*\)'$/\1/p" "$here/prepare.py")
[[ ${#revision} == 40 ]]
command -v emmake >/dev/null || { echo 'Activate Emscripten 3.1.64 first.' >&2; exit 1; }
mkdir "$target"
cd "$target"
git init -q
git remote add origin https://github.com/zalo/sm64coopdx.git
git fetch --quiet --depth 1 origin "$revision"
git checkout --quiet --detach FETCH_HEAD
git submodule update --init --depth 1 lib/lua/lua-5.3.6
python3 -B "$here/prepare.py" "$PWD"
args=(TARGET_WEB=1 TARGET_RPI=0 DEBUG_INFO_LEVEL=0 VERSION=us)
if [[ $(uname -s) = Darwin ]]; then
  emmake gmake "${args[@]}" HOST_OS=Linux CPP="clang -E -P -x c" -j"${JOBS:-8}"
else
  emmake make "${args[@]}" -j"${JOBS:-$(nproc)}"
fi
echo "Set ADVENTURE_BUILD=$PWD/build/us_pc for the static build."
