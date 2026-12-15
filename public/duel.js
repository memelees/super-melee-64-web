// Each machine owns its fighter. Peers publish attacks and animation, never
// commands to overwrite another actor's percentage, position or velocity.
import { courseItems, dropEffect } from './items.js'
import { packetSize, extend, readExtension, nativeNetwork } from './native-network.js'
import { POSE as P, renderPose } from './moves.js'

const SHOT = 1,
  TRAVEL = 4,
  GRAB = 16,
  GROUND = 64,
  AIR = 128
const CATCHER = 1,
  VICTIM = 2,
  RELEASE = 3
const HIT = 1,
  BLOCK = 2,
  ABSORB = 3,
  REFLECT = 4,
  COUNTER = 5
const effects = [
  'laser',
  'fire',
  'electric',
  'ice',
  'shadow',
  'star',
  'bomb',
  'arrow',
  'boomerang',
  'turnip',
  'needle',
  'missile',
  'charge',
  'wind',
  'spark',
  'reflect',
  'sword',
]
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const direction = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
const sane = (x) => Number.isFinite(x) && Math.abs(x) < 32768
const validSlot = (s) => Number.isInteger(s) && s >= 0 && s < 16
const sing = (h) => h.element === 6 && h.damage === 0 && !(h.flags & GRAB)
const eggLay = (p) => p.dir === 0 && (p.pose === P.special2 || p.pose === P.airspecial2)

