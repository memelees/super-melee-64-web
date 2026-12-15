// Adventure uses one scene per player. An unclaimed item belongs to
// the course. Once picked up, its fighter's Melee scene owns it.
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const visible = (n) => Number.isFinite(n) && Math.abs(n) < 32768
export const visuals = {
  48: 'fire',
  49: 'fire',
  50: 'sword',
  56: 'wind',
  57: 'wind',
  54: 'laser',
  55: 'laser',
  58: 'bomb',
  59: 'bomb',
  60: 'boomerang',
  61: 'boomerang',
  62: 'needle',
  63: 'needle',
  64: 'arrow',
  65: 'arrow',
  66: 'fire',
  67: 'fire',
  68: 'electric',
  69: 'electric',
  70: 'electric',
  71: 'electric',
  72: 'electric',
  73: 'electric',
  78: 'electric',
  79: 'needle',
  81: 'electric',
  82: 'electric',
  85: 'spark',
  86: 'star',
  88: 'star',
  89: 'electric',
  90: 'electric',
  91: 'electric',
  92: 'electric',
  93: 'bomb',
  94: 'charge',
  95: 'missile',
  96: 'needle',
  97: 'needle',
  98: 'spark',
  99: 'turnip',
  100: 'fire',
  105: 'fire',
  106: 'ice',
  107: 'ice',
  108: 'fire',
  109: 'fire',
  110: 'shadow',
  111: 'spark',
  112: 'shadow',
  // Expanded item IDs come from the local 1.0.1 MxDt.dat table. Reuse
  // the same effect families and network payload as the regular cast.
  253: 'laser',
  258: 'star',
  259: 'star',
  262: 'fire',
  264: 'spark',
  266: 'ice',
  267: 'fire',
  269: 'electric',
  270: 'electric',
  271: 'electric',
  277: 'wind',
  280: 'bomb',
  281: 'star',
  284: 'charge',
}
const labels = {
  0: 'star',
  1: 'turnip',
  2: 'turnip',
  3: 'turnip',
  6: 'bomb',
  8: 'fire',
  9: 'fire',
  10: 'star',
  11: 'sword',
  12: 'sword',
  13: 'sword',
  14: 'turnip',
  15: 'turnip',
  16: 'laser',
  17: 'ice',
  19: 'bomb',
  22: 'star',
  25: 'fire',
  29: 'star',
  34: 'bomb',
  35: 'laser',
  36: 'star',
  37: 'wind',
  38: 'shadow',
  39: 'fire',
}
const modelType = (id, visuals) => visuals[id] || labels[id] || 'article'
export const itemVisual = (id) => modelType(id, visuals)

export function readItems(instance, m, hidden, x, y, z, visuals = {}, world = false, crowd = false) {
  const ptr = crowd ? instance._campaignItems() : instance._battleItems()
  if (!ptr || ptr % 4) return
  const limit = world ? 64 : 8
  const units = world && !crowd ? 0.1 : 10
  const speed = world && !crowd ? 6 : 1
  const list = instance.HEAPF32.subarray(ptr >>> 2, (ptr >>> 2) + 8 + 20 * limit)
  m.canCollect = !!list[1]
  m.heldItem = list[2]
  m.resting = list[5]
  m.capFlags |= (list[3] | 0) & 3
  m.itemScale = clamp(list[4] || 1, 0.35, 3)
  m.nativeEffects = []
  for (let slot = 0; slot < Math.min(limit, list[0]); slot++) {
    if (hidden & (1 << slot)) continue
    const i = 8 + 20 * slot,
      itemKind = list[i + 1]
    if (itemKind < 0 || itemKind > 511 || !list.subarray(i, i + 20).every(Number.isFinite)) continue
    const fx = {
      itemKind,
      kind: modelType(itemKind, visuals),
      serial: list[i],
      x: x + units * list[i + 2],
      y: y + units * list[i + 3],
      z: z + units * list[i + 4],
      animation: list[i + 5],
      frame: list[i + 6],
      rotation: Array.from(list.subarray(i + 7, i + 10)),
      scale: Array.from(list.subarray(i + 10, i + 13)),
      hide: list[i + 13] | (list[i + 14] << 16),
      held: !!(list[i + 15] & 1),
      ...(world && { owner: (list[i + 15] >> 1) - 1 }),
      motion: list[i + 16],
      vx: speed * list[i + 17],
      vy: speed * list[i + 18],
      vz: speed * list[i + 19],
      radius: crowd ? 20 : world ? 0.2 : Math.max(8, Math.min(255, (m.itemRadii?.[slot] || 2) * 10)),
    }
    if ([fx.x, fx.y, fx.z].every(visible)) m.nativeEffects.push(fx)
  }
}

