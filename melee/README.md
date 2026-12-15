# Native Melee in the browser

Free Roam runs two WebAssembly modules. CoopDX is the world host. A headless Melee match runs the local fighter, including the original action callbacks, collision volumes, movement, items and Akaneia extensions. It also creates native actors for up to 15 other players. Both modules start from the files selected on this device. Use trusted game images. The local Akaneia runtime interprets fighter modules from the patched disc inside WebAssembly.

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

## Free Roam campaign

Each browser runs one 32-seat fighter scene. Slot zero uses the existing Super Melee 64 traversal and multiplayer bridge. Human collision proxies share slots 4 through 18 with the CPU pool. The native bridge removes a CPU when a proxy takes its slot and frees the slot when the player leaves. Level 9 CPUs run in the same scene as the local player. The course supplies terrain, walls and the player's origin each tick.

The host groups people by level, area and act. The first occupied connection slot in each group runs the CPU controllers. Other browsers replay those inputs and use the group's reported poses, damage, partner state and item transforms. The group uses a separate message type on the existing room connection. Each browser predicts local contacts. Latency, script pauses, course changes or a change of controller can cause visible corrections, particularly during grabs. CPUs fight in the current area and do not collect progression items.

## Standalone map test harness

Each map room has one authoritative WebAssembly instance. The host worker initializes a 32-player scene with the local disc archives. The exported `worldBuffer` and `worldStep` interfaces provide one row of 32 floats per player in each direction. A simulation tick advances the native scheduler once for the whole room. The fighter and item models on each client use the reported native animation frames. CPU fighters and human players share the same action and collision callbacks. CPU slots use the native level-9 controller. A partner occupies the same player slot as its leader.

The worker samples the ROM collision mesh under each native collision query. It resolves walls, steps, ceilings and map boundaries with the course sweep. A world unit is 10 native units. Each swimmer has a separate water surface and input. The map code manages the shrinking circle, KO rules, coins, stars and round transitions. The worker chooses reachable drop locations and runs Melee's item creation, collection and combat routines. A snapshot can draw up to 64 items and projectiles.

`public/wire.js` sends 20 snapshots per second with bounded actor, item, event and coin records. The format omits zero bytes when that shortens the message. Peers supply camera-relative controller input. No game archives or WebAssembly memory are transmitted. The host's upload bandwidth and the players' latency affect the match. Host migration recreates the scene from visible state, so temporary actions, item uses and in-flight projectiles may change.

## How the campaign bridge works

- `hook.py` hands the game loop to the browser after match startup. `headless.c` requests the ordinary fighter, warms up the match and advances its scene callback and object scheduler twice per 30 Hz world update. It uses the desktop spatial input mode, 1.25× movement setting and normal gravity.
- `port/` supplies deterministic time, memory, deferred DVD reads, DMA and matrix math. `platform.js` handles unused desktop services such as graphics, memory cards, audio output and netplay. The browser handles those tasks separately.
- `public/native-runtime.js` mounts local archives. The disc's executable is never loaded. `public/native-battle.js` exchanges 256 floats per tick with the fighter scene. The bridge reads motion ID, animation ID and frame, facing, displacement, defenses, items and attack capsules.
- The [desktop sources](desktop/) are selected portions of Super Melee 64 revision `7960b1f`. The build uses local copies of the combat, traversal, remote actor and power-up routines. No checkout of the desktop project is needed.
- `public/native-network.js` extends the 256-byte pose and effect record to a fixed 1,280 bytes, including up to 16 swept hit volumes, input, cap flags and a capture snapshot. Each player runs the desktop contact and damage routines against their own fighter. Opponents participate in native target searches. After a confirmed grab the attacker simulates both actors, receives escape inputs and returns the victim's pose, damage, hitstun and release velocities. Late requests require a recent local grab. Disconnects or fighter changes clear the pair. Only scalar data crosses this interface.
- `wing.inc.c` renews the fighter’s native air jump while the Wing Cap is active. Holding jump repeats it near each apex. Steering and gliding apply only in normal airborne movement, leaving attacks, damage, grabs, air dodges, swimming and cannon launches in control of their own motion. CoopDX owns the cap timer and the camera. The remote pose uses bit 3 of the cap flags to display the wings and bit 4 for the expiry warning.
- `world.py` supplies the local support plane. `engine/movement.inc.c` samples water, walls, lava, slopes, ceiling height, launches and timed upgrades. The fighter code handles swimming, knockback, metal, cloak and movement transitions. CoopDX resolves the final terrain sweep, currents, air supply, shell rides, objects and bosses. `engine/enemies.inc.c` tests attacks against course objects.
- Selecting a different fighter starts a fresh match. Zelda and Sheik keep their running match when transforming, including held inputs and recovery frames. The renderer applies the selected costume to the default physics model. If a scene cannot load, Adventure can use the earlier JavaScript controller. Append `&native=0` to the Adventure link to request that path.