// 40-byte header, six 26-byte swept spheres, six 10-byte visual effects.
// Use a DataView because the player packet is packed and may be unaligned.
function writeDamage(v, offset, h) {
  v.setUint8(offset, clamp(Math.round(h.damage * 2), 0, 255))
  v.setUint8(offset + 1, h.element)
  for (const key of ['angle', 'growth', 'fixed', 'base']) v.setUint16((offset += 2), h[key], true)
}
function readDamage(v, i) {
  const damage = v.getUint8(i) / 2,
    element = v.getUint8(i + 1)
  const angle = v.getUint16(i + 2, true),
    growth = v.getUint16(i + 4, true)
  const fixed = v.getUint16(i + 6, true),
    base = v.getUint16(i + 8, true)
  if (angle > 367 || growth > 1000 || fixed > 1000 || base > 1000 || element > 31) return null
  return { damage, element, angle, growth, fixed, base }
}
// The host samples two fighter frames per packet. Collapse consecutive
// sweeps of the same hitbox when they would displace another hitbox.
function packetHits(hits, compact = false) {
  if (!compact && hits.length <= 6) return hits
  const out = []
  for (const h of hits) {
    const i = out.findIndex(
      (a) =>
        a.source === h.source &&
        a.damage === h.damage &&
        a.flags === h.flags &&
        a.radius === h.radius &&
        a.angle === h.angle &&
        Math.abs(a.bx - h.ax) < 0.001 &&
        Math.abs(a.by - h.ay) < 0.001 &&
        Math.abs(a.bz - h.az) < 0.001,
    )
    if (i >= 0) out[i] = { ...h, ax: out[i].ax, ay: out[i].ay, az: out[i].az }
    else if (out.length < 6) out.push(h)
  }
  return out
}
function encode(bytes, seq, epoch, m, hits, pair, receipts, previousShots) {
  bytes.fill(0)
  if (!m.active) return
  const v = new DataView(bytes.buffer, bytes.byteOffset, 256)
  bytes[0] = 1
  bytes[1] = m.pose
  v.setInt8(2, m.direction)
  bytes[3] = Math.round(clamp(m.shield, 0, 1) * 255)
  v.setUint16(4, Math.round(m.frame * 4), true)
  v.setUint16(6, Math.round(m.percent * 10), true)
  v.setInt16(8, Math.round((m.yaw / Math.PI) * 32768), true)
  v.setUint16(12, seq, true)
  bytes[30] = epoch
  if (pair) {
    bytes[14] = pair.role
    bytes[15] = pair.peer.id
    v.setUint16(16, pair.source, true)
    bytes[18] = pair.heldDamage
    v.setInt8(19, pair.dir)
    if (pair.data) writeDamage(v, 20, pair.data)
  } else if (Number.isInteger(m.animation) && m.animation >= 0 && m.animation < 512) {
    // This field is unused unless paired. A zero keeps older clients and
    // browser-only fighters on ordinary semantic poses.
    v.setUint16(16, m.animation + 1, true)
  }
  for (let i = 0; i < Math.min(2, receipts.length); i++) {
    const r = receipts[i],
      k = 32 + i * 4
    bytes[k] = r.peer
    bytes[k + 1] = r.kind
    v.setUint16(k + 2, r.source, true)
  }
  // A single skipped update can lose the only close-range laser hit.
  // Spare slots carry the prior tick of the same live projectile. Offset
  // 31 identifies the copies, so only a receiver with a gap can use them.
  const current = hits.length
  if (current < 6 && previousShots.length) {
    hits = hits.concat(
      previousShots.filter((h) => hits.some((now) => now.source === h.source && now.flags & SHOT)),
    )
    bytes[31] = Math.min(hits.length, 6) - current
  }
  for (const h of hits) {
    if (bytes[10] >= 6) break
    const k = 40 + 26 * bytes[10]++
    v.setUint16(k, h.source, true)
    bytes[k + 2] = h.flags | (h.ground !== false ? GROUND : 0) | (h.air !== false ? AIR : 0)
    bytes[k + 3] = clamp(Math.round(h.radius / 2), 1, 255)
    let o = k + 4
    for (const key of ['ax', 'ay', 'az', 'bx', 'by', 'bz']) {
      v.setInt16(o, Math.round(h[key]), true)
      o += 2
    }
    writeDamage(v, k + 16, h)
  }
  for (const fx of m.effects || []) {
    if (fx.itemKind != null && m.nativeScene?._battleItems) continue
    if (bytes[11] >= 6) break
    const kind = effects.indexOf(fx.kind)
    if (kind < 0) continue
    const k = 196 + 10 * bytes[11]++
    bytes[k] = kind
    bytes[k + 1] = clamp(Math.round(fx.radius), 1, 255)
    v.setInt16(k + 2, Math.round(fx.x), true)
    v.setInt16(k + 4, Math.round(fx.y), true)
    v.setInt16(k + 6, Math.round(fx.z), true)
    const { vx = 0, vy = 0, vz = 0 } = fx
    if (vx || vy || vz) {
      v.setInt8(k + 8, Math.round((127 * Math.atan2(vx, vz)) / Math.PI))
      v.setInt8(k + 9, Math.round((127 * Math.atan2(vy, Math.hypot(vx, vz))) / Math.PI))
    } else v.setInt8(k + 9, -128)
  }
}
function decode(b, x, y, z, lastSeq) {
  if (
    b[0] !== 1 ||
    b[1] < P.idle ||
    b[1] > P.airspecial3 ||
    b[10] > 6 ||
    b[31] > b[10] ||
    b[11] > 6 ||
    b[14] > RELEASE ||
    !validSlot(b[15]) ||
    ![x, y, z].every(sane)
  )
    return null
  const v = new DataView(b.buffer, b.byteOffset, 256)
  const u = (i) => v.getUint16(i, true),
    s = (i) => v.getInt16(i, true)
  const a = {
    x,
    y,
    z,
    pose: b[1],
    direction: v.getInt8(2),
    shield: b[3] / 255,
    frame: u(4) / 4,
    percent: Math.min(999, u(6) / 10),
    yaw: (s(8) * Math.PI) / 32768,
    seq: u(12),
    role: b[14],
    other: b[15],
    source: b[14] ? u(16) : 0,
    animation: !b[14] && u(16) && u(16) <= 512 ? u(16) - 1 : undefined,
    heldDamage: b[18],
    dir: v.getInt8(19),
    hits: [],
    effects: [],
    receipts: [],
  }
  if (Math.abs(a.direction) > 2 || Math.abs(a.dir) > 2) return null
  if (a.role === RELEASE) {
    a.data = readDamage(v, 20)
    if ((!a.dir && !eggLay(a)) || !a.data) return null
  }
  for (let k = 32; k < 40; k += 4)
    if (u(k + 2) && b[k + 1] >= HIT && b[k + 1] <= COUNTER)
      a.receipts.push({ peer: b[k], kind: b[k + 1], source: u(k + 2) })
  const recover = lastSeq !== undefined && ((a.seq - lastSeq) & 65535) > 1
  const count = recover ? b[10] : b[10] - b[31]
  for (let i = 0; i < count; i++) {
    const k = 40 + 26 * i,
      h = readDamage(v, k + 16)
    if (!h || !u(k) || !b[k + 3] || b[k + 3] > 180) continue
    Object.assign(h, {
      source: u(k),
      flags: b[k + 2],
      radius: 2 * b[k + 3],
      ax: s(k + 4),
      ay: s(k + 6),
      az: s(k + 8),
      bx: s(k + 10),
      by: s(k + 12),
      bz: s(k + 14),
    })
    const reach = h.flags & SHOT ? 6000 : 550
    if (
      Math.hypot(h.ax - x, h.ay - y, h.az - z) > reach ||
      Math.hypot(h.bx - x, h.by - y, h.bz - z) > reach ||
      Math.hypot(h.ax - h.bx, h.ay - h.by, h.az - h.bz) > 700
    )
      continue
    a.hits.push(h)
  }
  for (let i = 0; i < b[11]; i++) {
    const k = 196 + 10 * i
    if (!effects[b[k]]) continue
    const fx = { kind: effects[b[k]], radius: b[k + 1], x: s(k + 2), y: s(k + 4), z: s(k + 6) }
    if (v.getInt8(k + 9) !== -128) {
      const yaw = (v.getInt8(k + 8) * Math.PI) / 127,
        pitch = (v.getInt8(k + 9) * Math.PI) / 127
      fx.vx = Math.sin(yaw) * Math.cos(pitch)
      fx.vy = Math.sin(pitch)
      fx.vz = Math.cos(yaw) * Math.cos(pitch)
    }
    a.effects.push(fx)
  }
  return a
}

