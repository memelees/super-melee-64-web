// CoopDX owns the course and human players. Each browser runs one Melee
// scene for the local fighter, remote human collision proxies and the rest
// of the cast. Public seat numbers stay stable when proxy indices differ.
import { EXTRA, FIGHTERS, names } from './sim.js'
import { costumes } from './costumes.js'
import { characterId, forms } from './native-battle.js'
import { itemBytes, writeItem, readItem } from './wire.js'
import { readCompanion, writeCompanion, receiveCompanion } from './companion.js'
import { readItems, visuals } from './items.js'

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const valid = (y) => Number.isFinite(y) && y > -10900 && y < 32000
// Slots 4..18 double as network proxies. Fill them last, from the back,
// so that the first human joins rarely displace any surviving CPU.
const slots = [1, 2, 3, ...Array.from({ length: 28 }, (_, i) => 31 - i)]
const row = 32
const size = 32
const budget = 3000 - 12 // PeerNetwork transport header
const hasExtra = (kind) => [4, 10, 24, 38].includes(kind)
const angle = Math.PI / 32767

// The leader sends positions, poses and both sticks at course frequency.
// Followers replay the pads in Melee, with corrections from the next pose.
// In the other direction send only newly landed hits by the local fighter.
export function encodeCrowd(players, items = []) {
  const start = 1 + size * players.length + 24 * players.filter((p) => hasExtra(p.nativeKind)).length
  const count = Math.min(items.length, Math.floor((budget - start) / itemBytes))
  const bytes = new Uint8Array(start + count * itemBytes)
  bytes[0] = players.length
  const v = new DataView(bytes.buffer)
  let i = 1
  for (const p of players) {
    bytes[i] = p.slot
    bytes[i + 1] = p.life
    v.setInt16(i + 2, Math.round(p.x))
    v.setInt16(i + 4, Math.round(p.y))
    v.setInt16(i + 6, Math.round(p.z))
    v.setUint16(i + 8, Math.round(p.damage * 32))
    v.setUint16(i + 10, p.buttons)
    v.setInt8(i + 12, Math.round(p.sx * 127))
    v.setInt8(i + 13, Math.round(p.sy * 127))
    v.setInt16(i + 14, Math.round(p.lane / angle))
    bytes[i + 16] = Math.round(p.trigger * 255)
    v.setInt8(i + 17, Math.round(p.cx * 127))
    v.setInt8(i + 18, Math.round(p.cy * 127))
    bytes[i + 19] = p.nativeKind
    v.setInt16(i + 20, Math.round(p.yaw / angle))
    v.setInt16(i + 22, p.animation)
    v.setUint16(i + 24, Math.round(clamp(p.frame, 0, 4095) * 16))
    v.setUint16(i + 26, p.motion)
    bytes[i + 28] = +p.shield | (+p.grounded << 1) | ((p.capFlags & 3) << 2)
    bytes[i + 29] = Math.round(p.itemScale * 64)
    v.setInt16(i + 30, p.heldItem)
    i += size
    if (hasExtra(p.nativeKind)) {
      writeCompanion(v, i, p)
      i += 24
    }
  }
  for (let n = 0; n < count; n++) writeItem(v, i + n * itemBytes, items[n])
  return bytes
}

