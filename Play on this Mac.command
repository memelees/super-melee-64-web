#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])<22?1:0)'; then
  echo "Super Melee 64 needs Node.js 22 or newer. Install it from https://nodejs.org/ and open this file again."
  exit 1
fi
if [[ ! -f node_modules/ws/index.js || ! -f node_modules/three/build/three.module.js ]]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi
export AKANEIA_ISO="${AKANEIA_ISO:-$HOME/Projects/melee3d/build/akaneia/Akaneia-1.0.1.iso}"
exec node launch.js
