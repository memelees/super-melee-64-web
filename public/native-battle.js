// The native bridge writes scalar values into one private, bounded transfer
// buffer. The codec below converts its 60 Hz displacements into a 30 Hz course
// step. Only the existing duel and actor protocols cross a browser boundary.
import { environment, environmentAfter } from './environment.js'
import { POSE as P } from './moves.js'

// Player_SetPlayerCharacter takes an external ID, while Fighter.kind uses
// an internal ID. Both differ from the character-select menu's row order.
const forms = 'Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp Nn Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe'.split(' ')
const characters = 'Ca Dk Fx Gw Kb Kp Lk Lg Mr Ms Mt Ns Pe Pk Pp Pr Ss Ys Zd Sk Fc Cl Dr Fe Pc Gn'.split(' ')
const added = 'Wf Dd Lz Lc Sn De Ts'.split(' ')
for (const [i, name] of added.entries()) {
  forms[33 + i] = name
  characters[34 + i] = name
}
export const characterId = (id) => characters.indexOf(id)
const visuals = {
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
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
function pad(c) {
  return (
    (c.attack ? 0x100 : 0) |
    (c.special ? 0x200 : 0) |
    (c.jump ? 0x400 : 0) |
    (c.shield || c.dodge ? 0x20 : 0) |
    (c.grab ? 0x10 : 0) |
    (c.up ? 8 : 0) |
    (c.down || (c.dodge && c.mag < 0.28) ? 0x40 : 0)
  )
}

// Preserve the coarse move type for network grabs, defenses and fallback
// clients. The exact index (including angled attacks) drives the skeleton.
function animationMap(factory) {
  const map = new Map()
  for (const pose of Object.values(P)) {
    for (const direction of [0, 2, -2, 1, -1]) {
      const clip = factory.move(pose, direction)
      if (!clip || map.has(clip.index)) continue
      const dir = !direction && [P.tilt, P.smash, P.throw].includes(pose) ? 2 : direction
      map.set(clip.index, [pose, dir])
    }
  }
  return (animation, grounded, shield) => {
    if (shield) return [P.shield, 0]
    if (map.has(animation)) return map.get(animation)
    const name = factory.animation(animation)?.clip || ''
    if (name.startsWith('AttackS')) return [name[7] === '4' ? P.smash : P.tilt, 2]
    if (name.startsWith('Attack')) return [P.jab, 0]
    if (name.startsWith('Walk')) return [P.walk, 0]
    if (name.startsWith('Run')) return [P.run, 0]
    if (name.startsWith('Landing')) return [P.land, 0]
    if (name.startsWith('Squat')) return [P.crouch, 0]
    if (name.startsWith('Damage')) return [P.hit, 0]
    if (name.startsWith('Special')) {
      const dir = /Hi/.test(name) ? 1 : /Lw/.test(name) ? -1 : /Special(Air)?S/.test(name) ? 2 : 0
      return [grounded ? P.special : P.airspecial, dir]
    }
    return [grounded ? P.idle : P.fall, 0]
  }
}

function validate(out, id) {
  if (out.length !== 256 || out[16] !== 1) return false
  const kind = forms[out[17]]
  if (id !== kind && !(id === 'Zd' && kind === 'Sk') && !(id === 'Sk' && kind === 'Zd')) return false
  for (let i = 17; i < 32; i++) if (!Number.isFinite(out[i])) return false
  if (!Number.isInteger(out[19]) || out[19] < -1 || out[19] > 1023) return false
  if (Math.hypot(out[21], out[22], out[23]) > 100) return false
  return [out[29], out[30]].every((n) => Number.isInteger(n) && n >= 0 && n <= 8)
}

function capsule(out, i, x, y, z, source) {
  for (let n = i; n < i + 19; n++) if (!Number.isFinite(out[n])) return null
  if (out[i + 8] <= 0 || out[i + 8] > 60 || out[i + 9] < 0 || out[i + 9] > 127 || !source) return null
  const both = !out[i + 15] && !out[i + 16]
  return {
    source,
    index: out[i + 17],
    owner: +(out[i + 18] === 1),
    rehit: out[i + 19],
    flags: out[i + 1] & 63,
    ax: x + out[i + 2] * 10,
    ay: y + out[i + 3] * 10,
    az: z + out[i + 4] * 10,
    bx: x + out[i + 5] * 10,
    by: y + out[i + 6] * 10,
    bz: z + out[i + 7] * 10,
    radius: clamp(out[i + 8] * 10, 2, 360),
    damage: out[i + 9],
    angle: out[i + 10],
    growth: out[i + 11],
    fixed: out[i + 12],
    base: out[i + 13],
    element: out[i + 14],
    ground: both || !!out[i + 15],
    air: both || !!out[i + 16],
  }
}

// If the optional module cannot drive this fighter, stop calling it and
// resume the ordinary browser controls on that same frame.
export function nativeBattle(instance, id, factory, serial, play, costume = 0) {
  const player = characters.indexOf(id)
  if (!instance?._battleBuffer || !instance?._battleStep || player < 0 || !factory.animation) return null
  const classify = animationMap(factory)
  const scratch = [new Float32Array(256), new Float32Array(256)]
  const identities = new Map()
  let disabled = false,
    reset = true,
    cameraYaw,
    age = 0,
    lastMotion
  function restart(continueForm = false) {
    // A new costume or course resets the fighter. Zelda and Sheik share
    // the same ongoing match, including the special's recovery animation.
    reset = !continueForm
    // A projectile can outlive a warp in the isolated fighter scene.
    // Do not bring it into the next course when local control returns.
    for (const item of identities.values()) item.done = true
    lastMotion = undefined
    cameraYaw = undefined
  }
  function step(m, view, c, hits, world) {
    if (disabled || instance.networkFailed) return false
    const facingX = Math.sin(m.yaw),
      facingZ = Math.cos(m.yaw)
    // Older course builds report the processed stick magnitude and yaw,
    // but only the raw keyboard axes. Preserve the walk modifier there.
    const gain = c.mag / (Math.hypot(c.stickX, c.stickY) || 1)
    const right = view[29] ?? c.stickX * gain,
      forward = view[30] ?? c.stickY * gain
    if (Number.isFinite(view[28])) cameraYaw = view[28]
    else if (c.mag > 0.01) cameraYaw = c.yaw - Math.atan2(right, -forward)
    else cameraYaw ??= m.yaw - Math.PI
    let dx = 0,
      dy = 0,
      dz = 0,
      grounded = m.grounded,
      percent = m.percent
    const height = clamp((m.y - m.floorY) * 0.1, 0, 240)
    // Buffer both ticks before any calls into SM64. A failed second native
    // tick must not leave a duplicate strike when browser controls take over.
    try {
      const ptr = instance._battleBuffer()
      if (!Number.isInteger(ptr) || ptr <= 0 || ptr % 4) throw Error('Missing battle buffer')
      const base = ptr >>> 2
      for (let sub = 0; sub < 2; sub++) {
        const heap = instance.HEAPF32
        heap.fill(0, base + 16, base + 256)
        heap.set(
          [
            +(reset && !sub),
            player,
            costume,
            pad(c),
            right,
            forward,
            facingX,
            facingZ,
            Math.max(0, height + dy),
            +grounded,
            sub ? dx * facingX + dz * facingZ : (view[7] * facingX + view[9] * facingZ) / 20,
            sub ? dy : view[8] / 20,
            percent,
            sub,
            cameraYaw,
            0,
          ],
          base,
        )
        environment(instance, view, c, sub, dy)
        instance._battleStep(ptr)
        environmentAfter(instance, view, c, sub)
        // A step can grow Wasm memory, invalidating every previous view.
        const state = instance.HEAPF32.subarray(base, base + 256)
        if (!validate(state, id)) throw Error('Unsupported fighter or native state')
        scratch[sub].set(state)
        dx += state[21]
        dy += state[22]
        dz += state[23]
        grounded = !!state[25]
        percent = clamp(state[28], 0, 999)
      }
    } catch (error) {
      disabled = true
      // A native special or roll has no matching browser move script.
      // Re-enter a free action before the fallback processes this input.
      m.motion = undefined
      m.nativeScene = undefined
      m.pose = m.grounded ? P.idle : P.fall
      m.frame = m.direction = 0
      m.animation = undefined
      m.nativeEffects = []
      console.warn('Using browser fighter controls for ' + id + '.', error.message)
      return false
    }
    if (instance._battleSync && instance._battleNet) {
      m.nativeScene = instance
      m.nativeReset = reset
      m.nativeKind = scratch[1][17]
      m.nativeCharacter = player
      m.nativePad = pad(c)
      m.nativeX = right
      m.nativeY = forward
      m.capFlags = (view[31] & 4096 ? 1 : 0) | (view[24] ? 2 : 0) | (view[31] & 2048 ? 4 : 0)
    }
    reset = false
    age++
    for (const [key, item] of identities) if (age - item.at > 90) identities.delete(key)
    for (const item of identities.values()) if (m.consumed.includes(item.source)) item.done = true
    const out = scratch[1]
    const [pose, direction] = classify(out[19], grounded, !!out[26])
    const changed = out[18] !== lastMotion
    if (changed) {
      if ([P.jab, P.jab2, P.jab3, P.dashattack, P.tilt, P.smash, P.aerial].includes(pose)) play('attack')
      else if ([P.special, P.airspecial].includes(pose)) play('special')
      else if ([P.jump, P.doublejump, P.walljump].includes(pose)) play('jump')
      else if (pose === P.grab) play('grab')
      else if (pose === P.shield) play('block')
      lastMotion = out[18]
    }
    m.motion = out[18]
    m.pose = pose
    m.direction = direction
    m.animation = factory.animation(out[19]) ? out[19] : undefined
    m.frame = out[19] === -1 && out[26] ? 100 : clamp(out[20], 0, 16000)
    m.launched = !grounded && (m.grounded || (pose === P.doublejump && changed)) && dy > 0
    m.grounded = grounded
    m.vx = 10 * dx
    // Native landing snaps to the local plane. The course resolves its
    // own floor correction and must not interpret that snap as a jump.
    m.vy = grounded ? 0 : 10 * dy
    m.vz = 10 * dz
    if (Math.hypot(out[24], out[31]) > 0.01) m.yaw = Math.atan2(out[24], out[31])
    m.shield = +!!out[26]
    m.reflect = !!(out[15] & 1)
    m.absorb = !!(out[15] & 2)
    // The counter and ordinary guard share the same native shield flag.
    m.counter = !!(out[15] & 4) && !m.shield && ['Ms', 'Fe', 'Pe'].includes(id)
    m.invincible ||= !!out[27]
    m.percent = percent
    m.transform = forms[out[17]] !== id
    let x = m.x,
      y = m.y,
      z = m.z
    for (const state of scratch) {
      let hidden = 0
      for (let i = 32; i < 32 + state[29] * 20; i += 20) {
        const key = state[i]
        if (!Number.isInteger(key) || key <= 0) continue
        if (!identities.has(key)) identities.set(key, { source: serial() })
        const item = identities.get(key)
        item.at = age
        if (!item.done) {
          const h = capsule(state, i, x, y, z, item.source)
          if (!h) continue
          if (world(h, hits) && h.flags & 1) item.done = true
          if (h.flags & 2) m.pound = true
        }
        // Native owners 0 and 1 are the fighter and partner. Owners 2+
        // index the visible items on this tick, even after a wall impact.
        const owner = state[i + 18]
        if (item.done && owner >= 2 && owner < 10) hidden |= 1 << (owner - 2)
      }
      if (state === out) {
        m.nativeEffects = []
        for (let slot = 0; slot < state[30]; slot++) {
          if (hidden & (1 << slot)) continue
          const i = 192 + 8 * slot
          const kind = visuals[state[i]]
          // Lucas's charging ice and Sonic's spring have a visible object
          // before they have any hit radius. This size is visual only.
          const radius = state[i + 7] || (state[i] === 266 ? 2 : state[i] === 277 ? 3 : 0)
          if (!kind || !(radius > 0)) continue
          m.nativeEffects.push({
            kind,
            x: x + 10 * state[i + 1],
            y: y + 10 * state[i + 2],
            z: z + 10 * state[i + 3],
            vx: state[i + 4],
            vy: state[i + 5],
            vz: state[i + 6],
            radius: Math.min(255, 10 * radius),
          })
        }
      }
      x += 10 * state[21]
      y += 10 * state[22]
      z += 10 * state[23]
    }
    return true
  }
  return { step, restart }
}
