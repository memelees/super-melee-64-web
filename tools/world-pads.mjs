// Optional native check with a local disc and the unminified WebAssembly build.
// MELEE_BUILD=/path/to/build MELEE_ISO=/path/to/melee.iso node tools/world-pads.mjs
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

const count = 32
const stride = 32
const base = game._worldBuffer() / 4
const slots = Array.from({ length: count }, (_, i) => i)
function spawn(i, fighter, cpu = false) {
  const row = new Float32Array(stride)
  row[0] = 2
  row[1] = characterId(fighter)
  row[2] = +cpu
  row[6] = ((i % 4) * Math.PI) / 2
  row[7] = ((i % 8) - 3.5) * 64
  row[9] = ((i >> 3) - 1.5) * 64
  return row
}
const input = slots.map((i) => spawn(i, i % 2 ? 'Fx' : 'Mr'))

function prepare() {
  for (const i of slots) game.HEAPF32.set(input[i], base + stride * i)
}
function step() {
  prepare()
  const p = game._worldStep() / 4
  assert(p, 'Native tick failed')
  return slots.map((i) => {
    const off = p + stride * i
    const row = game.HEAPF32.slice(off, off + stride)
    assert.equal(row[0], 1, 'Inactive fighter in slot ' + i)
    assert(row.every(Number.isFinite), 'Non-finite output in slot ' + i)
    assert.equal(row[17], input[i][2], 'Wrong controller in slot ' + i)
    if (row[17]) assert.equal(row[16], 9, 'Wrong CPU level in slot ' + i)
    input[i][0] = 1
    input[i].set(row.subarray(5, 8), 7)
    input[i][11] = row[8]
    input[i][12] = row[10]
    return row
  })
}

prepare()
assert(game._worldInit(), 'Native world did not start')
let state = step()
for (let t = 0; t < 20; t++) state = step()
const before = state
// Hold right in alternating rows and forward in the others. Each player
// gets a camera rotation, so one shared controller or yaw cannot pass.
for (const i of slots) input[i][i & 8 ? 4 : 5] = 1
for (let t = 0; t < 10; t++) state = step()
for (const i of slots) {
  const yaw = input[i][6]
  const dx = state[i][5] - before[i][5]
  const dz = state[i][7] - before[i][7]
  const along = i & 8 ? dx * Math.cos(yaw) - dz * Math.sin(yaw) : -dx * Math.sin(yaw) - dz * Math.cos(yaw)
  assert(along > 2, 'No movement in controller direction for slot ' + i + ', delta ' + [dx, dz])
}

// Hand 31 occupied slots to level-9 AI. Keep the highest port human
// to test button edges while the native CPU scheduler is running.
for (const i of slots) {
  input[i][2] = +(i !== 31)
  input[i][4] = input[i][5] = 0
}
for (let t = 0; t < 15; t++) state = step()
const floor = state[31][6]
input[31][3] = 0x400
for (let t = 0; t < 10; t++) state = step()
assert(state[31][6] > floor + 2, 'Slot 31 did not jump')
input[31][3] = 0
let combat = false
for (let t = 0; t < 150; t++) {
  state = step()
  if (state.some((p) => p[17] && p[10] > 0)) combat = true
}
assert(combat, 'Native CPUs failed to damage each other')
input[22][2] = 0
input[31][2] = 1
step()
console.log('32 native controllers, level-9 CPU combat and live handoffs passed')

if (expanded) {
  // Replace an expansion fighter and a retail fighter while Wolf's
  // projectile is live. Both removals trigger its reference cleanup.
  for (const i of slots) {
    input[i] = spawn(i, i === 0 ? 'Wf' : i === 30 ? 'Sn' : 'Fx')
    input[i][11] = Math.PI
  }
  for (let t = 0; t < 64; t++) {
    input[0][3] = t === 20 ? 0x200 : 0
    if (t === 35 || t === 36) {
      const slot = t === 35 ? 30 : 31
      input[slot][0] = 2
      input[slot][1] = characterId('Mr')
    }
    state = step()
    if (t === 35 || t === 36) assert.equal(state[0][2], 341, 'Wolf must still be firing')
  }
  assert.equal(state[30][1], 0)
  assert.equal(state[31][1], 0)
  console.log('Character replacement with a live Akaneia projectile passed')

  // Diddy's side special writes the opponent's jump counter on release.
  // Exercise the borrowed retail fighter as well as an Akaneia opponent.
  for (const i of slots) {
    const victim = i % 2
    input[i] = spawn(i, victim ? (i < 16 ? 'Fx' : 'Sn') : 'Dd')
    input[i][6] = 0
    input[i][7] = ((i >> 1) % 4 - 1.5) * 135 + victim * 10
    input[i][9] = ((i >> 3) - 1.5) * 150
    input[i][11] = victim ? -Math.PI / 2 : Math.PI / 2
  }
  for (let t = 0; t < 110; t++) {
    for (let i = 0; i < count; i += 2) {
      input[i][3] = t === 20 ? 0x200 : t === 44 ? 0x100 : 0
      input[i][4] = +(t >= 19 && t < 58)
    }
    state = step()
    if (t === 44) assert.equal(state[0][2], 353, 'Diddy did not capture his opponent')
  }
  for (let i = 1; i < count; i += 2) {
    assert(state[i][10] > 0, 'No throw damage for slot ' + i)
    assert.equal(state[i][12], i - 1, 'Wrong Diddy credited for the throw')
  }
  console.log('Diddy side-special throws against retail and Akaneia fighters passed')
}

// Confirm that two high slots perform a real pummel and up throw while
// their neighbor swims with independent vertical modifiers.
for (const i of slots) {
  input[i] = spawn(i, i % 2 ? 'Fx' : 'Mr')
  input[i][9] -= 300
}
input[30].set([0, 0, 70, 0, Math.PI / 2], 7)
input[31].set([11, 0, 70, 0, -Math.PI / 2], 7)
input[29].set([1, 70], 14)
for (let t = 0; t < 145; t++) {
  input[30][3] = t === 14 ? 0x10 : t === 40 ? 0x100 : t > 82 && t < 96 ? 8 : 0
  input[29][3] = t < 70 ? 8 : 0x40
  state = step()
  if (t === 60) {
    assert.equal(state[30][2], 217, 'Expected CatchAttack')
    assert.equal(state[31][10], 3)
    assert(state[29][6] > 35)
  }
  if (t === 88) assert.equal(state[30][2], 221, 'Expected ThrowHi')
  if (t === 104) {
    assert.equal(state[31][10], 11)
    assert.equal(state[31][12], 30)
    assert(state[31][6] > 10)
  }
}
assert(state[29][6] < 10, 'Dive failed')
console.log('High-slot native pummel, up throw and swimming passed')

// The Ice Climbers require two native camera subjects per slot, plus
// subjects for items. Diddy and Tails register extra native CPU callbacks.
for (const id of expanded ? ['Pp', 'Dd', 'Ts'] : ['Pp']) {
  for (const i of slots) input[i] = spawn(i, id, i !== 0)
  step()
  if (id === 'Pp') {
    for (let j = 0; j < 16; j++) assert(game._worldDrop(12, j * 10, 30, 0))
  }
  for (let t = 0; t < 8; t++) step()
  console.log('32 copies of ' + id + ' passed')
}
