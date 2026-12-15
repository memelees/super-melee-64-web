import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courseItems, dropEffect, writeItems, receiveItems } from '../public/items.js'
import { extend, readExtension, packetSize } from '../public/native-network.js'

const ground = () => 260
function player(id, enabled = true) {
  const m = {
    x: 50,
    y: 260,
    z: 3500,
    yaw: Math.PI,
    canCollect: true,
    grounded: true,
    heldItem: -1,
    floorAt: ground,
  }
  const view = new Float32Array(42)
  const won = [],
    peers = new Map()
  const battle = { _battlePickup: (kind) => won.push(kind) }
  const course = courseItems(enabled)
  return {
    m,
    view,
    won,
    peers,
    step(t, c = {}) {
      course.prepare(m, battle, view, c, peers, id, t)
      return c
    },
  }
}
function landed(a) {
  for (let t = 0; t < 120; t++) a.step(t)
  return a.m.drop
}
function visit(a, d) {
  Object.assign(a.m, { x: d.x, y: d.y, z: d.z })
  a.peers.set(1, { slot: 1, id: 0, epoch: 1, state: { drop: { ...d } } })
}
test('drops land on reachable course surfaces and leave with the room', () => {
  const a = player(0)
  a.m.floorAt = () => -11000
  for (let t = 0; t < 150; t++) a.step(t)
  assert.equal(a.m.drop, null)
  a.m.floorAt = ground
  a.m.blocked = () => true
  a.step(151)
  assert.equal(a.m.drop, null)
  a.m.blocked = () => false
  a.step(182)
  const d = a.m.drop
  assert.equal(d.kind, 12)
  assert.ok(dropEffect(d).y > ground() + 200)
  for (let t = 183; t < 211; t++) a.step(t)
  assert.equal(dropEffect(d).y, ground() + 8)
  a.view[12]++
  a.step(211)
  assert.equal(a.m.drop, null)
  const disabled = player(0, false)
  assert.equal(landed(disabled), null)
})
test('two requests, a competing owner and repeated grants yield a single native item', () => {
  const owner = player(0),
    a = player(5),
    b = player(13)
  const drop = landed(owner)
  for (const [client, id] of [
    [a, 5],
    [b, 13],
  ]) {
    visit(client, drop)
    assert.equal(client.step(120, { attack: true }).attack, false)
    owner.peers.set(id, { id, state: client.m })
  }
  Object.assign(owner.m, { x: drop.x, z: drop.z })
  owner.step(121, { grab: true })
  assert.equal(drop.winner, 6)
  for (const client of [a, b]) {
    client.peers.get(1).state.drop = { ...drop }
    for (let t = 122; t < 131; t++) client.step(t, { attack: true })
  }
  assert.deepEqual([owner.won, a.won, b.won], [[], [12], []])
})
test('a recycled peer slot, an expired request or an unsolicited grant cannot mint an item', () => {
  const d = landed(player(0))
  for (const mode of ['depart', 'epoch', 'stale', 'kind', 'unsolicited']) {
    const p = player(7)
    visit(p, d)
    p.step(100, { grab: mode !== 'unsolicited' })
    const owner = p.peers.get(1)
    owner.state.drop.winner = 8
    if (mode === 'depart') p.peers.set(1, { ...owner })
    if (mode === 'epoch') owner.epoch++
    if (mode === 'kind') owner.state.drop.kind = 9
    p.step(mode === 'stale' ? 160 : 101)
    assert.deepEqual(p.won, [], mode)
  }
})
test('touch items need no attack and ordinary pickups wait for a fresh press', () => {
  for (const kind of [10, 26, 27, 0, 1, 9, 12, 16, 34]) {
    const a = player(0),
      d = landed(a)
    d.kind = kind
    Object.assign(a.m, { x: d.x, z: d.z })
    a.step(120)
    assert.equal(a.won.length, +[10, 26, 27].includes(kind))
    a.step(121, { grab: true })
    a.step(122, { grab: true })
    assert.deepEqual(a.won, [kind])
  }
})
test('item poses fit around attacks, companion and capability data, with bounded decoding', () => {
  const d = { id: 211, kind: 0, x: -221, y: 270, z: 2000, age: 75 }
  const item = {
    ...dropEffect(d),
    itemKind: 34,
    serial: 43210,
    held: true,
    frame: 8.25,
    animation: -1,
    scale: [0.5, 1.25, 2],
    hide: 0x80004005,
    vx: 4.5,
    motion: 9,
  }
  const m = {
    nativeScene: { _battleItems() {} },
    itemScale: 1.5,
    drop: d,
    request: { id: 3, owner: 10 },
    nativeEffects: Array(8).fill(item),
  }
  for (let n = 0; n <= 16; n++) {
    const view = new DataView(new ArrayBuffer(packetSize))
    const data = new Uint8Array(view.buffer)
    data.fill(17, 384, 384 + 52 * n)
    data.fill(55, 1216, 1240)
    data[1279] = 1
    writeItems(view, m, n)
    assert.ok(data.subarray(384, 384 + 52 * n).every((x) => x === 17))
    assert.ok(data.subarray(1216, 1240).every((x) => x === 55))
    assert.equal(data[1279], 1)
    const a = { x: -225, y: 260, z: 2010 }
    receiveItems(view, a, n)
    assert.equal(a.itemScale, 1.5)
    assert.equal(a.drop.id, d.id)
    assert.deepEqual(a.request, m.request)
    assert.equal(a.effects.length, 1 + Math.min(8, Math.floor((832 - 52 * n) / 36)))
    const e = a.effects[1]
    if (e)
      for (const field of [
        'itemKind',
        'held',
        'motion',
        'frame',
        'scale',
        'hide',
        'vx',
        'serial',
        'animation',
      ])
        assert.deepEqual(e[field], item[field], field)
    data[1241] = 255
    const bad = { ...a, effects: [] }
    receiveItems(view, bad, n)
    assert.deepEqual(bad.effects, [])
  }
})
test('a missed one-frame grab is recovered once on a packet gap', () => {
  const b = new Uint8Array(packetSize)
  const m = {
    active: true,
    nativeScene: {},
    nativeKind: 1,
    nativeCharacter: 2,
    nativeX: 0,
    nativeY: 0,
    percent: 0,
    frame: 0,
  }
  extend(
    b,
    m,
    [],
    [{ flags: 16, source: 120, radius: 55, ax: 0, ay: 0, az: 0, bx: 0, by: 2, bz: 0, damage: 0 }],
    null,
  )
  for (const prior of [8, 9]) {
    const peer = { seq: 10, x: 0, y: 0, z: 0 }
    assert.equal(readExtension(b, peer, prior), true)
    assert.equal(peer.hits.length, 9 - prior)
  }
})

