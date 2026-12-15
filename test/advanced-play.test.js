import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCartridge } from '../public/import.js'
import { makeTerrain } from '../public/terrain.js'
import { costumes } from '../public/costumes.js'
import {
  createMatch,
  joinPlayer,
  leavePlayer,
  stepMatch,
  stepPlayer,
  snapshot,
  DT,
  CPU_LEVEL,
} from '../public/sim.js'
import { pack, unpack } from '../public/wire.js'

const rom = process.env.SM64_ROM ? await readCartridge(await openAsBlob(process.env.SM64_ROM)) : null
const local = { skip: !rom }
const fighter = (id) => ({ id, name: 'ACE', fighter: 'Fx', costume: 2 })

function duel(bot = false) {
  const m = createMatch('brawl')
  const a = joinPlayer(m, fighter(1))
  const b = bot ? m.players.find((p) => p.bot) : joinPlayer(m, fighter(2))
  Object.assign(a, { x: 0, z: 0, yaw: 0, invuln: 0 })
  Object.assign(b, { x: 0, z: 1.8, yaw: Math.PI, invuln: 0 })
  snapshot(m)
  return { m, a, b }
}
function frames(m, ticks, input = {}, other = {}) {
  const commands = new Map([
    [1, input],
    [2, other],
  ])
  for (let i = 0; i < ticks; i++) stepMatch(m, commands)
}
function caught() {
  const { m, a, b } = duel()
  frames(m, 7, { grab: true }, { shield: true })
  assert.equal(a.holding, b.id)
  assert.equal(b.grabbedBy, a.id)
  assert.equal(b.pose, 'held')
  assert.equal(b.damage, 0)
  return { m, a, b }
}

test('directional strikes have distinct timing, damage and launch angles', () => {
  const scenarios = [
    [{ attack: true }, 0, 4, 8],
    [{ attack: true, up: true }, 1, 5, 9],
    [{ attack: true, down: true }, -1, 6, 10],
    [{ attack: true, z: 1 }, 2, 6, 10],
    [{ special: true }, 0, 12, 16],
    [{ special: true, up: true }, 1, 5, 12],
    [{ special: true, down: true }, -1, 12, 14],
    [{ special: true, z: 1 }, 2, 10, 15],
  ]
  for (const [input, dir, ticks, damage] of scenarios) {
    const { m, a, b } = duel()
    frames(m, 1, input)
    // Releasing or reversing a modifier after startup cannot replace the move.
    frames(m, ticks - 1, { down: dir !== -1 })
    assert.equal(b.damage, 0)
    assert.equal(a.moveDir, dir)
    frames(m, 1)
    assert.equal(b.damage, damage)
    if (dir === 1) assert(b.vy > b.vz)
    if (dir === 2) assert(b.vz > b.vy)
    frames(m, 2)
    assert.equal(snapshot(m).events.filter((e) => e.type === 'hit').length, 1)
  }
  const { m, a, b } = duel()
  Object.assign(a, { y: 3, grounded: false })
  Object.assign(b, { y: 1, grounded: false })
  frames(m, 7, { attack: true, down: true })
  assert.equal(b.damage, 10)
  assert(b.vy < 0)
})

test('up special recovers once in the air, down fast-falls and stick input curves a launch', () => {
  const { a, b } = duel()
  Object.assign(a, { y: 10, grounded: false, jumps: 2 })
  assert.equal(stepPlayer(a, { special: true, up: true, x: 1 }), 'special')
  assert(a.vy > 10 && a.vx > 0 && a.recoveryUsed)
  for (let i = 0; i < 66; i++) stepPlayer(a)
  assert(!a.grounded && a.specialCd === 0)
  assert.equal(stepPlayer(a, { special: true, up: true }), undefined)
  stepPlayer(a, { down: true })
  assert(a.vy <= -12)
  for (let i = 0; i < 42; i++) stepPlayer(a)
  assert(a.grounded && !a.recoveryUsed)
  Object.assign(b, { stun: 0.3, vz: 12, vy: 8 })
  stepPlayer(b, { x: 1 })
  assert(b.vx > 0 && b.vz > 11)
})

test('attack out of a held shield starts a grab and a dodge avoids the catch', () => {
  const { m, a, b } = duel()
  frames(m, 3, { shield: true })
  assert.equal(a.pose, 'shield')
  frames(m, 7, { shield: true, attack: true }, { dodge: true })
  assert.equal(a.pose, 'grab')
  assert.equal(b.grabbedBy, 0)
})

test('a shield can be grabbed, pummeled, migrated between hosts and thrown upward', () => {
  const { m, a, b } = caught()
  frames(m, 5, { attack: true })
  assert.equal(b.damage, 3)
  const packet = unpack(pack(snapshot(m)), 'arena', 'brawl')
  const resumed = createMatch('brawl')
  resumed.players = packet.players
  resumed.tick = packet.tick
  const [owner, victim] = resumed.players
  assert.equal(owner.costume, 2)
  assert.equal(owner.holding, b.id)
  assert.equal(victim.grabbedBy, a.id)
  assert(owner.pummelCd > 0 && owner.grabCd > 0)
  frames(resumed, 5, { up: true })
  assert.equal(owner.pose, 'throw')
  assert.equal(owner.holding, 0)
  assert.equal(victim.grabbedBy, 0)
  assert.equal(victim.damage, 14)
  assert(victim.vy > victim.vz)
  const out = unpack(pack(snapshot(resumed)), 'arena', 'brawl')
  assert(out.events.some((e) => e.type === 'throw' && e.target === victim.id))
})