export function decodeCrowd(bytes) {
  if (!bytes[0] || bytes[0] > 31 || bytes.length > budget) return
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let seen = 0
  const players = []
  let i = 1
  while (players.length < bytes[0]) {
    if (i + size > bytes.length) return
    const slot = bytes[i],
      nativeKind = bytes[i + 19]
    if (!slot || slot > 31 || seen & (1 << slot) || !forms[nativeKind]) return
    seen |= 1 << slot
    const p = {
      slot,
      life: bytes[i + 1],
      x: v.getInt16(i + 2),
      y: v.getInt16(i + 4),
      z: v.getInt16(i + 6),
      damage: v.getUint16(i + 8) / 32,
      buttons: v.getUint16(i + 10) & 4095,
      sx: clamp(v.getInt8(i + 12) / 127, -1, 1),
      sy: clamp(v.getInt8(i + 13) / 127, -1, 1),
      lane: v.getInt16(i + 14) * angle,
      trigger: bytes[i + 16] / 255,
      cx: clamp(v.getInt8(i + 17) / 127, -1, 1),
      cy: clamp(v.getInt8(i + 18) / 127, -1, 1),
      nativeKind,
      yaw: v.getInt16(i + 20) * angle,
      animation: v.getInt16(i + 22),
      frame: v.getUint16(i + 24) / 16,
      motion: v.getUint16(i + 26),
      shield: !!(bytes[i + 28] & 1),
      grounded: !!(bytes[i + 28] & 2),
      capFlags: (bytes[i + 28] >> 2) & 3,
      itemScale: clamp(bytes[i + 29] / 64, 0.35, 3),
      heldItem: v.getInt16(i + 30),
    }
    if (
      !valid(p.y) ||
      p.damage > 999 ||
      p.animation < -1 ||
      p.animation > 1023 ||
      p.motion > 1023 ||
      p.heldItem < -1 ||
      p.heldItem > 511
    )
      return
    i += size
    if (hasExtra(nativeKind)) {
      if (i + 24 > bytes.length) return
      p.kind = nativeKind
      receiveCompanion(v, i, p)
      i += 24
    }
    players.push(p)
  }
  if ((bytes.length - i) % itemBytes) return
  const items = []
  try {
    for (; i < bytes.length; i += itemBytes) items.push(readItem(v, i))
  } catch {
    return
  }
  return { players, items }
}

function roster(slot, key, expanded) {
  const fighters = expanded ? [...FIGHTERS, ...EXTRA] : FIGHTERS
  const n = slot - 1 + (key % fighters.length)
  const choice = fighters[(n * 7) % fighters.length]
  const costume = (key + slot * 3 + Math.floor(n / fighters.length)) % costumes(choice, expanded).length
  return { slot, name: names[slot], choice, costume, alive: true, life: 0 }
}

// Probe the live course rather than using a table of spawn points for
// particular paintings. Prefer spread-out groups on walkable heights.
// A tight room can have less space than an outdoor stage.
function spawn(p, m, players) {
  let best,
    score = -Infinity
  // Let nearby opponents find a sparring partner before a newly joined
  // player has even taken a step. Keep the immediate entry path clear.
  const near = p.slot <= 4
  const mate = !(p.slot % 2) && players[p.slot - 2]
  for (let j = 0; j < 40; j++) {
    const a = m.yaw + (near ? (p.slot < 3 ? 0.85 : -0.85) : p.slot * 2.4) + j * 1.41 + p.life * 0.53
    const r = (near ? 1340 : 1770 + ((p.slot * 593 + j * 187) % 3700)) * (j < 20 ? 1 : j < 32 ? 0.55 : 0.26)
    const pair = j < 9 && mate && !p.life
    const x = pair ? mate.x + Math.sin(a) * 490 : m.x + Math.sin(a) * r,
      z = pair ? mate.z + Math.cos(a) * 490 : m.z + Math.cos(a) * r
    const y = m.floorAt(x, m.y + Math.min(1500, r * 0.48), z)
    if (!valid(y) || Math.abs(y - m.y) > Math.max(700, r * 0.7)) continue
    const point = { x, y, z }
    let clearance = distance(m, point) - 840
    for (const q of players)
      if (q !== p && Math.abs(q.y - y) < 200) clearance = Math.min(clearance, distance(point, q))
    if (clearance > score) {
      score = clearance
      best = point
    }
    if (score > 390) break
  }
  if (!best) best = { x: m.x, y: m.y + 260, z: m.z }
  Object.assign(p, best, {
    life: (p.life + 1) & 255,
    reset: true,
    guard: 45,
    damage: 0,
    yaw: Math.atan2(m.x - best.x, m.z - best.z),
    fighter: p.choice,
    buttons: 0,
    sx: 0,
    sy: 0,
    lane: 0,
    trigger: 0,
    cx: 0,
    cy: 0,
  })
}

