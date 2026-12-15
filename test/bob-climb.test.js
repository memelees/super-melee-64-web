import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCartridge } from '../public/import.js'
import { makeTerrain } from '../public/terrain.js'
import { createMatch, joinPlayer, stepPlayer, FIGHTERS, EXTRA, SUMMITS, DT } from '../public/sim.js'

// Each waypoint is [x, z, doubleJump]. The controller only steers and jumps.
// Elevation, acceleration, contacts and landings come from the game simulation.
const path = [
  // Start field, valley, east approach and the outer track.
  [-45, 44],
  [-10, 32],
  [-16, 15],
  [16, -10],
  [35, -14],
  [50, -22],
  [59, -35],
  [61, -57],
  [52, -67],
  [28, -71],
  [10, -62],
  [-2, -52],
  // Jump the west gap, turn past the bend and clear the southern ravine.
  [0, -45],
  [2, -40],
  [5, -34, true],
  [8, -30],
  [18, -28],
  [24.7, -23.5],
  [32.5, -23.5, true],
  [36, -23],
  [44, -26],
  // Continue up the spiral and hop over the last lip onto the plateau.
  [49, -34],
  [51, -51],
  [45, -61],
  [30, -68],
  [16, -62],
  [7, -51],
  [11, -38],
  [23, -32],
  [27, -39, true],
  [30.72, -46.07],
]

function steer(p, terrain, x, z, doubleJump) {
  const ticks = Math.ceil(Math.hypot(p.x - x, p.z - z) * 6.5) + 75
  for (let i = 0; i < ticks; i++) {
    // Brake on approach, keeping the direction within a unit analogue stick.
    const dx = (x - p.x) * 0.48 - p.vx * 0.05
    const dz = (z - p.z) * 0.48 - p.vz * 0.05
    const scale = Math.max(1, Math.hypot(dx, dz))
    const jump = doubleJump && (i === 0 || i === 24)
    stepPlayer(p, { x: dx / scale, z: dz / scale, jump }, DT, terrain)
  }
}

const image = process.env.SM64_ROM
test(
  'every fighter can reach the Bob-omb Battlefield summit with normal movement and jumps',
  { skip: image ? false : 'Set SM64_ROM to a local US Mario 64 cartridge image' },
  async () => {
    const terrain = makeTerrain(await readCartridge(await openAsBlob(image)), 'bob')
    for (const fighter of [...FIGHTERS, ...EXTRA]) {
      const match = createMatch('brawl', terrain, 'bob', true)
      const p = joinPlayer(match, { id: 1, name: 'Climber', fighter })
      assert.equal(p.fighter, fighter)
      assert.ok(Math.hypot(p.x + 65.58, p.z - 64.64) < 0.01)
      for (const [x, z, jump = false] of path) {
        steer(p, terrain, x, z, jump)
        assert.ok(
          p.grounded && Math.hypot(p.x - x, p.z - z) < 1.5,
          fighter + ' missed the path near (' + x + ', ' + z + ')',
        )
      }
      const summit = SUMMITS.bob
      assert.ok(
        Math.hypot(p.x - summit.x, p.y - summit.y, p.z - summit.z) < 0.1,
        fighter + ' did not reach the summit',
      )
    }
  },
)