// The last 39 bytes are reserved for item state. Detailed poses grow
// backwards from Nana's record into the unused end of the attack list.
// In a busy scene, transmit every contact before using space for visuals.
const poseEnd = 1216,
  poseBytes = 36,
  tag = 1240
const capacity = (hits) => Math.max(0, Math.min(8, Math.floor((poseEnd - 384 - hits * 52) / poseBytes)))
const axis = ['x', 'y', 'z'],
  velocity = ['vx', 'vy', 'vz']
const quant = (n, s, lo, hi) => clamp(Math.round(n * s), lo, hi)
const angle = Math.PI / 32768

export function writeItems(v, m, hits) {
  if (!m.nativeScene?._battleItems) return
  v.setUint8(tag, 1)
  v.setUint8(tag + 2, quant(m.itemScale || 1, 64, 1, 255))
  const d = m.drop,
    r = m.request
  if (d) {
    v.setUint16(tag + 4, d.id, true)
    v.setUint16(tag + 18, d.ammo || 0, true)
    v.setUint8(tag + 6, d.kind)
    v.setUint8(tag + 7, d.winner || 0)
    for (let j = 0; j < 3; j++) v.setInt16(tag + 8 + j * 2, Math.round(d[axis[j]]), true)
    v.setUint8(tag + 14, Math.min(255, d.age))
  }
  if (r) {
    v.setUint8(tag + 15, r.owner)
    v.setUint16(tag + 16, r.id, true)
  }
  let count = 0
  for (const e of m.nativeEffects || []) {
    if (count >= capacity(hits)) break
    if (!Number.isInteger(e.itemKind)) continue
    const i = poseEnd - ++count * poseBytes
    v.setUint16(i, e.itemKind, true)
    v.setUint16(i + 2, e.serial, true)
    for (let j = 0; j < 3; j++) {
      v.setInt16(i + 4 + j * 2, Math.round(e[axis[j]]), true)
      v.setInt16(i + 10 + j * 2, Math.round(e.rotation[j] / angle), true)
      v.setInt16(i + 16 + j * 2, quant(e.scale[j], 1024, -32768, 32767), true)
      v.setInt8(i + 22 + j, quant(e[velocity[j]], 8, -127, 127))
    }
    v.setUint8(i + 25, quant(e.radius, 1, 1, 255))
    v.setUint32(i + 26, e.hide, true)
    v.setUint16(i + 30, quant(e.frame, 8, 0, 65535), true)
    v.setInt16(i + 32, e.animation, true)
    v.setUint16(i + 34, (e.motion & 1023) | (e.held ? 1024 : 0), true)
  }
  v.setUint8(tag + 1, count)
}

