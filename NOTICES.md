# Super Melee 64 browser edition · 15 December 2026

This browser adaptation adds a local cartridge and disc importer, Three.js scene and fighter renderers, a combat simulation, a WebSocket server and Adventure mode. It is an unofficial fan project with no affiliation with Nintendo or HAL Laboratory.

- The Super Melee 64 logo is the original rendered branding supplied in the local project. The character-select reader in `public/import.js` adapts the project's `build_selection_art.py` to retail and Akaneia selection menus. The local [Super Melee 64](https://github.com/memelees/super-melee-64) integration and original branding carry the notice “Copyright (C) 2026 Super Melee 64 contributors.” See [LICENSE](LICENSE) and [licensing scope](LICENSING.md).
- The HALPST decoder in `public/music.js` adapts the local Smash Royale / melee3d audio converter to Web Audio. See [Smash Royale](https://github.com/memelees/smash-royale).
- Original browser integration code is provided under GPL-3.0-or-later. Retain the licence and corresponding source with distributions of covered work. The source package contains the code and dependency lock file.

- The Adventure controller adapts the host bridge and enemy interaction design from [Super Melee 64](https://github.com/memelees/super-melee-64), and movement and combat rules from the supplied [Smash Royale](https://github.com/memelees/smash-royale) sources, including `m3d_move.c`, `m3d_combat_rules.h` and `m3d_item.c`. The browser reads player-provided fighter archives locally.

## Adventure mode

Adventure uses [zalo’s WebAssembly port](https://github.com/zalo/sm64coopdx/tree/1277ec162448cbb8944100a8411ec6bb394c9d10) of [SM64 Co-op Deluxe](https://github.com/coop-deluxe/sm64coopdx), based on [sm64ex-coop](https://github.com/djoslin0/sm64ex-coop), [sm64ex](https://github.com/sm64pc/sm64ex) and [the SM64 decompilation](https://github.com/n64decomp/sm64). DynOS was created by PeachyPeach.

The [browser changes and build scripts](https://github.com/memelees/super-melee-64-web/tree/main/engine) add fighter rendering, input, saves and fixed-content multiplayer. They disable mod and file transfers, chat commands and community lobby registration. The build uses fixed camera axes and omits upstream `guLookAtRef.c`. The separate `.data` package contains Co-op Deluxe localisation files. Players supply the US cartridge locally.

[Engine credits and third-party notices](engine/THIRD-PARTY-NOTICES.txt) cover Lua 5.3.6, SDL 2.28.4, zlib 1.2.13, embedded libraries and the Emscripten 3.1.64 runtime. See [licensing scope](LICENSING.md) for the unresolved rights in the upstream engine.

## Browser libraries and game material

- The static build bundles the [PeerJS browser library](https://github.com/peers/peerjs) under its MIT licence. The Pages build includes PeerJS and bundled dependency notices under `vendor/`.
- Three.js and ws have their own [Three.js](public/Three-LICENSE.txt) and [ws](public/ws-LICENSE.txt) MIT notices. Fonts are [Barlow Condensed](public/Barlow-LICENSE.txt) and [Nunito](public/Nunito-LICENSE.txt), supplied under the SIL Open Font License. Playwright Core is a development dependency installed through npm for optional browser checks.
- The cartridge, disc, game characters, game art and music belong to their respective rightsholders. The project licence grants no rights to those materials. Game images and extracted content are excluded from the source package. The player provides them locally. The optional local overlay requires the player's existing Akaneia 1.0.1 disc and contains no embedded patch or game data.
- The default Pages deployment serves a roster delta derived from [Team Akaneia’s Akaneia Build 1.0.1](https://github.com/akaneia/akaneia-build/releases/tag/1.0.1). Credit for the mod and patch belongs to Team Akaneia and the contributors credited in their [project](https://github.com/akaneia/akaneia-build) and [releases](https://github.com/akaneia/akaneia-build/releases). The site removes the application header and secondary compression and retains 13 independent windows of the original patch. The delta is excluded from Git and source downloads. This project's GPL grant does not cover the patch. We found no explicit redistribution licence in the release. Use `npm run build:base` for a deployment without this third-party material.

## Melee simulation

The [fighter build](melee/README.md) compiles the pinned Melee-PC sources with Smash Royale's 3D changes and a browser host adapted from Super Melee 64. The [selected Super Melee 64 sources](melee/desktop/) from revision `7960b1f` include the network combat and grab routines, remote actors, damage accounting, traversal, wall jumps, power-ups and shared data types. The browser build omits desktop diagnostics and uses its own renderer and transport. See [Melee-PC, Aurora and musl notices](melee/NOTICES.txt). Smash Royale includes an adapted [GurekamDhillon/melee](https://github.com/GurekamDhillon/melee) runtime under [GPL-2.0-or-later](melee/GPL-2.0.txt). The merged WebAssembly build includes decompiled code excluded from Melee-PC's GPL grant. See [licensing scope](LICENSING.md).