// ftData + 0x30 contains the hurt capsules in joint-local coordinates.
// Match ftColl_8007B320's 15-part limit. Descriptor data stays on this device.
function readBody(bytes) {
  if (!bytes || bytes.length < 40) return []
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const size = v.getUint32(4),
    table = size + 4 * v.getUint32(8)
  if (table + 36 > bytes.length) return []
  const u = (p) => v.getUint32(p + 32),
    f = (p) => v.getFloat32(p + 32)
  const root = u(table)
  if (root + 52 > size) return []
  const attributes = u(root),
    desc = u(root + 48)
  if (attributes + 144 > size || desc + 8 > size) return []
  const scale = f(attributes + 140),
    count = u(desc),
    offset = u(desc + 4)
  if (count > 15 || offset + 40 * count > size || !(scale > 0 && scale <= 4)) return []
  const out = []
  for (let i = 0; i < count; i++) {
    const p = offset + i * 40
    const radius = f(p + 36) * scale * 10,
      a = [f(p + 12), f(p + 16), f(p + 20)],
      b = [f(p + 24), f(p + 28), f(p + 32)]
    if (radius > 0 && radius <= 300 && a.every(sane) && b.every(sane))
      out.push({ bone: u(p), grabbable: !!u(p + 8), a, b, radius })
  }
  return out
}
function sampleBody(m, body, joint) {
  const sn = 10 * Math.sin(m.yaw),
    cs = 10 * Math.cos(m.yaw)
  function point(bone, offset) {
    const q = joint(renderPose(m), m.direction, m.frame, bone, ...offset)
    if (!q) return null
    const [f, y, l] = q
    return [m.x + sn * f + cs * l, m.y + y * 10, m.z + cs * f - sn * l]
  }
  const out = []
  for (const { bone, a, b, radius, grabbable } of body) {
    const from = point(bone, a),
      to = point(bone, b)
    if (!from || !to) continue // Costume-specific joint absent from the rig.
    out.push({ ax: from[0], ay: from[1], az: from[2], bx: to[0], by: to[1], bz: to[2], radius, grabbable })
  }
  return out
}

// Closest distance between two finite segments, including zero-length
// capsules and parallel edges, following the native network bridge.
function intersects(a, b) {
  const x = a.ax - b.ax,
    y = a.ay - b.ay,
    z = a.az - b.az
  const dx = a.bx - a.ax,
    dy = a.by - a.ay,
    dz = a.bz - a.az
  const ex = b.bx - b.ax,
    ey = b.by - b.ay,
    ez = b.bz - b.az
  const dd = dx * dx + dy * dy + dz * dz,
    ee = ex * ex + ey * ey + ez * ez,
    de = dx * ex + dy * ey + dz * ez
  const dr = dx * x + dy * y + dz * z,
    er = ex * x + ey * y + ez * z
  const denom = dd * ee - de * de
  let s = denom > 1e-5 ? clamp((de * er - dr * ee) / denom, 0, 1) : 0
  const t = ee ? clamp((de * s + er) / ee, 0, 1) : 0
  if (dd) s = clamp((t * de - dr) / dd, 0, 1)
  return (
    (x + dx * s - ex * t) ** 2 + (y + dy * s - ey * t) ** 2 + (z + dz * s - ez * t) ** 2 <=
    (a.radius + b.radius) ** 2
  )
}
function touches(m, h, guard, factory) {
  const shield = factory?.shield ?? 12
  const center = guard ? factory?.shieldCenter?.() : null
  if (center?.every(Number.isFinite)) {
    const [front, up, side] = center
    const sn = Math.sin(m.yaw) * 10,
      cs = Math.cos(m.yaw) * 10
    const x = m.x + sn * front + cs * side,
      z = m.z + cs * front - sn * side,
      y = m.y + 10 * up
    const radius = clamp(shield * 10, 60, 240) * (0.45 + 0.55 * m.shield)
    return intersects(h, { ax: x, ay: y, az: z, bx: x, by: y, bz: z, radius })
  }
  const lo = guard ? clamp(shield * 6.5, 40, 110) : 39
  const hi = guard ? lo : m.pose === P.crouch ? 69 : 121
  const radius = guard ? clamp(shield * 10, 70, 180) * (0.45 + 0.55 * m.shield) : 39
  return intersects(h, { ax: m.x, ay: m.y + lo, az: m.z, bx: m.x, by: m.y + hi, bz: m.z, radius })
}

