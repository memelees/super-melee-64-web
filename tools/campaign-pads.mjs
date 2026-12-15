// Optional native check with a local disc and the unminified WebAssembly build.
// MELEE_BUILD=/path/to/build MELEE_ISO=/path/to/melee.iso node tools/campaign-pads.mjs
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readDisc } from '../public/import.js'
import { characterId } from '../public/native-battle.js'
import { cacheBattle, mount } from '../public/native-runtime.js'

const { MELEE_BUILD, MELEE_ISO, AKANEIA_ISO } = process.env
assert(MELEE_BUILD && (MELEE_ISO || AKANEIA_ISO), 'Set MELEE_BUILD and MELEE_ISO or AKANEIA_ISO')
const { default: create } = await import(pathToFileURL(resolve(MELEE_BUILD, 'battle.js')))
const disc = await readDisc(await openAsBlob(MELEE_ISO || AKANEIA_ISO))
await cacheBattle(disc)
const expanded = disc.cache.has('MxDt.dat')
const game = await create({
  ...mount(disc.cache, expanded),
  print() {},
  printErr(line) {
    if (/panic|error|fail|abort/i.test(line)) console.error(line)
  },
})
if (expanded) {
  game.FS.mkdir('/aka')
  for (const name of ['MxDt', 'PlWf', 'PlDd', 'PlLz', 'PlLc', 'PlSn', 'PlDe', 'PlTs'])
    game.FS.writeFile('/aka/' + name + '.dat', disc.cache.get(name + '.dat'))
}

// A course at a nonzero height with one local player. A guest takes over
// partway through combat and frees their native proxy a few frames later.
const stride = 32
const pads = game._worldBuffer() >>> 2
const local = game._battleBuffer() >>> 2
const origin = [224, 70, -512]
game.worldFloor = () => 70
assert(game._campaignInit(characterId('Mr'), 0))
const state = game._campaignState() >>> 2
assert.equal(game._campaignSlots() >>> 0, 0xfffffffe)
let grounded = true,
  damage = 0,
  moving = false
for (let t = 0; t < 320; t++) {
  const mask = game._campaignSlots() >>> 0
  const input = game.HEAPF32
  for (let slot = 1; slot < 32; slot++) {
    const i = pads + slot * stride
    if (!(mask & (1 << slot)) || input[i]) continue
    const x = slot === 1 ? 10 : ((slot % 8) - 3) * 34
    const z = slot === 1 ? 0 : 80 + (slot >> 3) * 34
    input.set(
      [
        2,
        characterId(slot % 2 ? 'Fx' : 'Mr'),
        1,
        0,
        0,
        0,
        0,
        origin[0] + x,
        origin[1],
        origin[2] + z,
        70,
        -Math.PI / 2,
      ],
      i,
    )
  }
  input[pads + 13] = +(t < 75)
  input.set(
    [
      +(t === 0),
      characterId('Mr'),
      0,
      t % 22 === 13 ? 0x100 : 0,
      0,
      0,
      1,
      0,
      Math.max(0, origin[1] - 70),
      +grounded,
      0,
      0,
      damage,
      t % 2,
      0,
      0,
    ],
    local,
  )
  game._campaignOrigin(...origin)
  game._battleStep(local * 4)
  const heap = game.HEAPF32
  assert.equal(heap[local + 16], 1)
  grounded = !!heap[local + 25]
  damage = heap[local + 28]
  if (t < 75) assert.equal(damage, 0)
  for (let axis = 0; axis < 3; axis++) {
    origin[axis] += heap[local + 21 + axis]
    assert(Math.abs(heap[state + 5 + axis] - origin[axis]) < 0.001)
  }
  for (let slot = 1; slot < 32; slot++) {
    const i = pads + slot * stride,
      j = state + slot * stride
    if (!(mask & (1 << slot))) continue
    assert.equal(heap[j], 1)
    assert(heap.subarray(j, j + 23).every(Number.isFinite))
    heap[i] = 1
    heap.set(heap.subarray(j + 5, j + 8), i + 7)
    heap[i + 11] = heap[j + 8]
    heap[i + 12] = heap[j + 10]
    moving ||= !!(heap[j + 16] || heap[j + 17] || heap[j + 18])
  }
  if (t === 50) assert(game._worldDrop(12, origin[0] + 20, 90, origin[2]))
  if (t === 51) assert(heap[game._campaignItems() >>> 2] > 0)
  if (t === 100) {
    heap.set([2, 1, 14, 0, 0, 0, 1, 40, 0, 0, 0, 0, 0], game._battleNet() >>> 2)
    assert.equal(game._battleSync(1, 1, 0, 0), 0)
    assert(!(game._campaignSlots() & 16))
  }
  if (t === 107) {
    assert.equal(game._battleSync(2, 1, 0, 0), 0)
    assert(game._campaignSlots() & 16)
    heap[pads + 4 * stride] = 0
  }
}
assert(moving)
assert(damage > 0)
console.log('Campaign CPU combat, arrival protection, items and multiplayer seat replacement passed.')
