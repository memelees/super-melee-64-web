import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extend, packetSize, readExtension, nativeNetwork } from '../public/native-network.js'

const actor = {
  active: true,
  nativeScene: {},
  nativeCharacter: 2,
  nativeKind: 1,
  nativePad: 12,
  nativeX: -1,
  nativeY: 0.5,
  percent: 7.25,
  motion: 221,
  frame: 14.5,
  grounded: true,
  capFlags: 25,
  x: 0,
  y: 0,
  z: 0,
}
const sweep = {
  source: 42,
  flags: 1,
  ax: 10,
  ay: 57,
  az: -24,
  bx: 11,
  by: 64,
  bz: -50,
  radius: 19,
  damage: 5,
  angle: 361,
  growth: 55,
  fixed: 0,
  base: 80,
  element: 1,
  owner: 0,
  index: 1,
  rehit: 0,
  severity: 1,
  sound: 3,
}
function wire(hits = [], previous = [], pair) {
  const b = new Uint8Array(new ArrayBuffer(packetSize + 3), 3, packetSize)
  extend(b, actor, hits, previous, pair)
  return b
}
const pose = () => ({ x: 0, y: 0, z: 0, seq: 0 })
test('Unaligned packet preserves the release impulse, grab state and full native sweep', () => {
  const state = Array.from({ length: 24 }, (_, i) => i * 0.25)
  state[0] = 2
  const b = wire([sweep], [], { role: 3, source: 42, peer: { id: 8 }, state })
  const a = pose()
  assert(readExtension(b, a))
  assert.deepEqual(a.state, state)
  assert.equal(a.target, 8)
  assert.equal(a.motion, 221)
  assert.equal(a.capFlags, 25)
  assert.deepEqual(a.hits, [sweep])
  assert.equal(a.percent, actor.percent)
})
test('Prior shots recover only across a packet gap, including sequence wrap', () => {
  const b = wire([sweep], [{ ...sweep, bx: 0 }])
  const a = pose()
  assert(readExtension(b, a, 65535))
  assert.equal(a.hits.length, 1)
  assert(readExtension(b, a, 65534))
  assert.equal(a.hits.length, 2)
  assert.equal(a.hits[1].bx, 0)
})
test('Limits remote inputs and filters nonfinite or implausible sweeps before native processing', () => {
  const b = wire([
    { ...sweep, radius: Infinity },
    { ...sweep, ay: 8000 },
    { ...sweep, index: 4 },
    ...Array(20).fill(sweep),
  ])
  const a = pose()
  assert(readExtension(b, a))
  assert.equal(a.hits.length, 13)
  for (const idx of [257, 258, 259, 272, 273, 274, 275, 278]) {
    const bad = b.slice()
    bad[idx] = 255
    assert(!readExtension(bad, a))
  }
  assert(!readExtension(b.slice(0, 300), a))
  const state = Array(24).fill(NaN)
  assert(!readExtension(wire([], [], { role: 3, peer: { id: 4 }, source: 42, state }), a))
})
test('A remote cannot initiate a grab without a matching local catch. Leaving cancels the paired actors once.', () => {
  const calls = []
  const network = nativeNetwork()
  const heap = new Float32Array(512)
  const scene = {
    HEAPF32: heap,
    _battleNet: () => 4,
    _battleSync(op, slot, id) {
      calls.push([op, slot, id])
      if (op === 6) {
        heap[1] = 1
        return 1
      }
      return 0
    },
  }
  const m = { ...actor, nativeScene: scene }
  const peer = {
    id: 5,
    slot: 1,
    epoch: 0,
    pending: [],
    state: { ...actor, character: 2, kind: 1, link: 1, target: 0, serial: 42, sub: 0 },
  }
  const peers = new Map([[1, peer]])
  const step = (t, hits = []) => network.step(m, peers, hits, 0, t, [])
  assert(!step(1, [sweep]))
  assert(!step(2, [{ ...sweep, source: 43, flags: 16 }]))
  assert(!step(3))
  peer.state.serial = 43
  assert.equal(step(4).role, 3)
  assert.deepEqual(
    calls.find((c) => c[0] === 4),
    [4, 1, 6 * 65536 + 43],
  )
  peers.clear()
  assert(!step(5))
  assert(!step(6))
  assert.deepEqual(
    calls.slice(-2).map((c) => c[0]),
    [8, 2],
  )
  assert.equal(calls.filter((c) => c[0] === 8).length, 1)
})