test('reusable equipment transfers from the native scene with its remaining uses once', () => {
  const course = courseItems(true)
  const view = new Float32Array(42)
  const m = {
    x: 0,
    y: 260,
    z: 0,
    grounded: true,
    canCollect: true,
    heldItem: -1,
    resting: 43211,
    floorAt: ground,
    nativeEffects: [{ serial: 43211, x: 30, y: 295, z: 45, held: false, itemKind: 16 }],
  }
  const calls = []
  const game = {
    _battleSettle(id) {
      calls.push(id)
      return 6
    },
    _battlePickup(kind, ammo) {
      calls.push([kind, ammo])
      return true
    },
  }
  course.prepare(m, game, view, {}, new Map(), 0, 1)
  assert.equal(m.drop.kind, 16)
  const packet = new DataView(new ArrayBuffer(packetSize))
  writeItems(packet, { drop: m.drop, nativeScene: { _battleItems() {} } }, 0)
  const remote = { x: 0, y: 260, z: 0 }
  receiveItems(packet, remote, 0)
  assert.equal(remote.drop.ammo, 6)
  course.prepare(m, game, view, { grab: true }, new Map(), 0, 2)
  course.prepare(m, game, view, { grab: true }, new Map(), 0, 3)
  assert.deepEqual(calls, [43211, [16, 6]])
})