// ftColl_80079AB0 and ftCommon_CalcHitlag conventions. One CoopDX tick
// spans two Melee frames and one Melee unit spans ten cartridge units.
const lag = (h) => Math.ceil(Math.floor(Math.ceil(h.damage) / 3 + 3) / 2)
function immobilize(m, ticks) {
  m.stun = ticks
  m.pose = P.hit
  m.vx = m.vy = m.vz = m.direction = m.frame = m.shield = m.hitlag = 0
  m.resting = true
  m.locked = false
}
function wake(m) {
  if (!m.resting) return
  m.resting = false
  m.stun = 0
  if (m.pose === P.hit) m.pose = m.grounded ? P.idle : P.fall
}
function launch(m, h, yaw) {
  wake(m)
  const weight = clamp(m.weight > 3 ? m.weight : m.weight * 100, 40, 200)
  const dmg = h.fixed || Math.ceil(h.damage)
  const percent = h.fixed ? 10 : Math.floor(m.percent) + h.damage
  const scale = ((percent * 0.1 + percent * dmg * 0.05) * 200) / (weight + 100)
  let kb = Math.min(250, (scale * 1.4 + 18) * h.growth * 0.01 + h.base)
  if (m.pose === P.crouch) kb *= 2 / 3
  m.percent = Math.min(999, m.percent + h.damage)
  // Non-flinching articles, including Fox's laser, leave movement alone.
  if (!kb && h.flags & SHOT) return
  let angle = h.angle
  if (angle > 360) angle = !m.grounded ? 45 : kb < 32 ? 0 : 44
  if (m.grounded && angle > 180 && angle < 360) angle = 360 - angle
  const speed = kb * 0.03 * 20,
    side = speed * Math.cos((angle * Math.PI) / 180)
  m.launchYaw = yaw
  m.vx = side * Math.sin(yaw)
  m.vy = speed * Math.sin((angle * Math.PI) / 180)
  m.vz = side * Math.cos(yaw)
  m.hitlag = lag(h)
  m.stun = Math.max(1, Math.ceil(Math.floor(kb * 0.4) / 2))
  m.pose = kb >= 80 ? P.tumble : P.hit
  m.frame = m.direction = m.shield = 0
  m.locked = false
}

// Collect distinct scripted impacts during an animation. Different bones
// firing on the same frame describe one blow, as on a normal attack.
function gripMove(m, p) {
  const move = m.moveData?.(p.dir ? P.throw : P.pummel, p.dir)
  const script = move?.script
  const blows = new Map()
  p.release = clamp(Math.ceil((script?.throwFrame ?? 8) / 2), 1, 45)
  p.turn = script?.turnFrame
  p.duration = clamp(Math.ceil((move?.duration ?? (p.dir ? 24 : 16)) / 2), p.dir ? p.release + 3 : 6, 55)
  for (const event of script?.events || []) {
    const t = Math.ceil(event.start / 2)
    if (p.dir && t > p.release) continue
    blows.set(t, Math.max(blows.get(t) || 0, clamp(event.damage, 0, 15)))
  }
  if (!p.dir && !blows.size) blows.set(2, 3)
  p.blows = blows
  p.start = p.ticks
  if (p.dir) {
    p.data = m.throwData?.(p.dir) || fallbackThrow(p.dir)
    if (p.dir === -2 && p.turn == null && p.data.angle < 90) p.turn = p.release * 2
  }
}
function fallbackThrow(dir) {
  return {
    damage: 8,
    angle: dir === 1 ? 90 : dir === -1 ? 75 : 40,
    growth: 65,
    base: dir === -1 ? 38 : 55,
    fixed: 0,
    element: 0,
  }
}

