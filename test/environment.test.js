import test from 'node:test'
import assert from 'node:assert/strict'
import { environment, environmentAfter, WATER, WING_CAP, WING_FADING } from '../public/environment.js'

function fixture(flags = 0) {
  const instance = {
    HEAPF32: new Float32Array(300),
    _battleBuffer: () => 4 * 4,
    _battleEnvironment: () => 272 * 4,
  }
  const view = new Float32Array(42)
  view[31] = flags
  const sample = () => instance.HEAPF32.subarray(272, 288)
  return { instance, view, sample }
}

test('each underwater step samples depth and headroom relative to the moving feet', () => {
  const { instance, view, sample } = fixture(WATER)
  view[1] = -430
  view[32] = -80
  view[38] = 400
  environment(instance, view, { up: true, jump: true }, 0, 0)
  assert.deepEqual([...sample().slice(0, 3)], [8192 | WATER, 35, 0x10000])
  assert.equal(sample()[6], 40)
  assert.equal(view[39], 1)
  assert.equal(view[40], 0)
  environment(instance, view, { down: true }, 1, 2.5)
  assert.equal(sample()[1], 32.5)
  assert.equal(sample()[2], 0x20000)
  assert.equal(sample()[6], 37.5)
})

test('air loss follows applied damage across both physics ticks and Wasm heap growth', () => {
  const { instance, view, sample } = fixture(WATER)
  for (const sub of [0, 1]) {
    environment(instance, view, {}, sub, 0)
    assert.equal(sample()[15], 0)
    instance.HEAPF32 = instance.HEAPF32.slice()
    sample()[15] = sub ? 3 : 4.5
    environmentAfter(instance, view, {}, sub)
  }
  assert.equal(view[41], 7.5)
  environment(instance, view, {}, 0, 0)
  environmentAfter(instance, view, {}, 0)
  assert.equal(view[41], 0)
})

test('lava wall contact is a single impulse and metal blocks it', () => {
  const { instance, view, sample } = fixture()
  view[16] = -1
  view[33] = 2
  environment(instance, view, {}, 0, 0)
  assert.deepEqual([...sample().slice(3, 6)], [2, -1, 0])
  assert.equal(sample()[11], 24)
  assert.equal(sample()[12], 1)
  environment(instance, view, {}, 1, 0)
  assert.equal(sample()[3], 0)
  assert.equal(sample()[11], 0)
  view[31] = 4096
  view[24] = 1
  environment(instance, view, {}, 0, 0)
  assert.equal(sample()[0], 4096 | 8192 | 16384)
  assert.equal(sample()[3], 0)
})

test('cannon release transfers velocity once in fighter units', () => {
  const { instance, view, sample } = fixture()
  view.set([2, 30, 45, -50], 34)
  environment(instance, view, {}, 0, 0)
  assert.deepEqual([...sample().slice(7, 11)], [2, 1.5, 2.25, -2.5])
  environment(instance, view, {}, 1, 0)
  assert.equal(sample()[7], 0)
})

test('shell and wing travel keep the stick and buttons on the course side', () => {
  for (const flags of [0, 32, 1024, 2048]) {
    const { instance, view } = fixture(flags)
    const pad = instance.HEAPF32.subarray(4, 20)
    pad.set([1, 0x400, 0.5, -1, 0.75], 2)
    environment(instance, view, { up: true, jump: true }, 0, 0)
    const hosted = flags === 1024 || flags === 2048
    assert.deepEqual([...pad.slice(2, 7)], hosted ? [1, 0, 0, 0, 0.75] : [1, 0x400, 0.5, -1, 0.75])
    assert.equal(view[40], 1)
  }
})

test('older engines skip the optional transfer and invalid samples cannot overwrite the heap', () => {
  const { instance, view } = fixture()
  instance.HEAPF32.fill(5)
  environment({}, view, {}, 0, 0)
  environment(instance, view.slice(0, 31), {}, 0, 0)
  assert.equal(view[39], 0)
  instance._battleEnvironment = () => 295 * 4
  assert.throws(() => environment(instance, view, {}, 0, 0), /traversal buffer/)
  assert(instance.HEAPF32.every((value) => value === 5))
})

test('Wing Cap leaves jump and attack with Melee and expires on the next tick', () => {
  const { instance, view, sample } = fixture(WING_CAP)
  const pad = instance.HEAPF32.subarray(4, 20)
  pad.set([0x500, 0.65, -1], 3)
  environment(instance, view, { jump: true, up: true }, 0, 0)
  assert.equal(sample()[14], 1)
  assert.equal(sample()[0], 8192)
  assert.equal(view[40], 0)
  assert.equal(pad[3], 0x500)
  assert.equal(pad[5], -1)
  view[31] |= WING_FADING
  environment(instance, view, { down: true }, 1, 1)
  assert.equal(sample()[2], 0x20000)
  assert.equal(sample()[14], 1)
  assert.equal(sample()[0], 8192)
  for (const flags of [WING_CAP | WATER, WING_CAP | 1024, WING_CAP | 4096, 0]) {
    view[31] = flags
    environment(instance, view, {}, 0, 0)
    assert.equal(sample()[14], 0)
  }
})
