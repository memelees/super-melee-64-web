import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCartridge } from '../public/import.js'
import { createMatch, joinPlayer, stepPlayer } from '../public/sim.js'
import { makeTerrain } from '../public/terrain.js'
import { doors, nearDoor } from '../public/doors.js'

// The tests inspect the user's local image in memory only. No game data is
// bundled with the application or written to test fixtures.
const path = process.env.SM64_ROM
const local = { skip: path ? false : 'Set SM64_ROM to a local US Mario 64 cartridge image' }
const bytes = path && (await readCartridge(await openAsBlob(path)))
const castle = bytes && makeTerrain(bytes, 'castle')
const lobby = bytes && makeTerrain(bytes, 'lobby')
const whomp = bytes && makeTerrain(bytes, 'whomp')
const bob = bytes && makeTerrain(bytes, 'bob')
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, actual + ' ≠ ' + expected)

function fighter(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, jumps: 0 }
}
function travel(t, p, vx, vz, frames) {
  for (let i = 0; i < frames; i++) {
    const previous = { ...p }
    p.vx = vx
    p.vz = vz
    p.vy -= 0.5
    p.x += vx / 60
    p.y += p.vy / 60
    p.z += vz / 60
    t.move(p, previous)
  }
}

test('terrain rejects incompatible or missing game images', () => {
  assert.throws(() => makeTerrain(new Uint8Array(128)), /Incompatible/)
  assert.throws(() => makeTerrain(new Uint8Array(0x800000)), /Incompatible/)
})

test('all four worlds provide distributed, dry spawns clear of walls', local, () => {
  for (const t of [castle, lobby, bob, whomp]) {
    assert.ok(t.spawns.length >= 32)
    for (const { x, y, z } of t.spawns) {
      assert.ok(t.safe(x, y, z))
      assert.ok(Number.isFinite(y) && t.water(x, z) < y)
      const p = fighter(x, y, z)
      travel(t, p, 0, 0, 5)
      assert.ok(p.grounded && !p.swimming && !t.out(p))
      near(p.x, x)
      near(p.y, y)
      near(p.z, z)
    }
    assert.equal(t.floor(500, 100, 500), -Infinity)
    assert.equal(t.out({ x: 0, y: t.bounds.minY - 12, z: 0 }), true)
  }
})

test('castle path crosses the moat bridge, climbs ramps and stops at the doors', local, () => {
  const p = fighter(0, castle.floor(0, 20, 32), 32)
  near(castle.floor(0, 12, -10), 9.06)
  near(castle.floor(0, 4, -10), -5.11)
  travel(castle, p, 0, -8, 315)
  near(p.z, -10)
  near(p.y, 9.06)
  travel(castle, p, 0, -8, 210)
  near(p.z, -31.07)
  near(p.y, 8.03)
  assert.ok(p.grounded)
})

test('castle lake supports swimming, jumping and returning to the surface', local, () => {
  near(castle.water(44, 40), -0.81)
  near(castle.floor(44, 7, 40), -13.3)
  const p = fighter(44, 5, 40)
  p.grounded = false
  p.jumps = 2
  travel(castle, p, 0, 0, 60)
  assert.ok(p.swimming && !p.grounded)
  assert.equal(p.jumps, 0)
  near(p.y, -1.65)
  p.vy = 12
  travel(castle, p, 0, 0, 12)
  assert.ok(!p.swimming && p.y > -0.81)
  travel(castle, p, 0, 0, 60)
  assert.ok(p.swimming)
})

test('Bob-omb bridge and checkerboard tops use the visible frozen transforms', local, () => {
  near(bob.floor(-23.03, 8, 10.24), 7.68)
  near(bob.floor(-23.03, 6, 10.24), 0)
  near(bob.floor(16.12, 9, 44.66), 3.39)
  near(bob.floor(16.12, 9, 47.56), 7.39)
  near(bob.floor(24, 100, -49), 42.93)
  const p = fighter(-28.03, 7.68, 5.24)
  travel(bob, p, 5, 5, 120)
  near(p.y, 7.68)
  near(p.x, -18.03)
  near(p.z, 15.24)
  assert.equal(bob.water(p.x, p.z), -Infinity)
})

test('solid props stop a fast launch, and camera obstruction works from both directions', local, () => {
  const p = fighter(-46, 0, 66.27)
  travel(bob, p, 45, 0, 12)
  near(p.x, -41.17)
  assert.equal(p.vx, 0)
  const a = { x: -45, y: 1, z: 66.27 },
    b = { x: -35, y: 1, z: 66.27 }
  assert.ok(bob.camera(a, b).x < -40.79)
  assert.ok(bob.camera(b, a).x > -38.79)
  const from = { x: 0, y: 12, z: -10 },
    to = { x: 0, y: 1, z: -10 }
  assert.ok(castle.camera(from, to).y > 9.06)
})

test('steep banks push downhill and an airborne player cannot tunnel into a cliff', local, () => {
  const bank = fighter(0, castle.floor(0, 30, 55), 55)
  const start = bank.y
  for (let i = 0; i < 12; i++) travel(castle, bank, bank.vx, bank.vz, 1)
  assert.ok(bank.grounded && bank.y < start - 0.25)

  // The path under the upper floor ends as the lower collision layer terminates.
  const p = fighter(-32.31, 4.96, -47.22)
  p.grounded = false
  p.vy = -0.66
  travel(bob, p, -9, 0, 10)
  assert.ok(p.x > -33 && p.y > 4)
  travel(bob, p, -9, 0, 50)
  assert.ok(p.grounded && p.y >= 0)
  near(p.y, bob.floor(p.x, p.y + 0.1, p.z))
})

