import test from 'node:test'
import assert from 'node:assert/strict'
import { nativeBattle, characterId } from '../public/native-battle.js'
import { POSE, renderPose, ANIMATION } from '../public/moves.js'
import { cacheBattle, mount } from '../public/native-runtime.js'

// A test double grows the Wasm heap on every step. Neither the controller
// nor the second substep may hold onto a previous typed array.
function fixture(modify, size = 31) {
  const input = []
  const calls = []
  const fake = {
    HEAPF32: new Float32Array(512),
    _battleBuffer: () => 16,
    _battleStep(pointer) {
      assert.equal(pointer, 16)
      this.HEAPF32 = this.HEAPF32.slice()
      const state = this.HEAPF32.subarray(pointer / 4)
      input.push(state.slice(0, 16))
      state.set([1, 1, 341, 295, input.length, 3, 0, 1, 1, 1, 0, 0, state[12], 1, 1, 0], 16)
      state.set([1234, 1, 4, 5, 6, 8, 5, 6, 3, 4, 361, 75, 0, 20, 0, 1, 1, 0, 2, 0], 32)
      state.set([54, 8, 5, 6, 4, 0, 0, 3], 192)
      modify?.(state, input.length)
    },
  }
  const factory = {
    move: (pose) => (pose === POSE.special ? { index: 295 } : null),
    animation: (index) => (index === 295 ? { clip: 'SpecialNStart' } : undefined),
  }
  const view = new Float32Array(size)
  const c = { stickX: 1, stickY: 0, mag: 0.5, yaw: Math.PI / 2, special: true }
  const m = { yaw: 0, x: 100, y: 10, floorY: 10, z: 0, grounded: true, percent: 22, consumed: [] }
  let count = 0
  const adapter = nativeBattle(
    fake,
    'Fx',
    factory,
    () => ++count,
    () => {},
    3,
  )
  const run = (block = false) =>
    adapter.step(m, view, c, [], (h) => {
      calls.push(h)
      return block
    })
  return { m, input, calls, view, run, adapter }
}

test('the native bridge steps twice, maps the exact animation and offsets both hit sweeps', () => {
  const { m, input, calls, view, run } = fixture((s) => {
    s[15] = 1
  })
  view[28] = -1
  view[29] = -0.25
  view[30] = 0.5
  assert.equal(characterId('Fx'), 2)
  assert.equal(characterId('Sk'), 19)
  assert.equal(characterId('Sn'), 38)
  assert(run())
  assert.deepEqual([...input[0].subarray(0, 8)], [1, 2, 3, 0x200, -0.25, 0.5, 0, 1])
  assert.equal(input[1][0], 0)
  assert.deepEqual([...input[1].subarray(12)], [22, 1, -1, 0])
  assert.equal(m.vx, 60)
  assert.equal(m.vz, 20)
  assert.equal(m.pose, POSE.special)
  assert.equal(renderPose(m), ANIMATION + 295)
  assert.equal(m.frame, 2)
  assert.equal(m.reflect, true)
  assert.equal(m.yaw, Math.PI / 2)
  assert.deepEqual(
    calls.map((h) => [h.source, h.ax, h.ay, h.az, h.bx]),
    [
      [1, 140, 60, 60, 180],
      [1, 170, 60, 70, 210],
    ],
  )
  assert.equal(m.nativeEffects[0].x, 210)
  assert.equal(m.nativeEffects[0].kind, 'laser')
})

test('continuing a transformation preserves the running scene through both substeps', () => {
  const { adapter, input, run } = fixture()
  adapter.restart(true)
  assert(run())
  adapter.restart()
  assert(run())
  assert.deepEqual(input.map((v) => v[0]), [0, 0, 1, 0])
})

test('consumed and blocked shots stop striking and disappear, including on course change', () => {
  const { m, calls, run, adapter } = fixture((state, n) => {
    state[32] = n > 4 ? 999 : 1234
  })
  assert(run())
  m.consumed.push(calls[0].source)
  assert(run())
  assert.equal(calls.length, 2)
  assert.deepEqual(m.nativeEffects, [])
  assert(run(true))
  assert.equal(calls.length, 3)
  assert.deepEqual(m.nativeEffects, [])
  adapter.restart()
  assert(run())
  assert.equal(calls.length, 3)
})

test('a failed second step cannot emit a partial strike or keep a stale special active', (t) => {
  const { m, calls, input, run } = fixture((state, n) => {
    if (n === 4) state[21] = NaN
  }, 28)
  const warning = t.mock.method(console, 'warn', () => {})
  assert(run())
  assert.equal(input[0][4], 0.5)
  assert.equal(input[0][14], 0)
  assert.equal(m.pose, POSE.special)
  assert.equal(run(), false)
  assert.equal(m.pose, POSE.idle)
  assert.equal(m.animation, undefined)
  assert.deepEqual(m.nativeEffects, [])
  assert.equal(calls.length, 2)
  assert.equal(run(), false)
  assert.equal(input.length, 4)
  assert.equal(warning.mock.callCount(), 1)
})

test('local media keeps separate common archives, with no executable and no cross-file reads', async () => {
  const table = new Uint8Array(40)
  const v = new DataView(table.buffer)
  v.setUint32(8, 3)
  v.setUint32(16, 5000)
  v.setUint32(20, 4)
  const entries = new Map([
    ['PlCo.dat', { offset: 5000, bytes: 4 }],
    ['@us/main.ssm', { offset: 6000, bytes: 2 }],
    ['other.bin', { offset: 7000, bytes: 5 }],
  ])
  const cache = new Map([['@baseCommon', new Uint8Array([1, 2])]])
  const reads = []
  const disc = {
    directory: { header: new Uint8Array(0x440), table, size: 8000, entries },
    cache,
    async read(name) {
      reads.push(name)
      cache.set(name, new Uint8Array(entries.get(name).bytes).fill(7))
    },
  }
  await cacheBattle(disc)
  assert.deepEqual(reads, ['PlCo.dat', '@us/main.ssm'])
  const retail = mount(cache)
  const expanded = mount(cache, true)
  assert.equal(new DataView(retail.readDiscSync(0x840, 40).buffer).getUint32(20), 2)
  assert.equal(new DataView(expanded.readDiscSync(0x840, 40).buffer).getUint32(20), 4)
  assert.deepEqual([...retail.readDiscSync(5000, 2)], [1, 2])
  assert.deepEqual([...expanded.readDiscSync(5001, 3)], [7, 7, 7])
  assert.deepEqual([...retail.readDiscSync(6000, 2)], [7, 7])
  assert.equal(retail.readDiscSync(0x440, 1024).some(Boolean), false)
  assert.throws(() => retail.readDiscSync(5001, 2), /Missing/)
  assert.throws(() => expanded.readDiscSync(7000, 5), /Missing/)
})