// A special catch reuses the same mutually confirmed pair as a normal grab.
// Resolve the follow-up from the move that emitted the grab, even if the
// fighter has already changed pose by the time the acknowledgement arrives.
function commandGrab(m, p, attack) {
  const { pose, dir } = attack
  const air = pose === P.airspecial
  if ((!air && pose !== P.special) || !m.moveData) return
  const dive = (m.id === 'Ca' || m.id === 'Gn') && dir === 1
  const confusion = m.id === 'Mt' && dir === 2
  const egg = m.id === 'Ys' && dir === 0
  if (!dive && !confusion && !egg) return
  const catchPose = confusion ? pose : air ? P.airspecial2 : P.special2
  const releasePose = dive ? (air ? P.airspecial3 : P.special3) : catchPose
  const hold = m.moveData(catchPose, dir)
  const release = m.moveData(releasePose, dir)?.script?.thrown?.[0]
  if (!hold || !release) return
  const first = confusion ? clamp(attack.frame, 0, 16) : 0
  const trigger = hold.script?.vars?.find((e) => e.slot === 0 && e.value === 1)
  const end = dive ? hold.duration : (trigger?.frame ?? hold.duration)
  p.command = { catchPose, releasePose, first, dive }
  p.dir = dir
  p.data = release
  p.release = clamp(Math.ceil((end - first) / 2), 1, 36)
  p.blows = new Map()
  if (dive) {
    for (const e of hold.script?.events || []) {
      const t = Math.floor(e.start / 2)
      p.blows.set(t, Math.max(p.blows.get(t) || 0, clamp(e.damage, 0, 15)))
    }
  }
}