test('travel is available only to active players at the portal and its elevation', () => {
  for (const map of ['castle', 'lobby', 'bob', 'whomp']) {
    for (const door of doors(map)) {
      const match = nearDoor(map, door)
      assert.deepEqual(match, { map: door.map, label: door.label })
      assert.equal(nearDoor(map, { ...door, y: door.y + 10 }), null)
      assert.equal(nearDoor(map, { ...door, x: door.x + 10 }), null)
      assert.equal(nearDoor(map, { ...door, alive: false }), null)
      assert.equal(nearDoor(map, { ...door, queued: true }), null)
    }
  }
  assert.equal(nearDoor('lobby', null), null)
  assert.equal(nearDoor('arena', fighter(0, 0, 0)), null)
})

test('the left lobby staircase and gallery door lead to the Bob-omb painting on foot', local, () => {
  const start = lobby.spawns[0]
  const p = fighter(start.x, start.y, start.z)
  assert.equal(nearDoor('lobby', p), null)
  travel(lobby, p, -7, -4, 150)
  near(p.y, 2.05)
  travel(lobby, p, 0, -6, 94)
  travel(lobby, p, -6, 0, 86)
  near(p.x, -36.33)
  travel(lobby, p, 0, 6, 33)
  travel(lobby, p, -6, 0, 170)
  near(p.y, 3.07)
  near(p.x, -51.79)
  assert.equal(nearDoor('lobby', p).map, 'bob')
  assert.equal(nearDoor('bob', bob.spawns[0]).map, 'lobby')
})

test('lobby front entrance returns to the grounds while upper key doors remain closed', local, () => {
  const { x, y, z } = lobby.spawns[0]
  const p = fighter(x, y, z)
  travel(lobby, p, 0, 6, 120)
  near(p.z, 21.54)
  assert.equal(nearDoor('lobby', p).map, 'castle')
  const exterior = fighter(0, 8.03, -24)
  travel(castle, exterior, 0, -6, 90)
  assert.equal(nearDoor('castle', exterior).map, 'lobby')
  const upstairs = fighter(x, y, z)
  travel(lobby, upstairs, 0, -6, 240)
  near(upstairs.y, 5.12)
  near(upstairs.z, -10.26)
  assert.equal(nearDoor('lobby', upstairs), null)
})

test('a launch above lobby wall trim cannot slip outside the playable hall', local, () => {
  const p = fighter(-13.1, 3.8, 15.86)
  p.grounded = false
  p.vy = -3
  travel(lobby, p, -9, 0, 60)
  assert.ok(p.grounded && !lobby.out(p))
  near(p.y, 0)
})

test("the right ground-floor doorway and side ramp reach Whomp's painting", local, () => {
  const { x, y, z } = lobby.spawns[0]
  const p = fighter(x, y, z)
  travel(lobby, p, 6.4, -5, 120)
  travel(lobby, p, 0, -6, 250)
  travel(lobby, p, 6, 0, 64)
  travel(lobby, p, 0, -6, 160)
  travel(lobby, p, -6, 0, 64)
  travel(lobby, p, 0, -6, 90)
  near(p.z, -44.62)
  near(p.y, -3.06)
  assert.equal(nearDoor('lobby', p).map, 'whomp')
  assert.equal(nearDoor('whomp', whomp.spawns[0]).map, 'lobby')
})

test("Whomp's Fortress supports a full climb from spawn to the summit", local, () => {
  // Use normal player inputs at 60 Hz, including both jumps and air control.
  const p = joinPlayer(createMatch('brawl', whomp, 'whomp'), { id: 5, name: 'Climber', fighter: 'Mr' })
  function reach(x, z, ticks, jump = false) {
    for (let i = 0; i < ticks; i++) {
      const dx = (x - p.x) * 0.48 - p.vx * 0.05,
        dz = (z - p.z) * 0.48 - p.vz * 0.05
      const size = Math.max(1, Math.hypot(dx, dz))
      stepPlayer(p, { x: dx / size, z: dz / size, jump: jump && (i === 0 || i === 24) }, 1 / 60, whomp)
    }
    assert.ok(p.grounded)
  }
  reach(39, 41.5, 155)
  reach(38, 36, 90, true)
  reach(32.7, 36, 90, true)
  reach(33, -6.7, 335)
  near(p.y, 23.04)
  reach(18, -9, 175)
  reach(12, -11.5, 90, true)
  reach(11.375, -7.975, 90, true)
  near(p.y, 29.19)
  reach(9.325, -10.025, 90, true)
  near(p.y, 32.54)
  reach(7, -5.5, 90, true)
  reach(0, 0, 165)
  near(p.y, 35.84)
  assert.ok(Math.hypot(p.x, p.z) < 0.1)
  near(whomp.floor(11.375, 40, -7.975), 29.19)
  near(whomp.floor(9.325, 40, -10.025), 32.54)
  near(whomp.water(4, 36), 9.73)
  assert.equal(whomp.floor(-51, 0, -42), -Infinity)
  assert.ok(whomp.out(fighter(0, -8, 0)))
})
