// Course coordinates use ten units per Melee unit and two fighter steps
// per course tick. Heights refer to the current tick's starting feet.
export const WATER = 512
export const WING_CAP = 32768
export const WING_FADING = 65536
const RIDING = 1024 | 2048 // Shell and wing flight
const METAL = 4096
const CAP_MANAGED = 8192
const VANISH = 16384

export function environment(instance, view, c, sub, dy) {
  if (!instance._battleEnvironment || view.length < 41) return
  const ptr = instance._battleEnvironment()
  if (!Number.isInteger(ptr) || ptr <= 0 || ptr % 4) throw Error('Missing traversal buffer')
  const i = ptr >>> 2
  const env = instance.HEAPF32.subarray(i, i + 16)
  if (env.length !== 16) throw Error('Invalid traversal buffer')
  env.fill(0)
  const flags = view[31] | CAP_MANAGED | (view[24] ? VANISH : 0)
  const wet = flags & WATER
  // Wearing a cap is independent of the legacy, hosted SM64 flight
  // action. Melee keeps the jump button and can still start aerials.
  const wing = !!(flags & WING_CAP) && !(flags & (WATER | RIDING | METAL))
  env[0] = flags & ~(WING_CAP | WING_FADING)
  env[14] = +wing
  // While CoopDX steers a shell or the wing cap, keep the hosted Melee
  // pose but do not feed those same controls to the combat callbacks.
  if (flags & RIDING) {
    const base = instance._battleBuffer() >>> 2
    instance.HEAPF32.fill(0, base + 3, base + 6)
  }
  if (wet) env[1] = (view[32] - view[1]) * 0.1 - dy
  if (wet || wing) {
    env[2] = (c.up ? 0x10000 : 0) | (c.down ? 0x20000 : 0)
  }
  // A contact or a cannon release is an impulse, never a continuous force.
  if (!sub) {
    env[3] = flags & METAL ? 0 : view[33]
    env[7] = view[34]
    if (env[3]) env[11] = 24
  }
  env[4] = view[16]
  env[5] = view[17]
  env[6] = view[38] > 0 ? Math.max(0, view[38] * 0.1 - dy) : 0
  env[8] = view[35] * 0.05
  env[9] = view[36] * 0.05
  env[10] = view[37] * 0.05
  env[12] = +(!!env[4] || !!env[5])
  view[39] = 1
  view[40] = +(!wet && !wing && c.jump && c.up) // Earlier course builds
}

// A coin heal or a capped percent can hide an underwater hit. Consume
// the two native damage samples before CoopDX advances its air meter.
export function environmentAfter(instance, view, c, sub) {
  if (!instance._battleEnvironment || view.length < 42 || !(view[31] & WATER)) return
  const index = instance._battleEnvironment() >>> 2
  const damage = instance.HEAPF32[index + 15]
  if (!sub) view[41] = 0
  if (Number.isFinite(damage) && damage > 0) view[41] += Math.min(999, damage)
}
