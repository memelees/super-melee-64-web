// Optional regression check with two isolated fighter engines and a real
// Akaneia disc. WebRTC and the course are excluded to keep timing repeatable.
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readDisc } from '../public/import.js'
import { nativeBattle, characterId } from '../public/native-battle.js'
import { cacheBattle, mount } from '../public/native-runtime.js'
import { makeDuel } from '../public/duel.js'
import { packetSize } from '../public/native-network.js'

const { MELEE_BUILD, AKANEIA_ISO } = process.env
assert(MELEE_BUILD && AKANEIA_ISO, 'Set MELEE_BUILD and AKANEIA_ISO to local files')
const { default: create } = await import(pathToFileURL(resolve(MELEE_BUILD, 'battle.js')))
const disc = await readDisc(await openAsBlob(AKANEIA_ISO))
await cacheBattle(disc)
assert(disc.cache.has('MxDt.dat'), 'Use an Akaneia 1.0.1 disc')
globalThis.window = {}
async function actor(player, id, z) {
  const game = await create({ ...mount(disc.cache, true), print() {}, printErr() {} })
  game.FS.mkdir('/aka')
  for (const name of ['MxDt', 'PlWf', 'PlDd', 'PlLz', 'PlLc', 'PlSn', 'PlDe', 'PlTs'])
    game.FS.writeFile('/aka/' + name + '.dat', disc.cache.get(name + '.dat'))
  assert(game._battleInit(characterId(id), 0))
  const duel = makeDuel(undefined, disc.cache)
  const airborne = id === 'Sn'
  const state = {
    id,
    x: 0,
    y: airborne ? 380 : 0,
    z,
    yaw: player ? 0 : Math.PI,
    floorY: 0,
    grounded: !airborne,
    active: true,
    frame: 0,
    percent: 0,
    pose: 16,
    shield: 0,
    stun: 0,
    hitlag: 0,
    consumed: [],
    sparks: [],
  }
  let serial = 0
  // This harness checks native motion IDs and combat. It has no renderer.
  const fighter = nativeBattle(
    game,
    id,
    { animation: () => null, move: () => null },
    () => ++serial,
    () => {},
  )
  return {
    player,
    duel,
    state,
    fighter,
    view: new Float32Array(42),
    send: window.__sm64Transmit,
    receive: window.__sm64Receive,
  }
}
async function check(id, opponent, distance, damage, expectedMotion) {
  const a = await actor(0, id, 0),
    b = await actor(5, opponent, -distance)
  const moves = new Set()
  for (let i = 0; i < 145; i++) {
    for (const who of [a, b]) {
      const { state: m, fighter, view, duel } = who
      view[1] = m.y
      const c = { mag: 0, stickX: 0, stickY: 0, yaw: m.yaw }
      if (who === a) c.special = (i >= 4 && i < 19) || (i >= 65 && i < 73) || (i >= 100 && i < 109)
      const hits = []
      assert(
        fighter.step(m, view, c, hits, (h, list) => {
          list.push(h)
          return false
        }),
        'Native step failed',
      )
      duel.tick(m, hits, c)
      assert(m.nativeScene, 'Native duel stopped')
      if (who === a) moves.add(m.motion)
      if (!m.nativeHeld) {
        m.x += m.vx
        m.y = Math.max(0, m.y + m.vy)
        m.z += m.vz
      }
    }
    for (const [from, to, slot] of [
      [a, b, 1],
      [b, a, 3],
    ]) {
      const wire = new Uint8Array(packetSize)
      const { x, y, z } = from.state
      from.send(wire, from.player)
      to.receive(wire, to.player, slot, from.player, x, y, z)
      assert.notEqual(to.duel.remote(slot)?.character, undefined)
    }
    if (id === 'De' && i === 90) assert.equal(b.state.nativeHeld, false, 'Spit did not release the opponent')
  }
  assert.equal(b.state.percent, damage)
  if (expectedMotion) assert(moves.has(expectedMotion), 'Missing native special state ' + expectedMotion)
  a.duel.dispose()
  b.duel.dispose()
  console.log(id, opponent, damage + '%')
}
await check('Kb', 'Mr', 70, 8, 399)
await check('Sn', 'Fx', 390, 16)
await check('De', 'Fx', 70, 10, 353)
