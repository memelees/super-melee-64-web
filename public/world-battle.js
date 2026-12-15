// Free Roam and Battle Royale share a single 60 Hz Melee scene in the
// leader's worker. Only the map, round and room rules live outside Melee.
import { characterId, forms, pad } from './native-battle.js'
import { readCompanion } from './companion.js'
import { readItems, visuals } from './items.js'
import { DT, WORLD_CAPACITY } from './sim.js'

const stride = 32
const neutral = { x: 0, z: 0 }
const selected = (p) => characterId(p.fighter === 'Sk' ? 'Zd' : p.fighter)
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))

// The model uses the exact animation and frame. These categories are
// only for existing sound, hit feedback and HUD cues.
function pose(p) {
  const m = p.motion
  if (p.shield) return 'shield'
  if (m >= 212 && m <= 218) return 'grab'
  if (m >= 219 && m <= 222) return 'throw'
  if (m >= 223 && m <= 232) return 'held'
  if (m >= 233 && m <= 236) return 'dodge'
  if (m >= 75 && m <= 91) return 'hit'
  if (m >= 341) return 'special'
  if (m >= 92 && m <= 93) return 'idle'
  if ((m >= 44 && m <= 74) || (m >= 94 && m <= 173)) return 'attack'
  if (!p.grounded) return p.vy > 0 ? 'jump' : 'fall'
  return m >= 15 && m <= 23 ? 'run' : 'idle'
}

function writePad(heap, i, p, input, terrain, reset) {
  const yaw = input.cameraYaw || 0
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  const water = terrain.water(p.x, p.z)
  heap[i] = p.alive ? (reset ? 2 : 1) : 0
  heap[i + 1] = selected(p)
  heap[i + 2] = +p.bot
  heap[i + 3] = pad({ ...input, mag: Math.hypot(input.x, input.z) })
  heap[i + 4] = input.x * c - input.z * s
  heap[i + 5] = -input.x * s - input.z * c
  heap[i + 6] = yaw
  heap[i + 7] = p.x * 10
  heap[i + 8] = p.y * 10
  heap[i + 9] = p.z * 10
  heap[i + 11] = p.yaw
  heap[i + 12] = p.damage
  heap[i + 13] = +(p.invuln > 0)
  heap[i + 14] = +Number.isFinite(water)
  heap[i + 15] = Number.isFinite(water) ? water * 10 : 0
  heap[i + 17] = +!!p.ceiling
}

function readPlayer(game, m, p, heap, i, slots, emit) {
  if (!heap[i]) throw Error('Missing native fighter in slot ' + p.slot)
  const prev = { x: p.x, y: p.y, z: p.z, grounded: p.grounded }
  p.nativeKind = heap[i + 1]
  p.fighter = forms[p.nativeKind] || p.fighter
  p.motion = heap[i + 2]
  p.animation = heap[i + 3]
  p.frame = clamp(heap[i + 4], 0, 16000)
  p.x = heap[i + 5] * 0.1
  p.y = heap[i + 6] * 0.1
  p.z = heap[i + 7] * 0.1
  p.yaw = heap[i + 8]
  p.grounded = !!heap[i + 9]
  p.vx = (p.x - prev.x) / DT
  p.vy = (p.y - prev.y) / DT
  p.vz = (p.z - prev.z) / DT
  // Melee keeps the feet a tiny distance above the support plane.
  // Ignore that offset when testing contact with a level triangle.
  if (p.grounded && Math.abs(p.vy) < 0.01) p.vy = 0
  p.shield = !!heap[i + 11]
  p.heldItem = heap[i + 13]
  p.capFlags = heap[i + 14]
  p.itemScale = clamp(heap[i + 15] || 1, 0.35, 3)
  p.invuln = Math.max(0, p.invuln - DT)
  readCompanion(game, p, p.slot)
  const rising = p.vy > 0
  m.terrain.move(p, prev, true)
  p.ceiling = rising && p.vy === 0 && !p.grounded
  p.swimming = p.y <= m.terrain.water(p.x, p.z) - 0.3 && !(p.capFlags & 1)
  const damage = clamp(heap[i + 10], 0, 999)
  if (damage > p.damage) {
    const attacker = slots[heap[i + 12]]
    const id = attacker && attacker !== p ? attacker.id : 0
    if (id) m.lastHits.set(p.id, { id, tick: m.tick })
    emit(m, 'hit', p, { id, target: p.id, damage: damage - p.damage })
  }
  p.damage = damage
  const action = pose(p)
  if (action !== p.pose && ['attack', 'special', 'jump', 'grab', 'throw', 'shield', 'dodge'].includes(action))
    emit(m, action, p)
  p.pose = action
  p.time = p.frame * DT
}

