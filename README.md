# Super Melee 64 for the browser

**[Play Free Roam](https://memelees.github.io/super-melee-64-web/?mode=brawl)**

Play through Super Mario 64 as a Melee fighter. Explore the castle, collect stars and fight bosses with friends and CPU fighters.

Open the game in desktop Chrome with WebGL 2. Select your own **US Super Mario 64 ROM** and **US Melee 1.02 ISO**. The Pages build automatically adds the Akaneia roster to a clean retail import. Pick a fighter, costume and short tag, then choose **Start Free Roam**. The ROM and disc stay on your device.

## Free Roam

Walk across the bridge, run into the front doors and take the stairs to the left. Jump through the Bob-omb Battlefield painting and choose your first mission. Explore the castle, open star doors, discover secret courses and cap switches, fight bosses and earn the keys to the upper floors. The world runs on [Zalo’s WebAssembly port of SM64CoopDX](https://github.com/zalo/sm64coopdx/tree/1277ec162448cbb8944100a8411ec6bb394c9d10), built from source. It runs the game’s course scripts, enemies, moving platforms, dialogue, camera and save system.

**Playing together.** By default you join the open room. For a new campaign with friends, expand **Free Roam · Open to all** below your tag, select **Create a room**, then press **Create room**. Once the castle loads, move the pointer and click **Invite**. Friends can open the link or choose **Join by code** and enter the six-character code. Everyone needs their own two game files. Enter the same painting and choose the same mission to play side by side, or split up to explore different areas. Up to 16 people can connect, including the host. Actual capacity depends on the host and each connection. Choose **Offline** to play without connecting to other people.

**CPU fighters.** Each area has room for 32 fighters. Level 9 Melee CPUs fill the open spots, including all 31 when you play offline. They spawn on the course terrain, fight in real time, and use the same short tags and costume choices as other players. Joining friends replace CPUs. When someone leaves or heads to another course, the remaining players get a CPU back. Players control the story, including picking missions, opening doors and collecting stars. CPUs stay in the area as opponents.

**Saving.** The first browser in the room hosts the world. It automatically saves stars, switches and keys, including those collected by guests. Guests keep their own saves. Keep the host tab open while playing. To resume a private campaign, have the same host open the invite link first in the same browser profile on the same site. If somebody else hosts first, their save is used. Clearing site data or using a new device can lose progress. **Clear files** in the picker clears the game import cache separately.

**Existing saves and links.** The full game previously called Adventure is now Free Roam. Earlier links for Adventure, Free Roam, Battle Royale and individual maps all open the same game and retain any room code. The picker goes straight to fighter and room selection. Existing browser saves use the same keys, `sm64-adventure-1/public`, `sm64-adventure-1/offline` and `sm64-adventure-1/<ROOMCODE>`.

## Controls

Move the pointer and click **Controls** for in-game help. Press **F6** or click **Fighter** to switch fighters and costumes without leaving the course. Press **Escape** to cancel a change.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move, hold to walk | WASD, hold V | Tilt left stick |
| Look or zoom | Arrow keys | Right stick |
| Camera mode | C | R3 |
| Jump, jump again or swim | Space or L | X or Y |
| Rise or dive underwater | Q or E | LB or LT |
| Wing Cap flap or climb | Tap or hold Space or L | Tap or hold X or Y |
| Wing Cap dive | Hold E | Hold LT |
| Talk or confirm | F or Space | X or Y |
| Attack | J or comma | A |
| Special | K | B |
| Aim up or down | Q or E | LB or LT |
| Grab or shield | Left or right Shift | RB or RT |
| Dodge or roll | I | L3 |
| Ground pound while airborne | E + F | LT + L3 |
| Pause or exit course | Enter | Start |
| Change fighter or costume in place | F6 | Back |

**Fighting.** Tap attack to jab. Tap again during the combo window to follow up. Attack while walking for a tilt or while running for a dash attack. Flick a direction and attack together for a smash. Hold the attack button to charge. For up and down tilts, hold the modifier before attacking. Jump and attack in a direction for an aerial. Press shield just before landing to shorten aerial landing lag. Higher damage makes launches stronger. Collect coins to lower your percentage.

**Specials.** Press K alone, while steering, or with Q or E for the four directions. Try Fox’s blaster, Mario’s fireballs, Sonic’s homing attack, or Zelda’s down special to switch to Sheik. The automatic patch includes the extra Sheik, Nana and Kirby copy colors. Mr. Game & Watch has four palettes. With the Ice Climbers, each player sees both Popo and Nana.

**Melee items.** After a few seconds on the ground, look just ahead for the first drop. Stand beside it and press J or Left Shift to pick it up. Press J to use it or aim and press Left Shift to throw it. On a controller use A and RB. Walk into a Starman or mushroom to activate it. You can pick up another player’s drop too. Try swinging a Beam Sword, shooting a Ray Gun or throwing a Poké Ball.

Free Roam cycles through all 35 common Melee items. Each player can contribute one unclaimed drop at a time. The starting item depends on the player's slot and the rest are shuffled. Dropped equipment can return to the shared pool when it settles and the owner’s drop slot is free. For a session without drops, everyone can open [Free Roam with items off](https://memelees.github.io/super-melee-64-web/?mode=brawl&items=off). This local option leaves character specials active.

**Grabs.** Press Left Shift near another player. Attack to pummel, steer to throw forward or backward, or press Q or E to throw up or down. Grab a crate or a boss and press grab again to throw. To throw Bowser, grab his tail and circle the stick or WASD before releasing.

**Native fighters.** Free Roam runs two ticks of the Melee simulation for each course update. It uses Smash Royale's 3D controls and the multiplayer and traversal code from Super Melee 64. Hits use the defender’s own hurt volumes, guard and damage state. During a grab the attacker runs the pair together, including escape inputs, until the victim breaks free or resumes their own launch. Try holding Kirby's inhale through contact with Mario, then using the copied special. Sonic can target nearby players in midair.

**Water and caps.** Steer and fight underwater. Use Q to rise and E to dive. Damage also costs air. The Metal Cap lets you walk on the bottom and protects against lava. A normal lava hit deals 24% and launches you. The Vanish Cap activates the native cloak. With the Wing Cap, keep using your fighter’s midair jump. Tap jump to flap again, or hold it to keep climbing. Release to glide, steer with the movement stick or WASD, and hold E or LT to dive. You can use aerial attacks and specials in flight. The wings pulse for the last two seconds. If the cap runs out in midair, the camera keeps your landing in view.

**Updating.** Refresh every tab before joining. Earlier releases use a different multiplayer protocol. If you remembered your files before this update, select **Clear files** and open both games again to refresh the fighter, partner and copy archives. Your campaign save is separate.

**Desktop differences.** CoopDX resolves course terrain, scripted actions, bosses and enemy behavior. Native attacks reach those objects through the course interaction code. The browser samples the nearby course and runs the fighter scene on a supporting plane. Network timing, slopes, walls and moving platforms can affect a fight. Free Roam uses a shared drop schedule. Item motion, attacks and pickup animations run in Melee. The browser reads models from each player's own disc and approximates some effects. See the [engine and comparison results](melee/README.md). A group with a player using [native=0](https://memelees.github.io/super-melee-64-web/?mode=brawl&native=0) uses the compatibility duel while that player is active.

## Playing together on GitHub Pages

[PeerJS Cloud](https://peerjs.com/client/faq) provides signaling. Connections use WebRTC, or a local channel for tabs in one profile. Other players may see your IP address. Online messages carry tags, fighter and costume choices, gameplay and shared progress. **Offline** skips signaling. Room codes group players and are shareable. Play with people you trust.

A room belongs to its host for the session. If the host leaves, the session ends. To pick up where you left off, the host can reopen the same room and invite everyone back. An invite such as `?mode=brawl&room=ACE123` takes friends to the same room regardless of which course the host is playing.

### Automatic Akaneia roster

Choose a US Mario cartridge image (Z64, V64 or N64) and a clean US Melee 1.02 disc (ISO or GCM). The browser downloads about 33 MB of patch instructions from this site and applies them in a background worker. Look for **Akaneia 1.0.1 · 32 fighters**. The seven additions are Sonic, Tails, Wolf, Diddy Kong, Charizard, Lucas and King Dedede. You can also choose an already patched Akaneia 1.0.1 ISO to skip the download.

The importer adds the menus, fighter files and costumes needed by the browser game in memory. Your files stay on your device and the ISO is unchanged. You can select **Remember files here** to reopen the roster without reapplying the patch. If you saved the earlier 25-fighter roster, choose **Clear files** and select both games once to upgrade. If the patch is unavailable or fails verification, the standard 25 fighters remain playable.

The patch adds roster support only. For a full patched console disc and the mod’s other features, see [Team Akaneia’s official release](https://github.com/akaneia/akaneia-build/releases/tag/1.0.1).

## Local Mac launcher

1. Open **Play on this Mac.command**. Leave its Terminal window open. It opens [the game](http://127.0.0.1:8640/) in your browser. Use desktop Chrome with WebGL 2. The launcher needs Node.js 22 or newer and installs missing dependencies from npm on first run.
2. Drop in your **US Super Mario 64** cartridge image (Z64, V64 or N64) and **US Melee Rev 2** disc image (ISO or GCM, GALE01 revision 2). You can use your **Akaneia 1.0.1 ISO** in the Melee slot. Extract ZIP files first.
3. With the [compiled game](#build-a-static-site) in `dist/`, select a portrait and costume, then press **Start Free Roam**. The arrow under your tag opens room options. A source-only install without the compiled campaign opens the [standalone map fallback](#standalone-map-fallback).
4. For a second local player, open the link from **Invite** in another browser window. **Remember files here** lets tabs in the same profile reuse your game data. Each browser profile needs its own import.

**Akaneia on a Mac.** The local launcher looks for the existing build at `~/Projects/melee3d/build/akaneia/Akaneia-1.0.1.iso`. With a matching retail disc, the page overlays the verified character menus, stock icons and additional character and costume archives from that build in memory. Both original images stay unchanged. The picker shows **32 fighters** including Sonic, Tails, Wolf, Diddy Kong, Charizard, Lucas and King Dedede. If the local build is unavailable or incompatible, a retail import gives **25 fighters**. To change the path set `AKANEIA_ISO` to the absolute path before launching. A direct Akaneia import works without the helper.

On the optional Node server over Wi-Fi, choose your own Akaneia ISO for the extra fighters. Automatic patch downloads are enabled on the Pages build. In a native match Nana joins Popo, and Zelda can transform into Sheik. Some equipment effects and cloth animations use approximations.

## Standalone map fallback

Source-only installs and builds that omit `ADVENTURE_BUILD` retain the earlier map demos for development and testing. Only these builds show a mode selector, a starting map and **Ready to fight**. The public Pages game always runs the full campaign.

<details>
<summary>Legacy controls, maps and optional Node hosting</summary>

The standalone maps support 32 fighters per area. **Invite** includes the mode, area and room code. A native match requires everyone to use the same roster, either retail or Akaneia. A worker in one browser runs the match. A replacement host can restore the last reported positions, percentages and round state. Common items drop back onto the map, while active attacks, grabs, projectiles and temporary effects can reset.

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

**Fighters.** One native Melee match controls movement, grabs, throws, shields, damage, knockback and specials. Melee level-9 CPUs fill vacant slots. A player joining Free Roam replaces one CPU, and a CPU returns when that player leaves. The static build’s host also reclaims silent connections after ten seconds without input or a ping. Everyone has a short overhead tag. A source-only build without the Melee engine uses a separate JavaScript controller and separate rooms.

**Items.** A first drop lands near players at the start of a fight. More drops appear near fighters during play. The selection rotates through the 35 common Melee items. Stand near one and press attack to pick it up. Attack again to use it, or aim and press grab to throw it. Walk into a star or mushroom to activate it. Fighters and CPUs can take the same drops. Special moves also create their own native projectiles.

More damage means more knockback. Coins heal up to 18 percentage points. Falling out of a world or reaching 165% damage causes a KO. Free roam respawns you after 1.7 seconds. Stars are personal objectives for the current session. The stock icon, emblem and damage readout come from the local disc.

**Battle royale** is optional. Select it below your tag. Everyone stays in one area. Fight inside the shrinking violet circle with one life per round. A player joining in progress inherits a living CPU's position and damage, or spectates until the next round. At 175 seconds the survivor with the least damage wins, then most KOs, then closest to the centre. The next round starts automatically.

**Castle Arena** is a separate small platform for up to eight people, with a fixed camera, edge KOs and 75-second royale rounds. Free play there replaces the last CPU when a second player joins.

### Optional Node hosting for standalone maps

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

**Node simulation.** A Web Worker runs native map fights at 60 Hz. Node manages membership, relays inputs, checks messages and broadcasts 20 snapshots per second. Host handoff resets some temporary state, including CPU decisions, KO attribution history and exact coin cooldowns. On a source-only install, set `SM64_ROM` to the absolute path of an operator-owned local cartridge to run the JavaScript map simulation on Node. Keep the cartridge outside the public directory. The separate small arena always runs on Node in this configuration.

Treat the default browser host as trusted. A modified host can falsify outcomes. Rooms live in memory. Codes separate matches but do not authenticate players. The prototype needs abuse controls, latency testing and hosting load tests before an unrestricted launch.

</details>

## Build a static site

Use Node 22+, Git, Python 3, GNU Make, a C toolchain, curl, 7z and xdelta3. To include the full campaign, first activate Emscripten 3.1.64. The [fighter build](melee/README.md) also uses LLVM 22. See the [workflow](.github/workflows/pages.yml) for the pinned dependencies and [distribution notes](LICENSING.md) for upstream scope. Use an empty temporary directory outside this checkout. No game images are needed for compilation.

```sh
npm ci --ignore-scripts
scratch=$(mktemp -d)
./engine/build.sh "$scratch/coop"
./melee/build.sh "$scratch/fighters"
export MELEE_BUILD="$scratch/fighters"
export ADVENTURE_BUILD="$scratch/coop/build/us_pc"
npm run build
python3 -m http.server 8751 --bind 127.0.0.1 --directory dist
```

Serve `dist/` over HTTPS or localhost. Set `MELEE_BUILD` to include the native fighter engine. Omit `ADVENTURE_BUILD` to build only the standalone map fallback. Omit `MELEE_BUILD` to use the JavaScript controller. Run `npm run build:base` to omit the Akaneia patch. Generated third-party files stay outside version control.

The Pages build downloads [Team Akaneia’s 1.0.1 builder](https://github.com/akaneia/akaneia-build/releases/tag/1.0.1) or uses an existing builder archive specified by `AKANEIA_BUILDER`. It verifies the archive and delta, removes secondary compression and keeps 13 independent VCDIFF windows. No game image is used in the build. The 33,074,991-byte delta is verified against a pinned SHA-256 digest and served separately from the source. The browser verifies the delta, each reconstructed window and the final 119-file roster. The patch remains third-party material. See [notices](NOTICES.md).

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
# With the compiled campaign in dist/
npm run test:adventure
# With MELEE_BUILD set to the compiled fighter directory
node tools/campaign-pads.mjs
node tools/wing-pads.mjs
MELEE_ISO= node tools/wing-pads.mjs
node tools/native-pair.mjs --items
node tools/world-pads.mjs
MELEE_ISO= node tools/world-pads.mjs
npm run test:native-world -- --all-maps
npm run test:world
npm run test:explore
npm run test:browser
```

The browser checks require installed Chrome. The [Free Roam checks](tools/adventure-browser.mjs) use the compiled engine, two tabs and local discovery to test an invite, movement, a grab, a pummel, an up throw, laser damage, depth rendering, live costume switching, Zelda and Sheik transformations, and disconnects. With a local disc, `test/moves.test.js` checks command data and runs every available fighter through grounded and airborne inputs on a flat test floor. See [research and test limits](RESEARCH.md). The patch test verifies automatic import, saving and reloading, missing and corrupted downloads, and an optional prepatched input. The following checks cover the standalone map fallback. The native world check runs a Chrome host and 31 scripted WebSocket guests. It compares their snapshots and checks native attacks, items, inputs and CPU replacements. The separate world check connects 32 scripted WebSocket players to each of four simultaneous areas. The exploration check uses two isolated Chrome profiles, observes shared movement and attacks, changes a fighter, closes the simulation host and checks travel. The small arena checks cover hits, KOs, rejoining, storm, results, restart, invalid files and saved imports.

See [notices and credits](NOTICES.md). Game files, patches, extracted assets and screenshots are excluded from the source archive.
