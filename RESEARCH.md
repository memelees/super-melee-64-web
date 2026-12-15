# Can Super Melee 64 run as a shared browser game?

**The two-file workflow and shared 3D exploration work in Chrome.** The prototype starts in Castle Grounds with moving fighters, name tags and a shared simulation. Walk into the castle and enter either Bob-omb Battlefield or Whomp's Fortress. Both have a reachable summit star. The project reads the cartridge and disc locally, so it can ship as source without game files.

**The complete campaign needs both original engines.** The browser build runs a new simulation on the supplied geometry. A visual level import gives the renderer textures and triangles. It leaves out the behavior scripts behind courses, stars, scripted enemies, dialogue, bosses, unlocks, moving platforms, warps and save data. The most useful next engineering goal is a complete first star with the native SM64 world simulation and the Melee fighter bridge.

## Existing work checked on 15 December 2026

| Project | What it establishes | What can carry across |
| --- | --- | --- |
| [Super Melee 64](https://github.com/memelees/super-melee-64) and its [engine overview](https://github.com/memelees/super-melee-64/blob/main/docs/INTEGRATION.md) | The existing native game runs two engines in one process. The co-op build supports direct connections and PvP. | Keep the host and fighter simulation boundary, two fighter ticks per world update, camera conventions and asset ownership. |
| [Smash Royale](https://github.com/memelees/smash-royale) | The local desktop project uses the Melee engine, larger fights and shrinking play areas. It draws its islands from Sunshine. | The 32-player fights, optional shrinking zone and HALPST audio decoder informed this browser build. |
| [Smash Adventure 64](https://melty.gg/m/smash-adventure-64) | The likely dual-N64 crossover. Its current page describes solo play and points back to version 1.2 for the Smash 64 fighters. | A close design reference. I could not verify a public browser multiplayer source tree for that pairing. |
| [Ozzylook’s SMASH 64](https://gamebanana.com/mods/736862) and [coverage of the mod](https://www.gamerbrowser.com/story/smash-64-sm64coopdx) | A separate fighting mode for SM64CoopDX. | A precedent for playing knockback matches in Mario stages. |
| [SM64CoopDX web build](https://github.com/B1T64/m64-dl6t2g) | Describes local US ROM loading and peer-to-peer play in browsers. | Useful to study how the multiplayer host starts. The published build alone does not establish that a rebuildable source port of the crossover exists. |
| [SSB64 Web](https://github.com/robbienicol/ssb64-web) | Pairs a local Smash 64 ROM importer, WebAssembly, WebRTC rollback and a Node lobby. | Good reference for invites and matching players for a small duel. Its engine targets the N64 fighter. |
| [melee-pc browser platform](https://github.com/999sian/melee-pc/blob/master/platforms/browser/README.md) | Loads a raw Melee disc through a browser File object and runs the engine with WebGPU. The documented browser target refuses its native UDP netplay. | Strongest starting point for retaining the actual Melee simulation. Its disc reader and input interface are useful integration boundaries. |
| [melee-web](https://github.com/NobleNu0/melee-web) | Reports one-on-one WebRTC rollback and invite links with a private, preprocessed game bundle. | Study its input history and recovery strategy. Two players have one peer connection. 32 players in a full mesh would have 496 connections. |
| [FastCups](https://github.com/fastai/fastcups/blob/main/fastcups.py) and its [teacher display](https://github.com/fastai/fastcups/blob/main/templates/teacher.html) | The likely Jeremy Howard reference uses anonymous participants and Socket.IO for classroom feedback. The display periodically reloads. | Keep the anonymous shared URL. For fighting, the prototype pushes updates continuously and resolves competing hits centrally. |

The browser build here uses the local projects and user-selected files. It does not depend on the external crossover releases, download a prebuilt game, or require either third-party multiplayer service.

## What runs where

1. **File import.** The page normalises an 8 MiB US cartridge and indexes the GameCube filesystem. It reads individual model, animation, menu and music files with Blob slices. A direct Akaneia 1.0.1 image provides 31 fighters. On this Mac the loopback launcher can overlay verified menu, costume and fighter files from the existing Akaneia image in memory when the player chooses the retail image. The seven additional fighters require a local source. No patch download, ISO rebuild or game upload occurs.
2. **World and fighter rendering.** Three.js draws compressed geometry and textures from the cartridge. The movement code reads the level collision triangles and adds simplified object surfaces. The disc importer reads HSD models, skin weights, textures, portraits and joint curves. Each fighter has a separate animated skeleton. Batching the geometry and using a texture atlas reduces draw calls. Movement and launch resistance vary by character. Shared timing, hit volumes and damage rules approximate combat.
3. **Node multiplayer.** A WebSocket connection carries player input and room state. One Node process separates areas by map, mode and room code. The default simulation runs at 60 Hz inside a participant's Web Worker. The server checks the format, coordinates membership and sends 20 compact snapshots per second. Clients predict movement, then replay unacknowledged controls. When the simulation host leaves, a replacement browser resumes the last snapshot. The optional dedicated path loads private collision data from the operator's cartridge and runs the same simulation on Node. The small arena uses server simulation with 30 snapshots per second.
4. **Pages multiplayer.** [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) hosts static files. The standalone client uses [PeerJS](https://peerjs.com/client/getting-started) to agree on a host for each area and room. It exchanges state and controls over WebRTC data channels. Its [connectivity limits](https://peerjs.com/client/faq) include restricted networks and host bandwidth. The host can leave, at which point surviving peers compete to take the shared signaling ID and resume the most recent snapshot. The separate Node option remains useful for larger groups.
5. **Tradeoffs.** A relay can run on a host with no game files. It also depends on a player's browser staying responsive and trustworthy. It cannot verify a dishonest participant's simulation. For public competition, use dedicated simulation and measure end-to-end latency and bandwidth. Opening an invite on another device requires a URL reachable by that device.

## What was tested locally

| Test | Observed result |
| --- | --- |
| Two isolated Chrome profiles | Retail plus local Akaneia overlay on one browser and direct Akaneia on the other. Both saw two humans, 30 CPUs and identical state frames. Jump, fighter change, attack, host transfer and course returns worked. |
| Four concurrent rooms | 32 scripted WebSocket clients per area on one local dedicated server. Each group agreed on 100 snapshots. All 128 clients moved, jumped and attacked. Each room refused a 33rd client. |
| Adventure checks | Collision tests walked from the grounds to the castle entrance and from the lobby to both paintings. Movement tests climbed Bob-omb Battlefield with all 31 profiles and Whomp's Fortress with Mario. The climb tests disabled combat interference. Both star pickups survived snapshot serialization. |
| Alternate mode | The small arena test covered a shared hit, KO, respawn and shrinking zone. Eight clients agreed on a winner and restart. A separate 32-slot world simulation tested departure, storm and round restart. |
| Limits | The 128 scripted connections test Node room handling. They do not establish a capacity of 32 simultaneous graphical browsers on PeerJS or on the public internet. |

## Route to the complete native crossover

The main challenge is coordinating both engines in the same browser frame. The desktop build relies on a dynamically loaded fighter library, native execution contexts, GPU composition, local file access and desktop network transports. Compiling each project in isolation leaves those boundaries unresolved.

First, make the native combat path playable for two people. Use the upstream browser engine with the supplied disc and expose a fixed tick, fighter snapshot and shared collision surface through the existing bridge. Replace desktop context switching with explicit step and yield calls. Test a short recorded input sequence against the desktop version for position, attack timing, damage and launch.

Next, run the SM64 host alongside it. Start with one room, one camera, one warp and a moving platform. Align the render passes using comparable depth and validate occlusion, player scaling and sound. Test browsers with the cross-origin isolation headers needed by the chosen threaded WebAssembly build.

Finally, choose a networking model from measurements. For a duel, evaluate rollback and snapshot cost. For an open battle royale, test a shared simulation or trusted host with one connection per player. Decide where the original engine can run without uploading players’ assets. Measure correction distance, missed inputs, late joins and frame times at realistic delays before setting the production player cap. A 32-player internet match remains unproven.
