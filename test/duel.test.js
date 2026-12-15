import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { makeDuel } from '../public/duel.js'
import { POSE } from '../public/moves.js'

// Each player has its own browser callbacks. Network IDs are 0 and 5, while
// the engine's two local views identify the *other* actor as 3 and 1.
globalThis.window = {}
after(() => {
  delete globalThis.window
})
function player(id, z, factories, cache) {
  const duel = makeDuel(factories, cache)
  const m = {
    id: 'Fx',
    active: true,
    x: 0,
    y: 0,
    z,
    yaw: id ? Math.PI : 0,
    grounded: true,
    weight: 100,
    pose: POSE.idle,
    direction: 0,
    frame: 0,
    percent: 0,
    shield: 0,
    hitlag: 0,
    stun: 0,
    throwData(dir) {
      const angle = dir === 1 ? 90 : dir === -1 ? 70 : 35
      return { angle, growth: 100, base: 45, fixed: 0, damage: 11, element: 0 }
    },
  }
  return { id, duel, m, send: window.__sm64Transmit, receive: window.__sm64Receive }
}
function hit(source, damage, flags = 0) {
  return {
    source,
    damage,
    flags,
    ground: true,
    air: true,
    ax: 0,
    ay: 70,
    az: 40,
    bx: 0,
    by: 75,
    bz: 75,
    radius: 35,
    angle: 361,
    growth: 100,
    base: 40,
    fixed: 0,
    element: 0,
  }
}
function packet(p) {
  // sizeof the native extension. Its position in a packed struct is unaligned.
  const bytes = new Uint8Array(new ArrayBuffer(260), 3, 256)
  p.send(bytes, p.id)
  return bytes
}
function game(factories, cache) {
  const a = player(0, 0),
    b = player(5, 90, factories, cache)
  function step(hits = [], controls = {}, escape = {}) {
    for (const [p, h, c] of [
      [a, hits, controls],
      [b, [], escape],
    ]) {
      if (p.m.hitlag > 0) p.m.hitlag--
      else if (p.m.stun > 0) p.m.stun--
      p.duel.tick(p.m, h, c)
    }
    for (const [from, to] of [
      [a, b],
      [b, a],
    ])
      to.receive(packet(from), to.id, from.id === 0 ? 1 : 3, from.id, from.m.x, from.m.y, from.m.z)
  }
  return {
    a,
    b,
    step,
    wait(n) {
      for (let i = 0; i < n; i++) step()
    },
  }
}

test('a repeated attack hits once using its strongest overlapping capsule', () => {
  const { a, b, step, wait } = game()
  a.m.effects = [{ kind: 'laser', radius: 5, x: 0, y: 70, z: 80, vx: 1, vy: 0, vz: 0 }]
  Object.assign(a.m, { pose: POSE.jab, direction: -2, frame: 8 })
  step([hit(1, 7), hit(1, 16)])
  const state = b.duel.remote(1)
  assert.equal(state.pose, POSE.jab)
  assert.equal(state.direction, -2)
  assert.equal(state.frame, 8)
  assert.equal(state.effects[0].kind, 'laser')
  assert(state.effects[0].vx > 0.99)
  assert.equal(b.duel.remote(3), null)
  step([hit(1, 16)])
  assert.equal(b.m.percent, 16)
  assert(b.m.stun > 0 && b.m.hitlag > 0 && b.m.vz > 0 && b.m.vy > 0)
  step()
  assert(a.m.hitlag > 0)
  wait(20)
  step([hit(1, 16)])
  step()
  assert.equal(b.m.percent, 16)
  assert.equal(a.duel.remote(3).percent, 16)
  step([hit(2, 11)])
  step()
  assert.equal(b.m.percent, 27)
  a.m.active = false
  step()
  assert.equal(b.duel.remote(1), null)
})

