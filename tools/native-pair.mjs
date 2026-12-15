// Optional regression check with two isolated fighter engines and a real
// Akaneia disc. WebRTC and the course are excluded to keep timing repeatable.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { openAsBlob } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Matrix4, Scene } from 'three'
import { readDisc } from '../public/import.js'
import { nativeBattle, characterId } from '../public/native-battle.js'
import { cacheBattle, mount } from '../public/native-runtime.js'
import { makeDuel } from '../public/duel.js'
import { packetSize } from '../public/native-network.js'
import { itemModels } from '../public/item-models.js'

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
    game,
    player,
    duel,
    state,
    fighter,
    view: new Float32Array(42),
    send: window.__sm64Transmit,
    receive: window.__sm64Receive,
  }
}
async function check(id, opponent, distance, damage, expectedMotion, item) {
  const a = await actor(0, id, 0),
    b = await actor(5, opponent, -distance)
  const moves = new Set()
  const held = new Set(),
    released = new Set()
  const models = item && itemModels(new Scene(), disc.cache)
  const viewMatrix = new Matrix4().makeTranslation(0, 0, -1000)
  let receipts = 0
  for (let i = 0; i < 145; i++) {
    for (const who of [a, b]) {
      const { state: m, fighter, view, duel } = who
      view[1] = m.y
      const c = { mag: 0, stickX: 0, stickY: 0, yaw: m.yaw }
      if (who === a && item) {
        if (i === 12) assert.equal(a.game._battlePickup(item.kind), 1)
        if (i === 38) {
          assert.equal(m.heldItem, item.kind)
          c[item.throw ? 'grab' : 'attack'] = true
        }
        // A neutral grab tosses upwards. Aim the forward throw at the peer.
        if (item.throw) view[30] = c.mag = c.stickY = +(i >= 38 && i < 44)
      } else if (who === a) {
        c.special = (i >= 4 && i < 19) || (i >= 65 && i < 73) || (i >= 100 && i < 109)
        // Walk with a swallowed opponent. Changing speeds calls back into
        // Dedede's SpecialN_ASWalk with the native walk cycle's frame.
        if (id === 'De') view[30] = c.mag = c.stickY = i < 38 ? 0 : i < 53 ? 1 : i < 61 ? 0.45 : 0
      }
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
      if (who === a && m.connected) receipts++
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
      if (from === a && item) {
        models.begin()
        const effects = to.duel.remote(slot).effects
        for (const local of a.state.nativeEffects) {
          const remote = effects.find(
            (e) => e.serial === (local.serial & 65535) && e.itemKind === local.itemKind,
          )
          assert(remote, 'Missing remote item ' + local.itemKind)
          assert.equal(remote.held, local.held)
          assert.equal(remote.hide, local.hide >>> 0)
          for (const axis of ['x', 'y', 'z']) assert(Math.abs(remote[axis] - local[axis]) <= 0.5)
          assert(models.draw(remote, viewMatrix), 'Missing local model ' + remote.itemKind)
          const visible = remote.held ? held : released
          visible.add(remote.itemKind)
        }
      }
    }
    if (!item && id === 'De') {
      if (i === 60) {
        assert(b.state.nativeHeld, 'Dedede lost the opponent while walking')
        assert(moves.has(355) && moves.has(357), 'Missing slow or fast walk while carrying the opponent')
        assert.equal(a.state.motion, 356, 'Expected the middle walk after slowing down')
      }
      if (i === 90) assert.equal(b.state.nativeHeld, false, 'Spit did not release the opponent')
    }
  }
  assert.equal(b.state.percent, damage)
  if (expectedMotion) assert(moves.has(expectedMotion), 'Missing native state ' + expectedMotion)
  if (item) {
    assert(held.has(item.kind))
    if (item.projectile) assert(released.has(item.projectile))
    assert.equal(receipts, 1)
    models.dispose()
  }
  a.duel.dispose()
  b.duel.dispose()
  console.log(id, opponent, damage + '%', item?.name || '')
}
const itemForm = process.argv.indexOf('--items-for')
if (itemForm === -1) {
  await check('Kb', 'Mr', 70, 8, 399)
  await check('Gw', 'Fx', 70, 13, 353)
  // Desktop replay at this distance deals 9 + 5 + 9. Nana's own
  // firing lane is offset from Popo's and misses the other shots.
  await check('Pp', 'Fx', 70, 23, 341)
  await check('Sn', 'Fx', 390, 16)
  await check('De', 'Fx', 70, 10, 353)
  await check('Fx', 'Mr', 130, 7, 120, { name: 'Beam Sword', kind: 12 })
  await check('Fx', 'Mr', 350, 4, 148, { name: 'Ray Gun', kind: 16, projectile: 35 })
  await check('Fx', 'Mr', 300, 5, 108, { name: 'Beam Sword throw', kind: 12, throw: true, projectile: 12 })
  await check('Fx', 'Mr', 300, 3, 108, { name: 'Ray Gun throw', kind: 16, throw: true, projectile: 16 })
  await check('Fx', 'Mr', 300, 16, 94, { name: 'Green Shell', kind: 14, projectile: 14 })
}

