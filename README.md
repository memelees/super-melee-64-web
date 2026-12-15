# Super Melee 64 for the browser

**[Play on GitHub Pages](https://memelees.github.io/super-melee-64-web/)**

Drop in your own **US Super Mario 64 ROM** and **clean US Melee Rev 2 ISO**. On GitHub Pages, the browser automatically adds the Akaneia fighters and costumes. Pick a fighter, choose a costume, set a three- or four-character tag and press **Ready to fight**. The default is free roam on Castle Grounds. Every person in the same area, mode and room sees the same fight. Up to 32 fighters share an area. CPUs fill open places and make way as people join.

This is a playable browser prototype. It imports four environments and the fighter models from the files you provide. It has its own movement, combat and two summit objectives. The original game's remaining courses, story missions, enemies, bosses, moving mechanisms, saves and full Melee move sets still need a native engine port. [Research and porting notes](RESEARCH.md) describe that work.

## Playing together on GitHub Pages

The [Pages version](https://memelees.github.io/super-melee-64-web/) is a static client. Start on Castle Grounds to meet other players there. Use **Invite** for a link to your current area. For a separate group, expand the line below your tag and create a room. Area, game mode and room code must match.

One browser simulates the fight in a Web Worker. The other browsers join through WebRTC. [PeerJS Cloud](https://peerjs.com/client/faq) provides signaling and its default ICE services assist with connectivity. Your peers may see your IP address. Each browser reads its own files. Network messages carry short tags, fighter and costume choices, inputs and match state. **Offline** in the room menu skips signaling entirely. Use that option if you prefer to play alone or cannot reach the meeting service.

There are 32 fighter slots per world, including computer opponents. The host's upload speed, browser performance, NAT and network policies limit real WebRTC attendance. The 32-client load tests below used the separate Node server. Host migration tries to retain the last snapshot. Room codes are shareable and the host is trusted. Use a dedicated host for more predictable larger groups.

### Automatic Akaneia roster

Choose a US Mario cartridge image (Z64, V64 or N64) and a clean US Melee 1.02 disc (ISO or GCM). The browser downloads about 25 MB of patch instructions from this site and applies them in a background worker. Look for **Akaneia 1.0.1 · 31 fighters**. The seven additions are Sonic, Tails, Wolf, Diddy Kong, Charizard, Lucas and King Dedede. You can also choose an already patched Akaneia 1.0.1 ISO to skip the download.

The importer adds the menus, fighter files and costumes needed by the browser game in memory. Your files stay on your device and the ISO is unchanged. You can select **Remember files here** to reopen the roster without reapplying the patch. If you saved the earlier 24-fighter roster, choose **Clear files** and select both games once to upgrade. If the patch is unavailable or fails verification, the standard 24 fighters remain playable.

This adds roster support only. The browser still uses the prototype’s own movement, combat and AI. For a full patched console disc and the mod’s other features, see [Team Akaneia’s official release](https://github.com/akaneia/akaneia-build/releases/tag/1.0.1).

## Local Mac launcher

1. Open **Play on this Mac.command**. Leave its Terminal window open. It opens [the game](http://127.0.0.1:8640/) in your browser. Use desktop Chrome with WebGL 2. The launcher needs Node.js 22 or newer and installs missing dependencies from npm on first run.
2. Drop in your **US Super Mario 64** cartridge image (Z64, V64 or N64) and **US Melee Rev 2** disc image (ISO or GCM, GALE01 revision 2). You can use your **Akaneia 1.0.1 ISO** in the Melee slot. Extract ZIP files first.
3. Select a portrait, choose a costume and press **Ready to fight**. The little arrow below the tag opens location, mode and room options. Leave it closed to play with everyone on Castle Grounds. You can switch characters during free roam with **F6** or **Fighter**.
4. For a second local player, open the link from **Invite** in another browser window. **Remember files here** lets tabs in the same profile reuse your game data. Each browser profile needs its own import.

**Akaneia on a Mac.** The local launcher looks for the existing build at `~/Projects/melee3d/build/akaneia/Akaneia-1.0.1.iso`. With a matching retail disc, the page overlays the verified character menus, stock icons and additional character and costume archives from that build in memory. Both original images stay unchanged. The picker shows **31 fighters** including Sonic, Tails, Wolf, Diddy Kong, Charizard, Lucas and King Dedede. If the local build is unavailable or incompatible, a retail import gives **24 fighters**. To change the path set `AKANEIA_ISO` to the absolute path before launching. A direct Akaneia import works without the helper.

On the optional Node server over Wi-Fi, choose your own Akaneia ISO for the extra fighters. Automatic patch downloads are enabled on the Pages build. If an opponent uses an extra character unavailable on your disc, your display uses a substitute model. Both players still receive the same fighter stats. Popo fights solo. Some equipment moves and cloth animations use approximations.

## Your first outing

Cross the bridge to the castle and press **F** at the doors. Inside, climb the stairs to your left and go through the gallery for Bob-omb Battlefield. For Whomp's Fortress, use the right ground-floor doorway and head down the side ramp. Press **F** near either painting to enter. Anyone who follows through the same painting joins the same area if space remains. The room code travels with you. Each area runs its own fight.

Each course has a spinning star at its summit. Climb with double jumps, collect the star, and press **F** near it or at the starting point to return to the lobby. The first-floor lobby connects the playable courses. Other paintings and locked doors are scenery. Bridges, lifts and other moving platforms remain in fixed poses. Hold **Q** to rise in water and **E** to dive. Move the mouse or tap to show the toolbar, then click **Controls** for the full list. The toolbar fades after you stop interacting.

| Action | Keyboard or mouse | Standard gamepad |
| --- | --- | --- |
| Choose a fighter | Click or arrows and Enter | Left stick or D-pad and A |
| Next or previous costume | V or Shift + V | RT or LT in the picker |
| Move and face | WASD | Left stick |
| Turn or tilt camera | Drag or arrows | Right stick or D-pad |
| Zoom or face forward | Wheel or C | R3 faces forward |
| Jump twice | L or Space | X or Y |
| Normal attack | Comma or J | A |
| Special | K | B |
| Modify up or rise | Q | LB |
| Modify down or dive | E | LT |
| Grab | Left Shift | RB |
| Shield | Right Shift | RT |
| Dodge | I | Left stick click |
| Door, painting or return | F | Start |
| Switch fighter in free roam | F6 | Back |

Movement aims your attacks. Hold Q or E with a strike or special for a vertical variant. After a grab, attack to pummel or aim to throw. Press F6, choose a new fighter or costume, then confirm to switch in place. Escape cancels the change.

Everyone has a short overhead tag. The browser's level-nine opponents react to attacks, shield, grab, use recovery moves and select different costumes. Their inputs go through the same physics as yours. This is a custom opponent controller. It does not execute the GameCube game's AI.

More damage means more knockback. Coins heal up to 18 percentage points. Falling out of a world or reaching 165% damage causes a KO. Free roam respawns you after 1.7 seconds. Stars are personal objectives for the current session. The stock icon, emblem and damage readout come from the local disc.

**Battle royale** is optional. Select it below your tag. Everyone stays in one area. Fight inside the shrinking violet circle with one life per round. A player joining in progress inherits a living CPU's position and damage, or spectates until the next round. At 175 seconds the survivor with the least damage wins, then most KOs, then closest to the centre. The next round starts automatically.

**Castle Arena** is a separate small platform for up to eight people, with a fixed camera, edge KOs and 75-second royale rounds. Free play there replaces the last CPU when a second player joins.

## Optional Node hosting

**Same Mac.** The default link points to this Mac only. Use **Invite** to copy the location, mode and any room code. To separate a group, choose **Create a room** before playing. Anyone with access to the server and the six-character code can join.

**Trusted network.** Open **Host on Wi-Fi.command**. All players, including the host, need the same network address on port 8641. If the launcher cannot reach that address, it falls back to local play. Incoming connections must be allowed by the local network.

**Dedicated internet server.** Run one copy of the service behind HTTPS with WebSocket upgrades at `/ws`. Everyone needs the same address. An operator can use the included [Dockerfile](Dockerfile) or [Render Blueprint](render.yaml). The Pages site operates independently of this optional server. The blueprint requests a single service in Frankfurt. Review its [configuration](https://render.com/docs/blueprint-spec), [service limits](https://render.com/docs/free) and [WebSocket support](https://render.com/docs/websocket) before deployment. Use this directory as the repository root and keep all private content outside it. Preserve the host header. Check `/health`, then test from two networks. The browser switches to WSS on HTTPS.

For a local Node process, use these commands from this folder.

```sh
npm ci --ignore-scripts
npm start
```

The default bind address is 127.0.0.1 on port 8640. For a managed network host set `HOST` and `PORT` as needed. A typical container uses `HOST=0.0.0.0`. Do not set `AKANEIA_ISO` on shared hosting.

**How data moves.** The page reads the cartridge and selected archives from the disc. The full ISO stays on disk. No game image is uploaded. The optional loopback helper reads a fixed, verified subset of your local Akaneia build. Optional browser storage is per origin in IndexedDB. **Clear files** deletes that cache. WebSockets carry session data, fighter IDs, player tags, controls and world snapshots.

**Node simulation.** By default a Web Worker in one browser simulates each area at 60 Hz. Node manages membership, relays inputs, checks messages and broadcasts 20 snapshots per second. If a host leaves, another participant resumes from the last snapshot. Some transient information, including CPU decisions, KO attribution history and exact coin cooldowns, resets on handoff. For a dedicated simulation set `SM64_ROM` to the absolute path of an operator-owned local cartridge before starting Node. That process computes collision directly. The cartridge must stay outside the public directory. The separate small arena always runs on Node.

Treat the default browser host as trusted. A modified host can falsify outcomes. Rooms live in memory. Codes separate matches but do not authenticate players. The prototype needs abuse controls, latency testing and hosting load tests before an unrestricted launch.

## Build a static site

Run `npm ci --ignore-scripts` and `npm run build` with curl, 7z and xdelta3 on your PATH. Serve `dist/` over HTTPS or localhost. For a code-only build without a roster patch or build tools, use `npm run build:base`.

The Pages build downloads [Team Akaneia’s 1.0.1 builder](https://github.com/akaneia/akaneia-build/releases/tag/1.0.1) or uses an existing builder archive specified by `AKANEIA_BUILDER`. It verifies the archive and delta, removes secondary compression and keeps 11 independent VCDIFF windows. No game image is used in the build. The 25,230,809-byte delta is verified against a pinned SHA-256 digest and served separately from the source. The browser verifies the delta, each reconstructed window and the final 110-file roster. The patch remains third-party material. See [notices](NOTICES.md).

The output uses relative URLs, including invite links, worker scripts and the locally bundled Three.js and PeerJS libraries. The [Pages workflow](.github/workflows/pages.yml) tests the code and publishes that allowlisted directory on pushes to main. Keep all game images and extracted data outside the repository.

## Reproduce the checks

```sh
npm ci --ignore-scripts
npm test
npm run test:room
export SM64_ROM="/path/to/your/US.z64"
export MELEE_ISO="/path/to/your/US-Rev2.iso"
# Optional local overlay for the two-profile test
export AKANEIA_ISO="/path/to/your/Akaneia-1.0.1.iso"
npm test
# Test the static roster patch with your local retail ISO
npm run build
TEST_PATCH=1 npm test
npm run test:patch
npm run test:world
npm run test:explore
npm run test:browser
```

The browser checks require installed Chrome. The patch test verifies automatic import, saving and reloading, missing and corrupted downloads, and an optional prepatched input. The world check connects 32 scripted WebSocket players to each of four simultaneous areas. The exploration check uses two isolated Chrome profiles, observes shared movement and attacks, changes a fighter, closes the simulation host and checks travel. The small arena checks cover hits, KOs, rejoining, storm, results, restart, invalid files and saved imports.

See [notices and credits](NOTICES.md). Game files, patches, extracted assets and screenshots are excluded from the source archive.