test('guard, counter, absorption, reflection and invincibility resolve on the defender', () => {
  for (const mode of ['shield', 'counter', 'reflect', 'absorb', 'invincible']) {
    const { a, b, step } = game()
    const shot = mode === 'reflect' || mode === 'absorb'
    b.m.percent = 20
    b.m[mode] = 1
    step([hit(15, 9, shot ? 1 : 0)])
    step()
    step()
    assert.equal(b.m.percent, mode === 'absorb' ? 11 : 20, mode)
    if (mode === 'shield') assert(b.m.shield < 1 && b.m.stun > 0)
    if (shot) assert.deepEqual(a.m.consumed, [15])
    if (mode === 'reflect' || mode === 'counter') assert(a.m.percent > 9)
  }
})

test('grabs bypass guard and confirm both players before pummeling and throwing', () => {
  for (const dir of [1, 2, -1, -2]) {
    const { a, b, step, wait } = game()
    b.m.shield = 1
    a.m.pose = POSE.grab
    step([hit(15, 0, 16)])
    step()
    assert.equal(b.m.pose, POSE.held)
    wait(4)
    assert(a.m.locked && b.m.locked)
    assert.equal(a.m.pose, POSE.hold)
    step([], { attack: true })
    assert.equal(a.m.pose, POSE.pummel)
    wait(8)
    assert.equal(b.m.percent, 3)
    step([], dir === 1 ? { up: true } : dir === -1 ? { down: true } : { z: Math.sign(dir) })
    assert.equal(a.m.pose, POSE.throw)
    assert.equal(a.m.direction, dir)
    wait(5)
    assert.equal(b.m.percent, 14)
    assert(!b.m.locked)
    if (Math.abs(dir) === 2) assert(b.m.vz * dir > 0)
    wait(10)
    assert(!a.m.locked)
  }
})

test('a captive can escape by tapping and is released if the attacker leaves', () => {
  for (const exit of [false, true]) {
    const { a, b, step, wait } = game()
    step([hit(1, 0, 16)])
    wait(8)
    assert(a.m.locked && b.m.locked)
    if (exit) a.m.active = false
    for (let i = 0; i < 12; i++) step([], {}, exit ? {} : { attack: !(i % 2) })
    assert(!a.m.locked && !b.m.locked)
    assert.equal(b.m.percent, 0)
  }
})

test('the local joint pose moves a synthetic hurt capsule into the incoming attack', () => {
  // Single synthetic ftData descriptor. No game files are needed.
  const bytes = new Uint8Array(320),
    v = new DataView(bytes.buffer)
  v.setUint32(4, 280)
  v.setUint32(32, 64)
  v.setFloat32(32 + 64 + 140, 1)
  v.setUint32(32 + 48, 208)
  v.setUint32(32 + 208, 1)
  v.setUint32(32 + 212, 216)
  v.setUint32(32 + 216, 3)
  v.setFloat32(32 + 216 + 36, 2)
  const factory = {
    joint(pose, dir, frame, bone) {
      assert.equal(bone, 3)
      return [frame ? 1.5 : 30, 7, 0]
    },
  }
  const { b, step } = game({ Fx: factory }, new Map([['PlFx.dat', bytes]]))
  step([hit(5, 12)])
  step()
  assert.equal(b.m.percent, 0)
  b.m.frame = 4
  step([hit(6, 0, 16)])
  step()
  assert(!b.m.locked, 'only grabbable capsules can be captured')
  step([hit(5, 12)])
  step()
  assert.equal(b.m.percent, 12)
})

test('short, overfilled, replayed and non-finite player packets cannot damage a peer', () => {
  const { a, b } = game()
  a.duel.tick(a.m, [hit(50, 20)])
  const bytes = packet(a)
  const invalid = bytes.slice()
  invalid[10] = 7
  for (const bad of [bytes.slice(0, 255), invalid]) b.receive(bad, 5, 1, 0, 0, 0, 0)
  b.receive(bytes, 5, 1, 0, 0, NaN, 0)
  assert.equal(b.duel.remote(1), null)
  a.duel.tick(a.m)
  b.receive(packet(a), 5, 1, 0, 0, 0, 0)
  b.receive(bytes, 5, 1, 0, 0, 0, 0)
  b.duel.tick(b.m)
  assert.equal(b.m.percent, 0)
})