// Grounded spawns can lose their third coordinate when the fighter
// leaves the origin. Walk along Z and test the complete pickup cycle.
async function collect(kind, walking = true, id = 'Fx') {
  const { game, duel } = await actor(0, id, 0)
  const ptr = game._battleBuffer(),
    i = ptr >>> 2
  let percent = 65,
    z = 0,
    held = false,
    touched = false,
    settled = false
  for (let t = 0; t < 330; t++) {
    if (t === (walking ? 70 : 30)) {
      if (walking) assert(Math.abs(z) > 1, id + ' never left the spawn point')
      assert.equal(game._battlePickup(kind), 1)
    }
    const pad = t === (walking ? 115 : 80) || t === 135 ? 0x100 : t === 195 ? 0x10 : 0
    game.HEAPF32.set(
      [
        +!t,
        characterId(id),
        0,
        pad,
        0,
        0.65 * (walking && t >= 12 && t < 26),
        0,
        -1,
        0,
        1,
        0,
        0,
        percent,
        t % 2,
        0,
        0,
      ],
      i,
    )
    game._battleStep(ptr)
    z += game.HEAPF32[i + 23]
    percent = game.HEAPF32[i + 28]
    const at = game._battleItems() >>> 2
    held ||= game.HEAPF32[at + 2] === kind
    if (kind === 10) touched ||= !!game.HEAPF32[i + 27]
    if (kind === 26 || kind === 27) touched ||= Math.abs(game.HEAPF32[at + 4] - 1) > 0.1
    if (t === 179 && kind === 8) assert.equal(percent, 0)
    if (t === 179 && kind === 9) assert.equal(percent, 15)
    if (t === 95 && kind === 32) assert(game.HEAPF32[at + 3] & 1)
    if (t === 95 && kind === 33) assert(game.HEAPF32[at + 3] & 2)
    if (kind === 12 && t > 260 && game.HEAPF32[at + 5]) {
      const serial = game.HEAPF32[at + 5]
      const ammo = game._battleSettle(serial)
      assert(ammo >= 0)
      assert.equal(game._battleSettle(serial), -1)
      assert.equal(game._battlePickup(kind, ammo), 1)
      settled = true
    }
  }
  if (!walking) assert(settled)
  assert(held || touched, 'No native pickup or touch state for ' + kind)
  duel.dispose()
}
if (itemForm !== -1) {
  const id = process.argv[itemForm + 1]
  assert(characterId(id) >= 0)
  for (let i = 0; i < 35; i++) await collect(i, true, id)
  console.log(id, 'passed all 35 item cases')
} else if (process.argv.includes('--item-roster')) {
  // Isolate each roster entry. A broken native callback can block the
  // Wasm thread, so a test timeout must run outside that process.
  const forms =
    'Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe Wf Dd Lz Lc Sn De Ts'
  for (const id of forms.split(' '))
    execFileSync(process.execPath, [process.argv[1], '--items-for', id], { timeout: 90000, stdio: 'inherit' })
  await collect(12, false)
} else if (process.argv.includes('--items')) {
  for (let kind = 0; kind < 35; kind++) await collect(kind)
  // The moving throw breaks on impact. A separate stationary throw
  // survives to exercise removal, replay rejection and a second pickup.
  await collect(12, false)
  console.log('All 35 common items passed after moving on the depth axis.')
}
