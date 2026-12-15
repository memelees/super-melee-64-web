// Spatial controls adapted from the supplied m3d_move.c, m3d_item.c
// and m3d_combat_rules.h. Positions in the browser use 10 course units
// per fighter unit and one world step takes two fighter frames.
const deg = Math.PI / 180
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v))
const cone = Math.cos(30 * deg)

export function candidate(m, shot) {
  const x = shot?.x ?? m.x,
    y = shot?.y ?? m.y + 80,
    z = shot?.z ?? m.z
  const yaw = shot ? Math.atan2(shot.vx, shot.vz) : m.yaw
  let best = null,
    score = Infinity
  for (const target of m.targets()) {
    const dx = target.x - x,
      dz = target.z - z,
      len = Math.hypot(dx, dz)
    if (len < 10 || len > (shot ? 4000 : 400) || Math.abs(target.y + 80 - y) > (shot ? 800 : 240)) continue
    const dot = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / len
    if (dot < cone) continue
    const value = shot ? (1 - dot) * 1000 + len * 0.0025 : len * (0.6 + (0.4 * (1 - dot)) / (1 - cone))
    if (value >= score || m.blocked?.(x, y, z, target.x, target.y + 80, target.z)) continue
    best = target
    score = value
  }
  return best
}

// Lock on the first moving frame. Only the horizontal angle changes.
// The final 25 fighter units ease out the steering applied over the first 100.
export function guide(m, s) {
  const speed = Math.hypot(s.vx, s.vz)
  if (speed < 5 || s.distance >= 1000) return
  if (!s.age) {
    s.target = candidate(m, s)
    s.distance = 0
  }
  const t = m.track ? m.track(s.target) : s.target
  if (!t) return
  const dx = t.x - s.x,
    dz = t.z - s.z
  if (dx * s.vx + dz * s.vz <= 0 || m.blocked?.(s.x, s.y, s.z, t.x, t.y + 80, t.z)) {
    s.target = null
    return
  }
  const yaw = Math.atan2(s.vx, s.vz)
  const turn = 2 * Math.min(4 * deg, speed / 2000) * clamp((1000 - s.distance) / 250, 0, 1)
  const next = yaw + clamp(angle(Math.atan2(dx, dz) - yaw), -turn, turn)
  s.vx = Math.sin(next) * speed
  s.vz = Math.cos(next) * speed
  s.distance += speed
}

// Resolve DI once, at the end of hitlag. Normalize stick plus vertical
// modifier and rotate knockback in the fighter's launch plane.
export function influence(m, c) {
  const speed = Math.hypot(m.vx, m.vy, m.vz)
  if (speed < 1 || (!c.mag && !c.mod)) return
  const yaw = m.launchYaw ?? m.yaw
  const h = m.vx * Math.sin(yaw) + m.vz * Math.cos(yaw)
  const x = c.x * Math.sin(yaw) + c.z * Math.cos(yaw)
  const cross = (h * c.mod - m.vy * x) / (speed * Math.max(1, Math.hypot(x, c.mod)))
  const pitch = Math.atan2(m.vy, h) + 18 * deg * cross * Math.abs(cross)
  m.vy = Math.sin(pitch) * speed
  m.vx = Math.sin(yaw) * Math.cos(pitch) * speed
  m.vz = Math.cos(yaw) * Math.cos(pitch) * speed
}