test('scripted pummel and throw contacts use their own release frames', () => {
  const { a, b, step, wait } = game()
  a.m.moveData = (pose) =>
    pose === POSE.pummel
      ? { duration: 20, script: { events: [{ start: 12, damage: 2 }] } }
      : {
          duration: 26,
          script: {
            throwFrame: 14,
            turnFrame: 12,
            events: [
              { start: 8, damage: 4 },
              { start: 8, damage: 4 },
            ],
          },
        }
  step([hit(3, 0, 16)])
  wait(4)
  step([], { attack: true })
  wait(6)
  assert.equal(b.m.percent, 0)
  wait(5)
  assert.equal(b.m.percent, 2)
  step([], { z: -1 })
  wait(4)
  assert.equal(b.m.percent, 2)
  wait(3)
  assert.equal(b.m.percent, 6)
  assert(b.m.locked)
  step()
  assert.equal(b.m.percent, 17)
  assert(b.m.vz < 0)
})

test('a projectile with zero knockback adds percent without locking movement', () => {
  const { a, b, step } = game()
  Object.assign(b.m, { pose: POSE.run, vz: 40 })
  step([{ ...hit(7, 3, 1), growth: 0, base: 0 }])
  step()
  assert.equal(b.m.percent, 3)
  assert.equal(b.m.vz, 40)
  assert.equal(b.m.pose, POSE.run)
  assert.equal(b.m.stun + b.m.hitlag, 0)
  step()
  assert.deepEqual(a.m.consumed, [7])
})

test('consecutive frames preserve several moving hitboxes and a full effect list', () => {
  const { a, b, step } = game()
  const first = Array.from({ length: 4 }, (_, i) => ({ ...hit(1, 7), ax: 100 + i, bx: 130 + i }))
  const second = first.map((h) => ({ ...h, ax: h.bx, ay: h.by, az: h.bz, bx: h.bx + 30 }))
  a.m.effects = Array.from({ length: 6 }, (_, i) => ({ x: i * 10, y: 10, z: 0, radius: 4, kind: 'needle' }))
  step([...first, ...second, hit(2, 6, 1)])
  const { hits, effects } = b.duel.remote(1)
  assert.equal(hits.length, 5)
  assert.equal(hits[0].ax, 100)
  assert.equal(hits[0].bx, 160)
  assert.equal(hits[4].source, 2)
  assert.equal(effects.length, 6)
  assert.equal(effects[5].x, 50)
})

test('Sing only stuns grounded targets, expires and breaks on the next hit', () => {
  const sing = { ...hit(5, 0), element: 6 }
  for (const grounded of [false, true]) {
    const { a, b, step, wait } = game()
    Object.assign(b.m, { grounded, vx: 8, vy: 12, vz: -14, percent: 42 })
    step([sing])
    step()
    assert.equal(b.m.percent, 42)
    if (!grounded) {
      assert.equal(b.m.stun, 0)
      assert.equal(b.m.vy, 12)
      continue
    }
    assert(b.m.stun > 0 && b.m.stun <= 90)
    assert.deepEqual([b.m.vx, b.m.vy, b.m.vz], [0, 0, 0])
    assert.equal(a.duel.remote(3).pose, POSE.hit)
    wait(91)
    assert.equal(b.m.stun, 0)
    assert.equal(b.m.resting, false)
    step([{ ...sing, source: 6 }])
    step()
    assert(b.m.resting)
    step([{ ...hit(7, 3, 1), growth: 0, base: 0 }])
    step()
    assert.equal(b.m.percent, 45)
    assert.equal(b.m.stun, 0)
    assert.equal(b.m.resting, false)
  }
})

test('the attacker gets a single connection tick only for unblocked hits', () => {
  for (const shield of [0, 1]) {
    const { a, b, step } = game()
    b.m.shield = shield
    step([hit(457, 6)])
    step()
    assert.equal(a.m.connected, 0)
    step()
    assert.equal(a.m.connected, shield ? 0 : 457)
    step()
    assert.equal(a.m.connected, 0)
  }
})

