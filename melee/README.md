# The Adventure fighter engine

The browser runs two WebAssembly modules. CoopDX is the world host. A headless Melee match runs the local fighter, including the original action callbacks, collision volumes, movement, items and Akaneia extensions. It also creates native actors for up to 15 other players. Both modules start from the files selected on this device. Use trusted game images. The local Akaneia runtime interprets fighter modules from the patched disc inside WebAssembly.

## Build

Use LLVM 22, Git, Python 3.12 and the Emscripten 3.1.64 SDK activated. The [Pages workflow](../.github/workflows/pages.yml) installs the LLVM and Clang development libraries on Ubuntu 24.04 and sets `LLVM_ROOT=/usr/lib/llvm-22`. On macOS, run the following commands from the [browser project](https://github.com/memelees/super-melee-64-web). Set `ADVENTURE_BUILD` to the compiled CoopDX directory as described in the main README.

```sh
brew install llvm@22
scratch=$(mktemp -d)
./melee/build.sh "$scratch/fighters"
export MELEE_BUILD="$scratch/fighters"
npm run build
```

No game images are inputs to compilation. [Source and build scripts](https://github.com/memelees/super-melee-64-web/tree/main/melee) use [Melee-PC 0cc24fe](https://github.com/999sian/melee-pc/tree/0cc24fee6b8e7dd7a9233daa126829d374fe1f40) and [Smash Royale 5dd75da](https://github.com/memelees/smash-royale/tree/5dd75da6c3d660e9b882f6ec1e631b0572b2d99b). For an offline build set `ROYALE_REPO` and `MELEE_REPO` to the absolute paths of repositories containing these commits. The builder exports the pinned trees, verifies the capacity patch, generates typed WebAssembly call adapters, and links the simulation. The build checks every reference at link time. The [deployment history](https://github.com/memelees/super-melee-64-web/actions) identifies the browser project commit for each release.

## How the bridge works

- `hook.py` hands the game loop to the browser after match startup. `headless.c` requests the ordinary fighter, warms up the match and advances its scene callback and object scheduler twice per 30 Hz world update. It uses the desktop spatial input mode, 1.25× movement setting and normal gravity.
- `port/` supplies deterministic time, memory, deferred DVD reads, DMA and matrix math. `platform.js` handles unused desktop services such as graphics, memory cards, audio output and netplay. The browser handles those tasks separately.
- `public/native-runtime.js` mounts local archives. The disc's executable is never loaded. `public/native-battle.js` exchanges 256 floats per tick with the fighter scene. The bridge reads motion ID, animation ID and frame, facing, displacement, defenses, items and attack capsules.
- The [desktop sources](desktop/) are selected portions of Super Melee 64 revision `7960b1f`. The build uses local copies of the combat, traversal, remote actor and power-up routines. No checkout of the desktop project is needed.
- `public/native-network.js` extends the 256-byte pose and effect record to a fixed 1,280 bytes, including up to 16 swept hit volumes, input, cap flags and a capture snapshot. Each player runs the desktop contact and damage routines against their own fighter. Opponents participate in native target searches. After a confirmed grab the attacker simulates both actors, receives escape inputs and returns the victim's pose, damage, hitstun and release velocities. Late requests require a recent local grab. Disconnects or fighter changes clear the pair. Only scalar data crosses this interface.
- `world.py` supplies the local support plane. `engine/movement.inc.c` samples water, walls, lava, slopes, ceiling height, launches and timed upgrades. The fighter code handles swimming, knockback, metal, cloak and movement transitions. CoopDX resolves the final terrain sweep, currents, air, shell and flight paths, objects and bosses. `engine/enemies.inc.c` tests attacks against course objects.
- Selecting a different fighter starts a fresh match. Zelda and Sheik keep their running match when transforming, including held inputs and recovery frames. The renderer applies the selected costume to the default physics model. If a scene cannot load, Adventure can use the earlier JavaScript controller. Append `&native=0` to the Adventure link to request that path.

## Comparison with desktop

Local tests replayed 41,828 matched input ticks on flat ground in the desktop Super Melee 64 library and this build. All action IDs, animation frames, grounding, facing, shield states and positions agreed within 0.005 Melee units. All 3,984 sampled primary-fighter attack capsules matched. The fixtures include 33 forms at engine level, including Game & Watch, whose model is unavailable in the browser picker. The desktop Lucas grab crashed, so the comparison omitted that input. The browser completed a separate Lucas grab run.

A second comparison used eight duels across 5,600 actor ticks. We ran two browser fighter instances, then replayed their inputs and decoded network commands on the desktop library with the same position corrections. Motion, damage, grounding and movement agreed. All 123 paired snapshots matched, as did 100 fighter sweeps and 306 projectile sweeps. The tests covered Fox's jab, laser, up smash and throw, guarding, Pikachu's smash and throws by Mario and Link. Mario's idle animation clock differed on 425 ticks. An additional 2,136 traversal ticks covered Fox, Mario and Kirby.

The browser checks also covered Sonic homing, Kirby copying Mario, Link's tether and several command grabs. Holding a special through contact helps when a connection is slow. The additional Akaneia characters retain the desktop fallback for Kirby copy powers. The web adapter for Dedede's spit skips the detached opponent's star-flight effect. It preserves the original script's damage and timing, then releases the opponent through the normal network capture path.

These tests cover scripted sequences. The course adapter, remote combat and object simulation can diverge. In particular, 2,213 of 2,275 projectile samples matched both desktop contact positions and attack properties within that tolerance. The remaining 62 were 61 from the Ice Climbers and one from Fox’s side special. None of 40 partner contacts matched both positions. Nana starts in a different place on the browser’s supporting plane. Attack properties such as damage, angle and radius matched across all 6,299 sampled contacts. Object lifetimes and the number of active hits can still differ. Adventure renders one fighter per player, with simplified item effects. Native inputs and attacks do not guarantee identical network outcomes.

See [component notices](NOTICES.txt), the [guest runtime licence](GPL-2.0.txt) and [distribution scope](../LICENSING.md). Melee-PC's port licence excludes the decompiled game code.

## Reproduce a two-player special

With `MELEE_BUILD` pointing to the raw fighter build and `AKANEIA_ISO` set to a local Akaneia 1.0.1 disc, run `node tools/native-pair.mjs`. This test connects two isolated fighter engines through the same packets used in Adventure. It checks Kirby copying Mario, Sonic homing on Fox and Dedede spitting out Fox. A simple floor takes the place of the course. For two Chrome tabs and the real course, see the [Adventure checks](../README.md#reproduce-the-checks).
