// MELEE_BUILD=/path/to/build MELEE_ISO=/path/to/melee.iso node tools/wing-pads.mjs
// Set AKANEIA_ISO instead of MELEE_ISO for the extra fighters.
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
const source = mount(disc.cache, expanded)

// Start a fresh native scene for each case. The course supplies the cap
// lifetime, rider state and terrain. No direct writes to fighter state.
async function flight(id, { taps, dive, action, expiry = Infinity, flags = 0, launch, burn } = {}) {
  const game = await create({
    ...source,
    worldFloor: () => 0,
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
  const character = characterId(id)
  assert(game._campaignInit(character, 0))
  const input = game._battleBuffer() >>> 2
  const env = game._battleEnvironment() >>> 2
  const pos = [0, 0, 0]
  const trace = []
  let grounded = 1
  let percent = 0
  for (let t = 0; t < 250; t++) {
    const heap = game.HEAPF32
    const jump = taps ? taps.includes(t) : t >= 18 && (dive || t < 168)
    const down = dive && t >= 168
    const pad = (jump ? 0x400 : 0) | (down ? 0x40 : 0) | (t === 60 ? action : 0)
    const height = Math.min(240, Math.max(0, pos[1]))
    heap.set([+!t, character, 0, pad, +(t > 20), 0, 1, 0, height, grounded, 0, 0, percent, t % 2, 0, 0], input)
    heap.fill(0, env, env + 16)
    heap[env] = flags
    if (flags & 512) heap[env + 1] = 120 - pos[1]
    if (down) heap[env + 2] = 0x20000
    if (burn && t === 60) heap[env + 3] = 1
    if (launch && t === 18) heap.set([2, 2, 3, 0], env + 7)
    heap[env + 14] = +(t < expiry)
    game._campaignOrigin(...pos)
    game._battleStep(input * 4)
    const a = game.HEAPF32.slice(input, input + 32)
    assert.equal(a[16], 1)
    assert(a.every(Number.isFinite))
    for (let i = 0; i < 3; i++) pos[i] += a[21 + i]
    grounded = a[25]
    percent = a[28]
    const nana = id === 'Pp' ? game._battleCompanion(0) >>> 2 : 0
    trace.push({
      motion: a[18],
      frame: a[20],
      height: pos[1],
      speed: 20 * Math.hypot(a[21], a[23]),
      rise: 20 * a[22],
      percent,
      partner: nana ? game.HEAPF32[nana + 3] : 0,
    })
  }
  return trace
}

const fighters = ['Mr', 'Fx', 'Kb', 'Pr', 'Ys', 'Pp', 'Ns']
if (expanded) fighters.push('Sn', 'Lc')
for (const id of fighters) {
  const rows = await flight(id)
  const ascent = rows.slice(80, 166)
  const speed = ascent.reduce((sum, f) => sum + f.speed, 0) / ascent.length
  assert(speed >= 45 && speed <= 60, id + ' flight speed ' + speed)
  assert(rows[165].height > 75, id + ' failed to sustain flight')
  assert(rows.slice(223, 238).every((f) => Math.abs(f.rise + 10) < 0.02), id + ' glide')
  if (id === 'Pp')
    assert(ascent.every((f) => Math.abs(f.partner) < 20), 'Nana fell behind the leader')
  if (id === 'Kb' || id === 'Pr')
    assert(rows.some((f) => f.motion === 345), id + ' did not use the native fifth jump')
}

const taps = [18, 32, 43, 68, 95, 122, 145]
for (const id of ['Mr', 'Kb', 'Pr', 'Ys']) {
  const rows = await flight(id, { taps })
  for (const t of taps.slice(1)) {
    const f = rows[t]
    assert((f.motion === 27 || f.motion >= 341) && f.frame < 2, id + ' missed jump at ' + t)
  }
}
const diving = await flight('Kb', { dive: true })
assert(diving.slice(171, 195).every((f) => f.rise < -40), 'Dive was interrupted by another flap')
const expired = await flight('Mr', { expiry: 105 })
assert(expired[150].rise < -25 && expired[220].height < 1, 'Cap expiration did not restore gravity')
const attacking = await flight('Mr', { action: 0x100 })
assert(attacking[65].motion >= 65 && attacking[65].motion <= 69, 'Expected aerial attack')
const dodging = await flight('Mr', { action: 0x20 })
assert.equal(dodging[75].motion, 236, 'Expected air dodge')
assert.equal(dodging[120].motion, 35, 'Expected helpless fall')
const burned = await flight('Mr', { burn: true })
assert(burned[65].percent > 0 && burned[65].motion >= 75 && burned[65].motion <= 91, 'Expected lava hitstun')

// A stale cap sample cannot take control away from swimming, a shell, or
// the launch arc. Compare each native tick with the same controls uncapped.
for (const scenario of [{ flags: 512 }, { flags: 1024 }, { launch: true }]) {
  const capped = await flight('Mr', scenario)
  const plain = await flight('Mr', { ...scenario, expiry: 0 })
  const end = scenario.launch ? 48 : 120
  assert.deepEqual(capped.slice(0, end), plain.slice(0, end))
}
console.log('Wing Cap flight, air jumps, partner, dive, combat, launch, water and expiry checks passed.')