function move(p, heap, i, m) {
  const x = heap[i + 5] * 10,
    y = heap[i + 6] * 10,
    z = heap[i + 7] * 10
  if (!valid(y) || !Number.isFinite(x + z) || Math.max(Math.abs(x), Math.abs(z)) >= 32000) return false
  const rise = y - p.y
  p.ceiling = rise > 5 && m.blocked?.(p.x, p.y + 125, p.z, x, y + 125, z)
  if (!m.blocked?.(p.x, p.y + 75, p.z, x, p.y + 75, z)) {
    p.x = x
    p.z = z
  }
  if (!p.ceiling) p.y = y
  // A fast launch can cross an entire floor during one native tick.
  // Sweep down from the previous feet to keep the body above that floor.
  p.floorY = m.floorAt(p.x, p.y + 45 + clamp(-rise, 0, 230), p.z)
  if (valid(p.floorY) && p.y < p.floorY && p.floorY <= p.y + Math.max(0, -rise) + 12) p.y = p.floorY
  return valid(p.floorY) || p.y > m.y - 2200
}

export function campaignCrowd(expanded) {
  let key, game, net, role, group, latest, floor, lastTick, synced, arrival
  const players = [],
    hits = new Map(),
    byIndex = new Map(),
    articles = {}
  const crowd = { players, items: [] }

  function clear() {
    players.length = 0
    byIndex.clear()
    hits.clear()
    arrival = 360
    latest = synced = null
    crowd.items = []
  }
  function received(bytes, hit) {
    const records = decodeCrowd(bytes)
    if (!records) return
    if (hit) {
      for (const r of records.players) {
        const p = players[r.slot - 1]
        if (
          !p ||
          p.life !== r.life ||
          r.damage <= p.damage ||
          r.damage > p.damage + 100 ||
          distance(p, r) > 950 ||
          Math.abs(p.y - r.y) > 950
        )
          continue
        p.damage = r.damage
        p.x = r.x
        p.y = r.y
        p.z = r.z
      }
    } else latest = records
  }

  function course(view, network) {
    if (net !== network) {
      if (net) net.onCrowd = null
      net = network
      if (net) net.onCrowd = received
    }
    const place = (view[11] << 16) | (view[12] << 8) | view[27]
    role = net?.course?.(place, expanded) || { leader: true, count: 1, expanded }
    if (key !== place || group !== role.expanded || view[18] < lastTick) {
      clear()
      group = role.expanded
      key = place
    }
    lastTick = view[18]
    crowd.leader = role.leader
    crowd.area = place
    crowd.humans = role.count
  }

  function attach(scene) {
    game = scene
    byIndex.clear()
    for (const p of players) p.reset = true
    game.crowd = { before, after }
    game.worldFloor = (x, y, z) => {
      const h = floor?.(x * 10, y * 10 + 46, z * 10)
      return valid(h) ? h * 0.1 : -1600
    }
  }

  function before(m, view, sub, dx, dy, dz, controls = {}) {
    floor = m.floorAt
    game._campaignOrigin(m.x * 0.1 + dx, m.y * 0.1 + dy, m.z * 0.1 + dz)
    const mask = game._campaignSlots() >>> 0
    const seats = slots.filter((n) => mask & (1 << n))
    const count = Math.min(seats.length, 32 - role.count)
    if (players.length > count) players.length = count
    while (players.length < count) {
      const p = roster(players.length + 1, key, group)
      spawn(p, m, players)
      players.push(p)
    }
    if (!sub) {
      if (role.leader) latest = synced = null
      if (latest) {
        synced = latest
        latest = null
        for (const r of synced.players) {
          const p = players[r.slot - 1]
          if (!p) continue
          if (p.life !== r.life) p.reset = true
          Object.assign(p, r)
          p.fighter = forms[r.nativeKind]
        }
      }
    }
    const base = game._worldBuffer() >>> 2
    const heap = game.HEAPF32
    // Give a player time to find their bearings after a warp. Taking
    // control ends the brief grace period, as does joining a human duel.
    if (
      controls.mag > 0.2 ||
      controls.attack ||
      controls.special ||
      controls.grab ||
      controls.jump ||
      role.count > 1
    )
      arrival = 0
    heap[base + 13] = +(arrival > 0)
    if (arrival > 0) arrival--
    heap.fill(0, base + row, base + row * 32)
    byIndex.clear()
    for (const p of players) {
      const slot = seats[p.slot - 1]
      const change = p.index !== slot
      byIndex.set(slot, p)
      p.index = slot
      const i = base + slot * row
      heap.set(
        [
          p.reset || change ? 2 : 1,
          characterId(p.choice),
          +role.leader,
          p.buttons,
          p.sx,
          p.sy,
          p.lane,
          p.x * 0.1,
          p.y * 0.1,
          p.z * 0.1,
          0,
          p.yaw,
          p.damage,
          +(p.guard > 0),
          +(view[32] > -10000 && distance(m, p) < 950),
          view[32] * 0.1,
          0,
          +!!p.ceiling,
          +change,
          0,
          p.trigger,
          p.cx,
          p.cy,
        ],
        i,
      )
      p.reset = false
      if (p.guard > 0) p.guard--
    }
  }

  function after(m, sub) {
    const state = game._campaignState() >>> 2
    const heap = game.HEAPF32
    for (const p of players) {
      const i = state + p.index * row
      if (!heap[i] || !move(p, heap, i, m)) {
        spawn(p, m, players)
        continue
      }
      p.nativeKind = heap[i + 1]
      p.fighter = forms[p.nativeKind] || p.choice
      p.motion = heap[i + 2]
      p.animation = heap[i + 3]
      p.frame = clamp(heap[i + 4], 0, 16000)
      p.yaw = heap[i + 8]
      p.grounded = !!heap[i + 9]
      const damage = clamp(heap[i + 10], 0, 999)
      if (!role.leader && damage > p.damage && !heap[i + 12]) hits.set(p.slot, p)
      p.damage = damage
      p.shield = !!heap[i + 11]
      p.heldItem = heap[i + 13]
      p.capFlags = heap[i + 14]
      p.itemScale = clamp(heap[i + 15] || 1, 0.35, 3)
      if (role.leader) {
        p.buttons = heap[i + 16] | (sub ? p.buttons : 0)
        p.sx = heap[i + 17]
        p.sy = heap[i + 18]
        p.lane = heap[i + 19]
        p.trigger = heap[i + 20]
        p.cx = heap[i + 21]
        p.cy = heap[i + 22]
      }
      if (sub) readCompanion(game, p, p.index)
    }
    if (!sub) return
    if (role.leader || !synced) {
      readItems(game, articles, 0, 0, 0, 0, visuals, true, true)
      crowd.items = (articles.nativeEffects || []).map((e) => ({ ...e, owner: byIndex.get(e.owner)?.slot }))
      if (role.leader && role.count > 1) net.share(encodeCrowd(players, crowd.items))
    } else {
      if (hits.size) net.share(encodeCrowd([...hits.values()]))
      // Keep the leader's exact pose between updates. Only the local
      // fighter needs the predicted collision result on a follower.
      for (const r of synced.players) {
        const p = players[r.slot - 1]
        if (p && !hits.has(p.slot)) Object.assign(p, r, { fighter: forms[r.nativeKind] })
      }
      crowd.items = synced.items
    }
    hits.clear()
  }
  return {
    crowd,
    course,
    attach,
    dispose() {
      if (net) net.onCrowd = null
      clear()
    },
  }
}
