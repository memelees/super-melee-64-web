import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCartridge } from '../public/import.js'
import { makeTerrain } from '../public/terrain.js'
import { SUMMITS, createMatch, joinPlayer, leavePlayer, stepMatch, snapshot } from '../public/sim.js'
import { pack, unpack } from '../public/wire.js'
import { loadBob } from '../public/bob.js'
import { loadWhomp } from '../public/whomp.js'
import { loadInterior } from '../public/interior.js'
import { loadStar } from '../public/star.js'
const rom = process.env.SM64_ROM ? await readCartridge(await openAsBlob(process.env.SM64_ROM)) : null
const local = { skip: !rom }
const person = (id) => ({ id, name: 'P' + id, fighter: id % 2 ? 'Sn' : 'Fx' })
test('each free-roam summit awards once per course visit and survives a host transfer', local, () => {
  for (const [map, summit] of Object.entries(SUMMITS)) {
    const terrain = makeTerrain(rom, map)
    assert(Math.abs(terrain.floor(summit.x, summit.y + 0.2, summit.z) - summit.y) < 0.01)
    const m = createMatch('brawl', terrain, map, true)
    const player = joinPlayer(m, person(1))
    Object.assign(player, summit)
    stepMatch(m)
    const packet = pack(snapshot(m))
    const resumed = unpack(JSON.parse(JSON.stringify(packet)), map, 'brawl')
    assert.equal(resumed.players.length, 32)
    assert(resumed.players.find((p) => p.id === 1).star)
    assert.equal(resumed.events.filter((e) => e.type === 'star' && e.id === 1).length, 1)
    stepMatch(m)
    assert(!snapshot(m).events.some((e) => e.type === 'star'))
  }
})
test('a human can collect at zero damage and the coin returns after 13 seconds', local, () => {
  const m = createMatch('brawl', makeTerrain(rom, 'castle'), 'castle', true)
  const p = joinPlayer(m, person(1))
  m.players = [p]
  const coin = m.coins[0]
  Object.assign(p, { x: coin.x, y: coin.y, z: coin.z })
  stepMatch(m)
  assert.equal(p.coins, 1)
  assert(!coin.active)
  p.x += 3
  for (let i = 0; i < 781; i++) stepMatch(m)
  assert(coin.active)
})
test('a departure during a world royale keeps the 32 slots and damage and allows a restart', local, () => {
  const m = createMatch('royale', makeTerrain(rom, 'castle'), 'castle', true)
  const a = joinPlayer(m, person(1))
  joinPlayer(m, person(2))
  for (let i = 0; i < 240; i++) stepMatch(m)
  assert.equal(m.phase, 'live')
  a.damage = 89
  leavePlayer(m, 1)
  const replacement = m.players.find((p) => p.slot === a.slot)
  assert(replacement.bot)
  assert.equal(replacement.damage, 89)
  assert.equal(unpack(pack(snapshot(m)), 'castle', 'royale').players.length, 32)
  const initial = m.radius
  for (let i = 0; i < 1900; i++) stepMatch(m)
  assert(m.radius < initial)
  for (let i = 0; i < 10000 && m.round < 2; i++) stepMatch(m)
  assert.equal(m.round, 2)
  assert.equal(m.players.length, 32)
  assert.equal(m.players.filter((p) => !p.bot).length, 1)
})
test('world geometry and the star load and update without network access', local, () => {
  for (const factory of [loadInterior, loadBob, loadWhomp, loadStar]) {
    const scene = factory(rom)
    scene.update(4.25)
    scene.object.updateMatrixWorld(true)
    let vertices = 0
    scene.object.traverse((node) => {
      assert(node.matrixWorld.elements.every(Number.isFinite))
      if (node.isMesh) vertices += node.geometry.attributes.position.count
    })
    assert(factory === loadStar ? vertices === 98 : vertices > 4000)
  }
})
test('bad relay rows are rejected', () => {
  const m = createMatch('brawl')
  joinPlayer(m, person(1))
  const raw = pack(snapshot(m))
  assert.throws(
    () => unpack({ ...raw, players: [raw.players[0], raw.players[0]] }, 'castle', 'brawl'),
    /Invalid/,
  )
  assert.throws(() => unpack({ ...raw, phase: 'unknown' }, 'castle', 'brawl'), /Invalid/)
  assert.throws(() => unpack({ ...raw, coins: [[1, 2, Infinity, 0]] }, 'castle', 'brawl'), /Invalid/)
})