// Drop beside a living fighter on reachable floor. A shuffled bag covers
// every common item. The engine owns collection, use, throws and expiry.
function schedule(game, m, bag, first) {
  const living = m.players.filter(
    (p) =>
      p.alive &&
      p.grounded &&
      (m.mode !== 'royale' || Math.hypot(p.x - m.center.x, p.z - m.center.z) < m.radius),
  )
  if (!living.length) return
  const drops = (m.items || []).filter((e) => e.itemKind < 35)
  const cap = Math.min(living.length + 4, 28)
  const targets = first ? living.filter((p) => !p.bot) : []
  if (!targets.length) targets.push(living[Math.floor(Math.random() * living.length)])
  for (const p of targets) {
    if (drops.length >= cap) break
    const x = p.x + Math.sin(p.yaw) * 1.2
    const z = p.z + Math.cos(p.yaw) * 1.2
    const y = m.terrain.floor(x, p.y + 0.6, z)
    if (!Number.isFinite(y) || Math.abs(y - p.y) > 1.5 || y < m.terrain.water(x, z)) continue
    if (drops.some((d) => Math.hypot(d.x - x, d.y - y, d.z - z) < 1.3)) continue
    if (!bag.length) {
      for (let i = 0; i < 35; i++) bag.push(i)
      for (let i = bag.length - 1; i > 0; --i) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[bag[i], bag[j]] = [bag[j], bag[i]]
      }
    }
    const kind = first ? [12, 16, 11, 21][p.slot % 4] : bag.pop()
    if (game._worldDrop(kind, x * 10, y * 10 + 12, z * 10)) drops.push({ x, y, z })
  }
}

export function createNativeMatch(battle, m, previous) {
  let game,
    base,
    round,
    elapsed,
    recoveredAt = -Infinity
  const owners = [],
    slots = [],
    bag = [],
    articles = {}
  function start() {
    game = null
    game = battle('world')
    if (!game?._worldInit || m.players.length !== WORLD_CAPACITY) throw Error('Invalid native world')
    round = m.round
    elapsed = 0
    owners.length = bag.length = 0
    base = game._worldBuffer() >>> 2
    for (const p of m.players) writePad(game.HEAPF32, base + p.slot * stride, p, neutral, m.terrain, true)
    game.worldFloor = (x, y, z) => {
      const h = m.terrain.floor(x * 0.1, y * 0.1 + 0.48, z * 0.1)
      return Number.isFinite(h) ? 10 * h : -1600
    }
    if (!game._worldInit()) throw Error('Native world initialization failed')
    if (previous) {
      // Rebuild common items from their last public poses after migration.
      // Projectiles depend on native action state and expire with the host.
      for (const e of previous.items || []) {
        if (e.itemKind >= 35 || m.terrain.out(e)) continue
        game._worldDrop(e.itemKind, e.x * 10, e.y * 10 + 2, e.z * 10)
      }
      elapsed = 30
      previous = null
    }
  }
  start()
  return {
    step(m, inputs, emit) {
      if (m.round !== round) start()
      for (const p of m.players) {
        const slot = p.slot
        slots[slot] = p
        const reset = owners[slot] !== p.id
        game.HEAPF32[base + slot * stride + 18] = +(reset && !!owners[slot] && m.mode === 'brawl')
        owners[slot] = p.alive ? p.id : undefined
        writePad(game.HEAPF32, base + slot * stride, p, inputs.get(p.id) || neutral, m.terrain, reset)
      }
      let state
      try {
        state = game._worldStep() >>> 2
      } catch (err) {
        // A native trap invalidates that Wasm instance. The JS room still
        // holds the last completed frame. Rebuild once from that state,
        // using the same rules as a host handoff. Never loop on a bad save.
        if (
          !(err instanceof WebAssembly.RuntimeError || err?.name === 'ExitStatus') ||
          m.tick - recoveredAt < 600
        )
          throw err
        console.warn('Restoring native match after a fighter engine fault', err)
        recoveredAt = m.tick
        previous = { items: m.items }
        start()
        return
      }
      if (!state) throw Error('Native scene ended')
      for (const p of m.players) {
        if (!p.alive) continue
        readPlayer(game, m, p, game.HEAPF32, state + p.slot * stride, slots, emit)
      }
      if (++elapsed === 3 || elapsed % 90 === 0) schedule(game, m, bag, elapsed === 3)
      readItems(game, articles, 0, 0, 0, 0, visuals, true)
      m.items = articles.nativeEffects
    },
  }
}
