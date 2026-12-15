import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { campaignCrowd, decodeCrowd, encodeCrowd } from '../public/crowd.js'
import { forms } from '../public/native-battle.js'

const fighter = {
  nativeKind: 10,
  life: 5,
  slot: 31,
  x: -1751,
  y: 128,
  z: 2124,
  damage: 32.5,
  animation: 301,
  frame: 12.5,
  motion: 350,
  heldItem: 12,
  itemScale: 1.5,
  capFlags: 1,
  buttons: 0x101,
  sx: 0.5,
  sy: -1,
  yaw: -1.5,
  lane: 2.5,
  trigger: 0.5,
  cx: 1,
  cy: 0,
  partner: {
    dx: 3,
    dy: 4,
    dz: -1,
    yaw: 0.5,
    animation: 3,
    motion: 17,
    percent: 13.5,
    frame: 4.5,
    grounded: true,
  },
}
const item = { x: 10, y: 200, z: -1200, itemKind: 12, owner: 31, serial: 45, held: true }

test('crowd snapshot keeps slot 31, both sticks, Nana and item ownership in one packet', () => {
  const rows = Array.from({ length: 31 }, (_, n) => ({ ...fighter, slot: n + 1 }))
  const bytes = encodeCrowd(rows, Array(64).fill(item))
  assert(bytes.length + 12 <= 3000)
  const { players, items } = decodeCrowd(bytes)
  assert.equal(players.length, 31)
  const p = players.at(-1)
  assert.equal(p.slot, 31)
  for (const key of [
    'buttons',
    'x',
    'y',
    'z',
    'damage',
    'animation',
    'frame',
    'motion',
    'heldItem',
    'itemScale',
    'capFlags',
    'life',
    'cx',
    'cy',
  ])
    assert.equal(p[key], fighter[key])
  for (const key of ['yaw', 'lane', 'trigger', 'sx', 'sy']) assert(Math.abs(p[key] - fighter[key]) < 0.01)
  assert.equal(p.partner.dz, -1)
  assert.equal(p.partner.percent, 13.5)
  assert.equal(items[0].owner, 31)
  assert.equal(items[0].held, true)
})

test('malformed crowd packets cannot enter a fighter scene', () => {
  const packet = encodeCrowd([fighter])
  for (let i = 0; i < packet.length; i++) assert.equal(decodeCrowd(packet.slice(0, i)), undefined)
  assert.equal(decodeCrowd(encodeCrowd([fighter, fighter])), undefined)
  for (const fields of [
    { slot: 0 },
    { slot: 32 },
    { nativeKind: 254 },
    { damage: 1150 },
    { heldItem: 999 },
    { motion: 2000 },
  ])
    assert.equal(decodeCrowd(encodeCrowd([{ ...fighter, ...fields }])), undefined)
  assert.equal(decodeCrowd(encodeCrowd([fighter], [{ ...item, owner: 99 }])), undefined)
})

test('course changes reset the cast and joining humans replace occupied physical slots', () => {
  let mask = 0xfffffffe
  const heap = new Float32Array(6000)
  const scene = {
    HEAPF32: heap,
    _worldBuffer: () => 4,
    _campaignSlots: () => mask,
    _campaignOrigin() {},
    _campaignState: () => 4096,
    _campaignItems: () => 0,
  }
  const view = new Float32Array(42)
  view[11] = 16
  view[12] = 1
  view[32] = -11000
  const m = { x: -1328, y: 260, z: 4664, yaw: Math.PI, floorAt: () => 260 }
  const system = campaignCrowd(true)
  const role = { leader: true, expanded: true, count: 1 }
  const net = { course: () => role, share() {} }
  system.attach(scene)
  const tick = () => {
    system.course(view, net)
    scene.crowd.before(m, view, 0, 0, 0, 0)
    return system.crowd.players
  }
  const first = tick().slice()
  assert.equal(first.length, 31)
  assert.equal(new Set(first.map((p) => p.name)).size, 31)
  assert.equal(new Set(first.map((p) => p.choice)).size, 31)
  for (const p of first) {
    assert(Math.hypot(p.x - m.x, p.z - m.z) > 850)
    assert.equal(heap[1 + 32 * p.index + 2], 1)
  }
  mask &= ~(1 << 4)
  role.count = 2
  const next = tick()
  assert.equal(next.length, 30)
  assert(next.every((p) => p.index !== 4))
  assert.equal(heap[1 + 4 * 32], 0)
  assert.equal(next[0], first[0])
  role.count = 1
  mask = 0xfffffffe
  assert.equal(tick().length, 31)
  view[11] = 9
  assert.notEqual(tick()[0], first[0])
  role.expanded = false
  assert(tick().every((p) => forms.indexOf(p.choice) < 27))
  system.dispose()
  assert.equal(net.onCrowd, null)
})