## Items and partner state

`items.inc.c` calls the native item factory, pickup and touch handlers. `public/items.js` coordinates unclaimed drops at reachable floor samples. The player who created a drop accepts one request. A recipient needs a matching request and generation before calling its own fighter engine. An intact, reusable item that comes to rest can return to the course with its remaining uses. A single shared slot per owner bounds the number of drops. A course transition, owner departure or expiry can remove an unclaimed item.

The combat packet remains 1,280 bytes. The last 64 bytes hold companion data, drop state, size and capability flags. Up to eight item transforms fit in unused space after the hits. Hits take priority over drawing items. Native articles, food variants, summon models and fighter attachments are looked up in each player's local archives. Maps and imported game data stay outside combat packets.

## Comparison with desktop

The desktop Super Melee 64 library and WebAssembly matched across 41,828 flat-ground input ticks. The checks cover action IDs, animation frames, grounding, facing, shields and positions. All 6,299 attack samples matched both sweep endpoints and attack properties within a tolerance of 0.005 Melee units. That includes 3,984 primary fighter, 2,275 projectile and 40 partner samples. All 3,460 item positions passed. The fixtures include 33 forms. A crash in the desktop Lucas grab prevented a comparison of that input. The separate browser grab completed.

Eight scripted duels matched across 5,600 actor ticks, including animation timing, 123 paired snapshots, 100 fighter sweeps and 306 projectile sweeps. These replays use the same inputs, network commands and position corrections on both builds. A further 2,136 traversal ticks covered Fox, Mario and Kirby. The suite also exercised all four special inputs on all 33 forms.

Nana now follows her own native motion. Her position, action, displayed frame, facing and grounded state matched all 926 ticks in a separate desktop replay. In the Ice Climbers versus Fox test, her offset firing lane gives the same 23% total as desktop. Kirby shows the copied hat and retains the desktop fallback for the seven additional Akaneia fighters. Dedede uses a visual star at release. The remote victim resumes through the network capture routine. The native HUD lifecycle is kept for animation timing, including its random draws. The browser draws the visible HUD separately.

The checks cover fixed sequences. Latency can still delay or interrupt a grab. Recovery of a late confirmation is limited to the same grab and a short, uninterrupted return to idle. World collisions, item spawns, course enemy responses and some material and joint animations can still differ.

See [component notices](NOTICES.txt), the [guest runtime licence](GPL-2.0.txt) and [distribution scope](../LICENSING.md). Melee-PC's port licence excludes the decompiled game code.

## Reproduce a two-player special

With `MELEE_BUILD` pointing to the raw fighter build and `AKANEIA_ISO` set to a local Akaneia 1.0.1 disc, run `node tools/native-pair.mjs`. This test connects two isolated fighter engines through the same packets used in Adventure. It checks Kirby copying Mario, Sonic homing on Fox, Dedede spitting out Fox and five item attacks and throws. Add `--items` to exercise all 35 common pickups after moving along the depth axis. Use `--item-roster` to run those pickups across all 33 forms, each form in a process with a timeout. A simple floor takes the place of the course. For two Chrome tabs and the real course, see the [Adventure checks](../README.md#reproduce-the-checks).