export function receiveItems(v, a, hits) {
  if (v.getUint8(tag) !== 1) return
  const b = (i) => v.getUint8(i),
    s = (i) => v.getInt16(i, true),
    u = (i) => v.getUint16(i, true)
  const count = b(tag + 1)
  if (count > capacity(hits)) return
  a.itemScale = clamp(b(tag + 2) / 64, 0.35, 3)
  a.effects ||= []
  const d = {
    id: u(tag + 4),
    ammo: u(tag + 18),
    kind: b(tag + 6),
    winner: b(tag + 7),
    x: s(tag + 8),
    y: s(tag + 10),
    z: s(tag + 12),
    age: b(tag + 14),
  }
  if (d.id && d.kind < 35 && d.winner <= 16 && near(d, a) < 3600 && Math.abs(d.y - a.y) < 2000) {
    a.drop = d
    if (!d.winner) a.effects.push(dropEffect(d))
  }
  if (u(tag + 16) && b(tag + 15) < 16) a.request = { owner: b(tag + 15), id: u(tag + 16) }
  for (let n = 1; n <= count; n++) {
    const i = poseEnd - n * poseBytes,
      itemKind = u(i)
    if (itemKind > 511 || s(i + 32) < -1 || s(i + 32) > 1023) continue
    const e = {
      itemKind,
      kind: modelType(itemKind, visuals),
      serial: u(i + 2),
      rotation: [],
      scale: [],
      radius: b(i + 25),
      hide: v.getUint32(i + 26, true),
      frame: u(i + 30) / 8,
      animation: s(i + 32),
      motion: u(i + 34) & 1023,
      held: !!(u(i + 34) & 1024),
    }
    for (let j = 0; j < 3; j++) {
      e[axis[j]] = s(i + 4 + j * 2)
      e.rotation.push(s(i + 10 + j * 2) * angle)
      e.scale.push(s(i + 16 + j * 2) / 1024)
      e[velocity[j]] = v.getInt8(i + 22 + j) / 8
    }
    if (near(e, a) < 12000 && Math.abs(e.y - a.y) < 12000) a.effects.push(e)
  }
}

const landing = 24
export function dropEffect(d) {
  const lift = 280 * (1 - Math.min(1, d.age / landing) ** 2)
  return {
    kind: modelType(d.kind, visuals),
    itemKind: d.kind,
    drop: true,
    serial: d.id,
    x: d.x,
    y: d.y + 8 + lift,
    z: d.z,
    radius: 32,
    animation: 0,
    frame: 0,
    rotation: [0, Math.PI / 2, 0],
    scale: [1, 1, 1],
    hide: 0,
    held: false,
    motion: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  }
}

function location(m, peers) {
  for (const offset of [-0.23, 0.35, -0.85, 0.95, 1.65, -1.65, Math.PI]) {
    const x = Math.round(m.x + 480 * Math.sin(m.yaw + offset)),
      z = Math.round(m.z + 480 * Math.cos(m.yaw + offset))
    const y = Math.round(m.floorAt(x, m.y + 115, z))
    if (![x, y, z].every(visible) || Math.abs(y - m.y) > 100) continue
    if (m.blocked?.(m.x, m.y + 80, m.z, x, y + 80, z)) continue
    let occupied = false
    for (const { state: a } of peers.values())
      if (a.drop && !a.drop.winner && near(a.drop, { x, z }) < 215) occupied = true
    if (!occupied) return { x, y, z }
  }
}

const touch = (kind) => kind === 10 || kind === 26 || kind === 27
const inReach = (d, p) => Math.abs(d.y - p.y) <= 85 && near(d, p) <= 165
const ready = (d) => d && !d.winner && d.age >= landing