test('escapes, disconnects and third-party hits all release the captured fighter', () => {
  const escape = caught()
  for (let i = 0; i < 10; i++) frames(escape.m, 1, {}, { jump: i % 2 === 0 })
  assert.equal(escape.b.grabbedBy, 0)
  assert(escape.b.invuln > 0)
  for (const id of [1, 2]) {
    const { m, a, b } = caught()
    leavePlayer(m, id)
    assert.equal(a.holding, 0)
    assert.equal(b.grabbedBy, 0)
    assert.notEqual(b.pose, 'held')
  }
  const { m, a, b } = caught()
  const c = joinPlayer(m, fighter(3))
  Object.assign(c, { x: 0, z: -1.8, yaw: 0, invuln: 0 })
  for (let i = 0; i < 5; i++) stepMatch(m, new Map([[3, { attack: true }]]))
  assert(a.damage > 0)
  assert.equal(b.grabbedBy, 0)
  assert.equal(a.holding, 0)
})

test('hard controllers evade a visible wind-up, punish shields and recover offstage', () => {
  assert.equal(CPU_LEVEL, 9)
  const guard = duel(true)
  Object.assign(guard.a, { pose: 'special', time: 0.1 })
  frames(guard.m, 1)
  assert(['shield', 'dodge'].includes(guard.b.pose))
  frames(guard.m, 6)
  assert.equal(guard.b.damage, 0)
  const { m, a, b } = duel(true)
  frames(m, 26, { shield: true })
  assert(m.events.some((e) => e.type === 'grab' && e.id === b.id))
  assert(m.events.some((e) => e.type === 'throw' && e.id === b.id))
  assert.equal(a.damage, 14)
  const recovery = duel(true)
  Object.assign(recovery.b, { x: 12.4, y: -0.35, z: 0, jumps: 2, vy: -1, grounded: false })
  frames(recovery.m, 1)
  assert.equal(recovery.b.pose, 'special')
  assert.equal(recovery.b.moveDir, 1)
  assert(recovery.b.vy > 0 && recovery.b.vx < 0)
})

test('controller and human strikes use identical damage, velocity and stun rules', () => {
  const cpu = duel(true)
  const manual = duel()
  for (const { a, b } of [cpu, manual]) {
    b.fighter = 'Fx'
    b.pose = 'attack'
    b.time = 3 * DT
    a.damage = 70
  }
  frames(cpu.m, 1)
  frames(manual.m, 1, {}, cpu.m.brains.get(cpu.b.id).input)
  for (const k of ['damage', 'vx', 'vy', 'vz', 'stun']) assert.equal(cpu.a[k], manual.a[k])
  assert.equal(cpu.a.damage, 78)
})

test('a respawning bot changes to another valid costume without affecting the player', () => {
  const { m, a, b } = duel(true)
  const before = b.costume
  b.y = -6
  frames(m, 104)
  assert(b.alive)
  assert.notEqual(b.costume, before)
  assert(costumes(b.fighter)[b.costume])
  assert.equal(a.costume, 2)
})

test('both world modes use short unique names, valid colors and full-strength controllers', local, () => {
  const t = makeTerrain(rom, 'castle')
  for (const mode of ['royale', 'brawl'])
    for (const expanded of [false, true]) {
      const m = createMatch(mode, t, 'castle', expanded)
      joinPlayer(m, fighter(1))
      if (mode === 'royale') frames(m, 240)
      const bots = m.players.filter((p) => p.bot)
      assert.equal(bots.length, 31)
      assert.equal(new Set(bots.map((p) => p.name)).size, 31)
      assert.equal(new Set(bots.map((p) => p.fighter + p.costume)).size, 31)
      for (const bot of bots) {
        assert.match(bot.name, /^[A-Z]{3,4}$/)
        assert(costumes(bot.fighter, expanded)[bot.costume])
      }
      const [a, b] = m.players
      Object.assign(a, { x: 0, y: t.floor(0, 12, 21), z: 21, yaw: 0, pose: 'special', time: 0.1, invuln: 0 })
      Object.assign(b, { x: 0, y: t.floor(0, 12, 22.8), z: 22.8, yaw: Math.PI, invuln: 0 })
      m.players = [a, b]
      stepMatch(m)
      assert(['shield', 'dodge'].includes(b.pose))
    }
})

test(
  'castle lake supports diving to the bottom, horizontal travel, rising, camera recovery and jumping',
  local,
  () => {
    const t = makeTerrain(rom, 'castle')
    const { a: p } = duel()
    Object.assign(p, { x: 44, z: 40, y: -1.6, grounded: false })
    const swim = (frames, input) => {
      for (let i = 0; i < frames; i++) stepPlayer(p, input, DT, t)
    }
    const camera = () => t.camera({ x: p.x, y: p.y + 1.1, z: p.z }, { x: p.x, y: p.y + 3.6, z: p.z + 4 })
    swim(240, { down: true })
    assert.equal(p.y, t.floor(p.x, 10, p.z))
    assert(p.swimming && p.grounded)
    assert(camera().y < t.water(p.x, p.z))
    swim(40, { up: true })
    assert(p.swimming && !p.grounded)
    const x = p.x
    swim(30, { x: 1 })
    assert(p.x > x + 1)
    const y = p.y
    swim(12, { x: 1 })
    assert(Math.abs(p.y - y) < 0.04)
    swim(180, { up: true })
    assert(Math.abs(p.y - (t.water(p.x, p.z) - 0.84)) < 0.01)
    assert(camera().y > t.water(p.x, p.z))
    swim(5, { jump: true })
    assert(!p.swimming && p.vy > 0)
    swim(125, { down: true })
    const deep = p.y
    swim(1, { down: true, special: true })
    assert(p.y < deep && p.swimming)
    swim(36, {})
    assert(p.y < deep && p.swimming)
  },
)
