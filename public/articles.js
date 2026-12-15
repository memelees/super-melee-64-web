// ftData.x48 stores individual fighter items ("articles"). Each slot has
// its own ItemStateDesc table. These are the launch states, or detonation
// states for bombs. Flight and impact can use different command streams.
const slots = {
  Mr: { fire: [0] },
  Dr: { fire: [1] },
  Lg: { fire: [0] },
  Fx: { laser: [0] },
  Fc: { laser: [0] },
  Wf: { laser: [0] },
  Kp: { fire: [0] },
  Lz: { fire: [0] },
  Ns: { fire: [0], electric: [3] },
  Lc: { fire: [1], electric: [3] },
  Zd: { fire: [1] },
  Sk: { needle: [0], vanish: [2] },
  Pk: { electric: [1, 1] },
  Pc: { electric: [1, 1] },
  Lk: { arrow: [3], boomerang: [1], bomb: [0, 2] },
  Cl: { arrow: [3], boomerang: [1], bomb: [0, 2] },
  Ss: { charge: [1], missile: [2], bomb: [0, 1] },
  Mt: { shadow: [1] },
  Pe: { turnip: [1, 2] },
  Pp: { ice: [0] },
  Ys: { star: [1] },
}

// Only read through the first emitted capsule. Item commands use six words
// per hitbox and 13 damage bits, unlike their five-word fighter counterparts.
function firstHit(v, pc) {
  for (let i = 0; i < 64 && pc > 0 && !(pc & 3) && pc + 4 <= v.byteLength; i++) {
    const word = v.getUint32(pc),
      op = word >>> 26
    if (!op || op === 6 || op === 8 || op > 25) break
    if (op === 11 && pc + 24 <= v.byteLength) {
      const kb = v.getUint32(pc + 12),
        hit = v.getUint32(pc + 16)
      return {
        damage: word & 8191,
        radius: (v.getUint16(pc + 4) * 10) / 256,
        angle: kb >>> 23,
        growth: (kb >>> 14) & 511,
        fixed: (kb >>> 5) & 511,
        base: hit >>> 23,
        element: (hit >>> 18) & 31,
      }
    }
    if (op === 5 || op === 7) pc = v.getUint32(pc + 4)
    else if (op === 10) pc += 20
    else if (op === 16) pc += [0, 1, 2, 10, 11].includes((word >>> 18) & 255) ? 12 : 8
    else pc += 4
  }
  return null
}

// charge is the fraction of a full charge. For two-strength throws and
// missiles, 1 selects the smash version. Speeds are in SM64 units per
// world frame (two Melee frames), the radius is in SM64 units.
export function article(bytes, id, kind, charge = 0) {
  if (!bytes || !Object.hasOwn(slots, id) || !Object.hasOwn(slots[id], kind)) return {}
  try {
    const h = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const n = h.getUint32(4),
      table = 32 + n + 4 * h.getUint32(8)
    const root = h.getUint32(table)
    const v = new DataView(bytes.buffer, bytes.byteOffset + 32, n)
    if (n + 32 > bytes.byteLength || table + 8 > h.getUint32(0)) return {}
    const u = (p) => v.getUint32(p)
    const fields = u(root + 4),
      list = u(root + 0x48)
    const [index, initial = 0] = slots[id][kind]
    const item = u(list + 4 * index),
      attrs = u(item + 4),
      states = u(item + 12)
    if (!list || !item || !states) return {}
    const a = (offset) => v.getFloat32(attrs + offset)
    const f = (offset) => v.getFloat32(fields + offset)
    const q = Math.max(0, Math.min(1, charge))
    const mix = (offset, t = q) => a(offset) + (a(offset + 4) - a(offset)) * t
    let state = initial
    const charged = kind === 'charge' || kind === 'shadow'
    if (charged) state = 1 + Math.floor(q * 7)
    if (kind === 'missile' && q === 1) state = 1
    const hit = firstHit(v, u(states + 16 * state + 12))
    if (!hit) return {}

    // Some firing routines replace values from the command at launch.
    let speed
    if (charged) {
      speed = mix(8)
      if (kind === 'shadow') speed *= 0.5 + 0.5 * q
    } else if (kind === 'arrow') {
      speed = mix(4)
      hit.damage = Math.trunc(mix(12))
    } else if (kind === 'boomerang') speed = f(q === 1 ? 0x20 : 0x24)
    else if (kind === 'laser') speed = f(0x14)
    else if (kind === 'needle') {
      speed = a(8)
      if (a(0) > 0 && a(0) <= 120) hit.life = Math.ceil(a(0) / 2)
    } else if (kind === 'vanish') {
      hit.speed = 0
      hit.life = 7
    } else if (kind === 'missile') speed = a(state === 1 ? 0x2c : 0x0c)
    else if (kind === 'ice') {
      speed = a(0x10)
      hit.damage = Math.trunc(speed * u(attrs + 0x30)) + u(attrs + 0x2c)
    } else if (kind === 'electric') speed = a(id === 'Pk' || id === 'Pc' ? 8 : 4)
    else if (kind === 'fire') {
      if (id === 'Ns' || id === 'Lc') speed = f(0x2c)
      else if (id === 'Kp' || id === 'Lz')
        speed = mix(8, 0.5) // midpoint of the random flame interval
      else if (id === 'Zd') {
        // Din's Fire travels as one item, then spawns the damaging burst.
        hit.damage = Math.trunc(a(12) + q * a(0) * a(16))
        hit.radius *= mix(4)
        speed = v.getFloat32(u(u(list) + 4) + 0x14)
      } else speed = a(0)
    }
    if (!(hit.damage > 0 && hit.damage <= 99 && hit.radius > 0 && hit.radius <= 360 && hit.angle <= 361))
      return {}
    if (speed > 0 && speed <= 12) hit.speed = speed * 20
    return hit
  } catch {
    // An older or incomplete local item table can fall back per projectile.
    return {}
  }
}