// Each player advertises at most one drop. Only its creator can choose
// the winner. The winner needs an outstanding request on the same peer,
// generation and item before invoking the native pickup once.
export function courseItems(
  enabled = new URLSearchParams(globalThis.location?.search).get('items') !== 'off',
) {
  let room,
    drop,
    pending,
    next,
    lastPress = false,
    muted = false,
    bag = [],
    first = true
  let serial = Math.floor(Math.random() * 65535)
  function choose(id) {
    if (!bag.length) {
      bag = Array.from({ length: 35 }, (_, i) => i)
      for (let i = 34; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[bag[i], bag[j]] = [bag[j], bag[i]]
      }
    }
    if (first) {
      first = false
      const kind = [12, 16, 6, 34, 11, 25, 21, 22][id % 8]
      return bag.splice(bag.indexOf(kind), 1)[0]
    }
    return bag.pop()
  }
  function prepare(m, battle, view, c, peers, local, tick) {
    const key = [view[11], view[12], view[27], view[14]].join('/')
    if (room !== key) {
      room = key
      drop = pending = null
      next = tick + 90
      muted = lastPress = false
    }
    m.request = m.drop = null
    if (!enabled || !m.floorAt || view.length < 41 || battle.networkFailed) return
    const me = Math.max(0, local),
      pressed = !!(c.attack || c.grab),
      edge = pressed && !lastPress
    lastPress = pressed
    if (!pressed) muted = false
    const canMove =
      m.grounded && !(view[31] & (512 | 1024 | 2048)) && !m.hitlag && !m.stun && !m.locked && !m.nativeHeld
    const available = canMove && m.canCollect && m.heldItem < 0
    if (drop && (tick >= drop.until || near(drop, m) > 3200 || Math.abs(m.y - drop.y) > 1800)) {
      drop = null
      next = tick + 300
    }
    // Move an intact implement back into the shared slot once its native
    // bounce finishes. A stale serial cannot remove a different item.
    if (!drop && m.resting && battle._battleSettle && !m.hitlag) {
      const item = m.nativeEffects?.find((e) => e.serial === m.resting && !e.held)
      if (item && near(item, m) < 3200) {
        const { x, z } = item,
          y = m.floorAt(x, item.y + 90, z)
        if (visible(y) && Math.abs(y - item.y) < 125) {
          const ammo = battle._battleSettle(item.serial)
          if (ammo >= 0) {
            serial = (serial % 65535) + 1
            drop = { id: serial, kind: item.itemKind, x, y, z, age: landing, until: tick + 450, ammo }
          }
        }
      }
    }
    if (!drop && available && tick >= next) {
      const at = location(m, peers)
      if (at) {
        serial = (serial % 65535) + 1
        drop = { ...at, id: serial, kind: choose(me), age: 0, until: tick + 900 }
      } else next = tick + 30
    }
    if (drop) drop.age++
    m.drop = drop
    if (ready(drop)) {
      for (const { state: a, id } of peers.values()) {
        if (a.request?.owner === me && a.request.id === drop.id && inReach(drop, a)) {
          drop.winner = id + 1
          drop.until = tick + 24
          break
        }
      }
    }
    if (pending) {
      const { peer, id, epoch, kind, until } = pending,
        d = peer.state.drop
      if (
        tick > until ||
        peers.get(peer.slot) !== peer ||
        peer.epoch !== epoch ||
        d?.id !== id ||
        d.kind !== kind
      )
        pending = null
      else if (d.winner) {
        // The player might have moved during the round trip. The owner
        // validated the contact using the requester's pose at pickup.
        if (d.winner === me + 1 && available) battle._battlePickup(kind, pending.ammo)
        pending = null
      }
    } else if (available) {
      let best, owner
      const consider = (d, p) => {
        if (ready(d) && inReach(d, m) && (edge || touch(d.kind)) && (!best || near(d, m) < near(best, m))) {
          best = d
          owner = p
        }
      }
      consider(drop)
      for (const p of peers.values()) consider(p.state.drop, p)
      if (owner) {
        pending = {
          peer: owner,
          id: best.id,
          owner: owner.id,
          epoch: owner.epoch,
          kind: best.kind,
          ammo: best.ammo || 0,
          until: tick + 22,
        }
        muted = pressed
      } else if (best && battle._battlePickup(best.kind, best.ammo || 0)) {
        drop.winner = me + 1
        drop.until = tick + 24
        muted = pressed
      }
    }
    if (pending) m.request = { owner: pending.owner, id: pending.id }
    if (muted || pending) c.attack = c.grab = false
  }
  return { prepare }
}