export function makeDuel(factories, cache) {
  const wire = new Uint8Array(packetSize),
    peers = new Map(),
    sent = new Map()
  const course = courseItems()
  let network = nativeNetwork()
  let local = -1,
    clock = 0,
    pair = null,
    meter = 60,
    receipts = [],
    fast = false,
    previousShots = [],
    previous = {}
  let prepared = 0,
    fighter,
    body = [],
    epoch = 0
  function transmit(bytes, id) {
    if (!bytes) return fast
    local = id
    if ((bytes.length === 256 || bytes.length === packetSize) && performance.now() - prepared < 400)
      bytes.set(wire.subarray(0, bytes.length))
  }
  function receive(bytes, id, slot, global, x, y, z) {
    if (
      (bytes.length !== 256 && bytes.length !== packetSize) ||
      !validSlot(id) ||
      !slot ||
      !validSlot(slot) ||
      !validSlot(global) ||
      id === global
    )
      return
    local = id
    let peer = peers.get(slot)
    const sequence = peer?.id === global && peer.epoch === bytes[30] ? peer.state.seq : undefined
    const a = decode(bytes, x, y, z, sequence)
    if (!a || (bytes[256] && !readExtension(bytes, a, sequence))) {
      peers.delete(slot)
      return
    }
    // A native peer can temporarily be using the legacy duel when a
    // JS-only visitor joins. Keep advertising its capability so the
    // remaining peers return to native combat when the visitor leaves.
    a.nativeCapable = a.character !== undefined || bytes[packetSize - 1] === 1
    if (!peer || peer.id !== global || performance.now() - peer.at > 550) {
      peer = { id: global, slot, seen: new Map(), pending: [] }
      peers.set(slot, peer)
    } else if (((a.seq - peer.state.seq - 1) & 65535) >= 32768) return
    if (peer.epoch !== bytes[30]) {
      peer.seen.clear()
      peer.pending.length = 0
      peer.epoch = bytes[30]
    }
    peer.state = a
    peer.at = performance.now()
    if (a.hits.length || a.receipts.length) {
      if (peer.pending.length >= 6) peer.pending.shift()
      peer.pending.push(a)
    }
  }
  function remote(slot) {
    const peer = peers.get(slot)
    return peer && performance.now() - peer.at <= 550 ? peer.state : null
  }
  window.__sm64Transmit = transmit
  window.__sm64Receive = receive
  function dispose() {
    if (window.__sm64Transmit === transmit) delete window.__sm64Transmit
    if (window.__sm64Receive === receive) delete window.__sm64Receive
    network.stop()
    peers.clear()
    sent.clear()
  }

  // A catch requires both machines. The defender first publishes a contact
  // with a particular grab. Only its owner can confirm a matching recent
  // grab, and a catcher may confirm just one nearby victim. Either can quit.
  function capture(m) {
    // Both overlaps can be reported in one round trip. Break a simultaneous
    // grab by global ID so the two clients never wait on each other.
    if (
      pair?.role === VICTIM &&
      !pair.confirmed &&
      pair.peer.state.role === VICTIM &&
      pair.peer.state.other === local &&
      local < pair.peer.id
    )
      pair = null
    if (pair || m.hitlag || m.stun || m.invincible) return
    let nearest = 360
    for (const peer of peers.values()) {
      const a = peer.state,
        attack = sent.get(a.source)
      if (
        a.role !== VICTIM ||
        a.other !== local ||
        !(attack?.h.flags & GRAB) ||
        attack.used ||
        clock - attack.tick > 14 ||
        distance(a, m) >= nearest
      )
        continue
      nearest = distance(a, m)
      pair = { role: CATCHER, source: a.source, peer, ticks: 0, heldDamage: 0, dir: 0 }
    }
    if (pair) {
      const attack = sent.get(pair.source)
      attack.used = true
      pair.yaw = distance(m, pair.peer.state) < 5 ? m.yaw : direction(m, pair.peer.state)
      commandGrab(m, pair, attack)
    }
  }
  function advancePair(m, c) {
    const p = pair
    if (!p) return
    const a = remote(p.peer.slot)
    const matched = a && a.other === local && a.source === p.source
    if (!a || p.peer.state !== a || distance(m, a) > 380 || ++p.ticks > 210) {
      pair = null
      return
    }
    if (p.role === VICTIM) {
      if (matched && (a.role === CATCHER || a.role === RELEASE)) {
        p.confirmed = true
        if (a.heldDamage > p.heldDamage && a.heldDamage <= 3 * Math.ceil(p.ticks / 6) + (a.dir ? 24 : 0)) {
          m.percent = Math.min(999, m.percent + a.heldDamage - p.heldDamage)
          p.heldDamage = a.heldDamage
        }
        if (a.role === RELEASE) {
          if (eggLay(a) && m.grounded) {
            // Approximate the grounded egg trap without spawning an item.
            m.percent = Math.min(999, m.percent + a.data.damage)
            immobilize(m, 28)
          } else launch(m, a.data, a.yaw)
          pair = null
          return
        }
        // The victim moves through the host's ordinary collision queries.
        m.x = a.x + 78 * Math.sin(a.yaw)
        m.z = a.z + 78 * Math.cos(a.yaw)
        m.y = a.y
        m.yaw = a.yaw + Math.PI
      } else if (p.confirmed || p.ticks > 14 || (a.role === CATCHER && a.other !== local)) {
        pair = null
        return
      }
      const mashed = ['attack', 'grab', 'special', 'shield', 'jump', 'dodge'].some(
        (k) => c[k] && !previous[k],
      )
      if (!matched || (!a.dir && !eggLay(a))) p.life -= mashed ? 5 : 1
      if (p.life <= 0) {
        pair = null
        return
      }
      m.pose = P.held
      m.frame = 2 * p.ticks
    } else if (p.command) {
      const t = p.ticks - 1
      if ((p.role !== RELEASE && (!matched || a.role !== VICTIM)) || t >= p.release + 5) {
        pair = null
        m.pose = m.grounded ? P.idle : P.fall
        m.direction = m.frame = 0
        return
      }
      const { first, dive, catchPose, releasePose } = p.command
      p.heldDamage += p.blows.get(t) || 0
      if (t >= p.release) p.role = RELEASE
      m.yaw = p.yaw
      m.pose = p.role === RELEASE ? releasePose : catchPose
      m.frame = p.role === RELEASE && dive ? 2 * (t - p.release) : first + 2 * t
    } else {
      if (!p.dir && (!matched || a.role !== VICTIM)) {
        pair = null
        return
      }
      m.yaw = p.yaw
      const stick = (c.x || 0) * Math.sin(m.yaw) + (c.z || 0) * Math.cos(m.yaw)
      if (!p.dir && !p.pummel && p.ticks > 2) {
        p.dir =
          c.up || c.jump
            ? 1
            : c.down
              ? -1
              : Math.abs(stick) > 0.55
                ? stick > 0
                  ? 2
                  : -2
                : c.grab && !previous.grab
                  ? 2
                  : 0
        if (p.dir || (c.attack && !previous.attack)) {
          p.pummel = !p.dir
          gripMove(m, p)
        }
      }
      if (p.dir || p.pummel) {
        const t = p.ticks - p.start
        p.heldDamage += p.blows.get(t) || 0
        if (p.dir) {
          if (t >= p.duration) {
            pair = null
            return
          }
          if (t >= p.release) p.role = RELEASE
          if (t * 2 >= p.turn) m.yaw += Math.PI
        } else if (t >= p.duration - 1) p.pummel = false
        m.pose = p.dir ? P.throw : P.pummel
        m.frame = t * 2
      } else {
        m.pose = P.hold
        m.frame = 2 * p.ticks
      }
    }
    m.direction = p.dir
    m.locked = true
    m.shield = m.vx = m.vy = m.vz = m.stun = m.hitlag = 0
  }

  function acknowledge(m, a) {
    for (const r of a.receipts) {
      if (r.peer !== local) continue
      const entry = sent.get(r.source)
      if (!entry || entry.used || clock - entry.tick > 18) continue
      const h = entry.h,
        shot = h.flags & SHOT
      if (h.flags & GRAB) continue
      // A reply has to match a contact we actually sent near this peer.
      // Keep a short path for fast projectiles during the round trip.
      const area = { ax: a.x, ay: a.y, az: a.z, bx: a.x, by: a.y + 160, bz: a.z, radius: 270 }
      if (!entry.path.some((c) => clock - c.tick <= 18 && intersects(c.hit, area))) continue
      entry.used = true
      if (r.kind === HIT) m.connected = h.source
      if (shot) m.consumed.push(h.source)
      if (!m.invincible && !pair && ((r.kind === REFLECT && shot) || (r.kind === COUNTER && !shot))) {
        launch(m, { ...h, damage: Math.max(1, h.damage * 1.5) }, direction(a, m))
      } else if (!shot && !pair && !m.stun) m.hitlag = Math.max(m.hitlag, lag(h))
    }
  }
  function defend(m, hits) {
    // Each source damages this defender once, even if several bones or
    // several packets describe the same attack. Use the strongest overlap.
    let best, capsules
    for (const peer of peers.values()) {
      for (const a of peer.pending) {
        acknowledge(m, a)
        if (m.invincible || m.hitlag || pair?.peer === peer) continue
        for (const h of a.hits) {
          if (peer.seen.has(h.source) || !(h.flags & (m.grounded ? GROUND : AIR))) continue
          if (sing(h) && (!m.grounded || m.resting)) continue
          const grab = h.flags & GRAB
          if (
            grab &&
            (pair ||
              a.role ||
              (local < peer.id && hits.some((other) => other.flags & GRAB && touches(a, other, false))))
          )
            continue
          const factory = factories?.[m.id]
          const guard = !grab && m.shield > 0
          if (!guard && body.length && factory?.joint) {
            capsules ??= sampleBody(m, body, factory.joint)
            if (!capsules.some((c) => (!grab || c.grabbable) && intersects(h, c))) continue
          } else if (!touches(m, h, guard, factory)) continue
          if (!best || h.damage > best.h.damage) best = { peer, h, a }
        }
      }
      peer.pending.length = 0
    }
    if (!best || m.invincible) return
    const { peer, h, a } = best
    peer.seen.set(h.source, clock)
    if (peer.seen.size > 64) peer.seen.delete(peer.seen.keys().next().value)
    if (h.flags & GRAB) {
      wake(m)
      pair = {
        role: VICTIM,
        source: h.source,
        peer,
        ticks: 0,
        heldDamage: 0,
        dir: 0,
        life: Math.min(150, 38 + Math.round(m.percent * 0.45)),
      }
      return
    }
    let kind = HIT
    if (h.flags & SHOT && m.absorb) {
      kind = ABSORB
      m.percent = Math.max(0, m.percent - h.damage)
    } else if (h.flags & SHOT && m.reflect) kind = REFLECT
    else if (!(h.flags & SHOT) && m.counter) kind = COUNTER
    else if (m.shield > 0 && !pair) {
      kind = BLOCK
      meter -= 0.7 * Math.ceil(h.damage)
      m.hitlag = lag(h)
      m.stun = Math.ceil((h.damage * 0.45 + 1.5) / 2)
      m.pose = P.shield
    } else if (sing(h)) {
      pair = null
      immobilize(m, clamp(30 + Math.floor(m.percent / 2), 30, 90))
    } else {
      if (!(h.flags & SHOT) || h.growth || h.base) pair = null
      const yaw =
        h.flags & (SHOT | TRAVEL) && (h.bx !== h.ax || h.bz !== h.az)
          ? Math.atan2(h.bx - h.ax, h.bz - h.az)
          : distance(a, m) < 5
            ? a.yaw
            : direction(a, m)
      launch(m, h, yaw)
    }
    m.sparks?.push({
      kind: kind === HIT ? 'spark' : 'reflect',
      x: h.bx,
      y: h.by,
      z: h.bz,
      radius: h.radius + 22,
      life: 5,
    })
    receipts.unshift({ peer: peer.id, kind, source: h.source, tick: clock })
    receipts.length = Math.min(2, receipts.length)
  }

  function prepareItems(m, battle, view, c) {
    course.prepare(m, battle, view, c, peers, local, clock)
  }
  function tick(m, hits = [], controls = {}) {
    if (m.drop && !m.drop.winner) m.effects.push(dropEffect(m.drop))
    if (fighter !== m) {
      fighter = m
      previousShots = []
      body = readBody(cache?.get('Pl' + m.id + '.dat'))
      pair = null
      sent.clear()
      meter = 60
      epoch++
    }
    clock++
    m.connected = 0
    if (!m.active || !m.grounded || !m.stun) wake(m)
    m.locked = false
    m.consumed = []
    for (const [slot] of peers) if (!remote(slot)) peers.delete(slot)
    for (const [source, entry] of sent) if (clock - entry.tick > 18) sent.delete(source)
    receipts = receipts.filter((r) => clock - r.tick < 5)
    if (m.active && m.nativeScene && ![...peers.values()].some((p) => !p.state.nativeCapable)) {
      try {
        pair = null
        const grant = network.step(m, peers, hits, local, clock, receipts)
        encode(wire, clock, epoch, m, packetHits(hits), null, receipts, previousShots)
        extend(wire, m, hits, previousShots, grant)
        previousShots = hits.filter((h) => h.flags & (SHOT | GRAB))
        fast = !!(
          hits.length ||
          receipts.length ||
          grant ||
          m.request ||
          m.drop?.winner ||
          m.nativeHeld ||
          m.effects?.some((fx) => !fx.drop) ||
          (m.drop && m.drop.age < 25) ||
          m.pose >= P.jab ||
          m.shield
        )
        prepared = performance.now()
        return
      } catch (error) {
        // Missing archives in an old offline import can trap a native
        // special. Discard the scene instead of calling back into it.
        console.warn('Native combat stopped. Reopen both game files.', error.message)
        m.nativeScene.networkFailed = true
        m.nativeScene = undefined
        for (const peer of peers.values()) peer.pending.length = 0
        network = nativeNetwork()
      }
    }
    network.stop()
    m.nativeHeld = false
    if (m.active) {
      if (m.pose === P.shield && (m.hitlag || m.stun)) m.shield = meter / 60
      capture(m)
      defend(m, hits)
      advancePair(m, controls)
      if (!pair && [P.held, P.hold, P.throw, P.pummel].includes(m.pose)) {
        m.pose = m.grounded ? P.idle : P.fall
        m.direction = m.frame = 0
      }
      if (m.shield > 0) {
        meter -= 0.56
        m.shield = clamp(meter / 60, 0, 1)
        if (meter <= 0) {
          meter = 30
          m.stun = 75
          m.vy = 42
          m.pose = P.tumble
          m.frame = 0
        }
      } else meter = Math.min(60, meter + 0.14)
      if (pair || m.stun) hits = hits.filter((h) => h.flags & SHOT)
      hits = packetHits(hits, previousShots.length && hits.some((h) => h.flags & SHOT))
      for (const h of hits) {
        const old = sent.get(h.source)
        const path = old?.path || []
        // A laser emits several sweeps per tick. Keep the same 18 ticks
        // for every attack so a delayed receipt can match its first sweep.
        while (path.length && clock - path[0].tick > 18) path.shift()
        path.push({ tick: clock, hit: h })
        sent.set(h.source, {
          h,
          tick: clock,
          used: old?.used,
          path,
          pose: m.pose,
          dir: m.direction,
          frame: m.frame,
        })
      }
    } else {
      pair = null
      receipts = []
      sent.clear()
      for (const peer of peers.values()) peer.pending.length = 0
    }
    previous = { ...controls }
    if (pair || m.stun || m.locked) m.animation = undefined
    encode(wire, clock, epoch, m, hits, pair, receipts, previousShots)
    if (m.active && m.nativeScene) wire[packetSize - 1] = 1
    previousShots = m.active ? hits.filter((h) => h.flags & SHOT) : []
    fast = !!(
      m.active &&
      (hits.length ||
        receipts.length ||
        pair ||
        m.stun ||
        m.hitlag ||
        m.effects?.length ||
        (m.pose >= P.jab && m.pose !== P.shield))
    )
    prepared = performance.now()
  }
  return { tick, remote, dispose, prepareItems }
}