test('special catches automatically follow through with scripted contacts and release', () => {
  for (const [id, dir, damage, before] of [
    ['Ca', 1, 12, 5],
    ['Gn', 1, 15, 4],
    ['Mt', 2, 10, 0],
    ['Ys', 0, 7, 0],
  ]) {
    const { a, b, step, wait } = game()
    const dive = dir === 1
    const events =
      id === 'Ca'
        ? [{ start: 2, damage: 5 }]
        : id === 'Gn'
          ? [3, 7, 11, 15].map((start) => ({ start, damage: 1 }))
          : []
    const release = { damage, angle: 361, growth: 82, fixed: 0, base: 40, element: 1 }
    a.m.moveData = (pose, direction) => {
      assert.equal(direction, dir)
      const expected = dive ? POSE.special3 : id === 'Ys' ? POSE.special2 : POSE.special
      const thrown = pose === expected ? [release] : []
      return { duration: 16, script: { events, thrown, vars: [{ frame: 14, slot: 0, value: 1 }] } }
    }
    Object.assign(a.m, { id, pose: POSE.special, direction: dir })
    step([{ ...hit(100, 1, 16), element: 8 }])
    a.m.pose = POSE.fall
    wait(4)
    assert.equal(a.m.pose, id === 'Mt' ? POSE.special : POSE.special2)
    assert.equal(b.m.pose, POSE.held)
    wait(8)
    assert.equal(a.m.pose, dive ? POSE.special3 : id === 'Ys' ? POSE.special2 : POSE.special)
    assert.equal(b.m.percent, before + damage)
    assert(!b.m.locked)
    if (id === 'Ys') assert(b.m.stun && !b.m.vy)
    wait(8)
    assert(!a.m.locked)
  }
})

test('a rushing fighter who has already crossed the target launches it in the travel direction', () => {
  const { a, b, step } = game()
  a.m.z = 140
  step([hit(84, 10, 4)])
  step()
  assert.equal(b.m.percent, 10)
  assert(b.m.vz > 0)
})

test('a skipped first laser sweep is recovered once and cannot hit after a successful dodge', () => {
  for (const dropped of [false, true]) {
    const { a, b, step } = game()
    step()
    const first = { ...hit(51, 3, 1), growth: 0, base: 0 }
    a.duel.tick(a.m, [first])
    if (!dropped) {
      b.m.invincible = true
      b.receive(packet(a), 5, 1, 0, 0, 0, 0)
      b.duel.tick(b.m)
      b.m.invincible = false
    }
    // The next sweep is already beyond this defender. Its packet protects
    // the first sweep only when the receiver observes a sequence gap.
    const next = { ...first, az: 240, bz: 380 }
    a.duel.tick(a.m, [next])
    b.receive(packet(a), 5, 1, 0, 0, 0, 0)
    const received = b.duel.remote(1)
    assert.equal(received.hits.length, dropped ? 2 : 1)
    b.duel.tick(b.m)
    assert.equal(b.m.percent, dropped ? 3 : 0)
    step([next])
    step()
    assert.equal(b.m.percent, dropped ? 3 : 0)
  }
})

test('the acknowledgement window counts ticks even if a laser uses several sweeps per tick', () => {
  const { a, b, step } = game()
  step()
  const shot = { ...hit(52, 3, 1), growth: 0, base: 0 }
  a.duel.tick(a.m, [shot])
  b.receive(packet(a), 5, 1, 0, 0, 0, 0)
  b.duel.tick(b.m)
  const receipt = packet(b)
  // The first valid contact is still within the 18-tick round trip.
  for (let i = 0; i < 12; i++) {
    a.duel.tick(a.m, [0, 20, 40].map((az) => ({ ...shot, az: 800 + az, bz: 940 + az })))
  }
  a.receive(receipt, 0, 3, 5, 0, 0, 90)
  a.duel.tick(a.m)
  assert.deepEqual(a.m.consumed, [52])
})
