import { guide } from './aim.js'
import { POSE as P } from './moves.js'
// The animation scripts author contact windows. Fighter callbacks also
// start articles, change velocity and branch on inputs, often with no
// melee hitbox at all. Keep those policies separate from the DAT reader.

const family = { Dr: 'Mr', Fc: 'Fx', Wf: 'Fx', Gn: 'Ca', Pc: 'Pk', Cl: 'Lk', Fe: 'Ms', Lc: 'Ns' }
const clamp = (v, l, h) => Math.max(l, Math.min(h, v))
const normalAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// Speed, radius, damage, elevation, knockback scaling, base and lifetime
// for callbacks without an item descriptor in the roster import.
const fallback = {
  needle: [80, 20, 3, 0, 34, 24, 15],
  vanish: [0, 102, 12, 90, 60, 80, 7],
  laser: [128, 19, 3, 0, 0, 0, 24],
  fire: [46, 42, 6, 50, 25, 30, 48],
  arrow: [71, 26, 7, 361, 55, 20, 50],
  boomerang: [57, 42, 9, 65, 55, 35, 62],
  electric: [53, 36, 7, 55, 25, 34, 54],
  missile: [62, 43, 12, 45, 82, 40, 55],
  bomb: [21, 38, 10, 70, 75, 48, 38],
  charge: [72, 42, 6, 361, 65, 20, 53],
  turnip: [45, 37, 9, 60, 50, 35, 43],
  shadow: [59, 48, 5, 361, 63, 25, 64],
  ice: [41, 38, 5, 50, 60, 10, 45],
  star: [56, 44, 10, 50, 60, 30, 42],
  wind: [48, 47, 5, 55, 55, 25, 35],
  sword: [72, 27, 6, 45, 30, 25, 55],
}

function article(m, serial, kind, opts = {}) {
  if (m.shots.length >= 12) return
  const [speed, radius, damage, angle, growth, base, life] = fallback[kind]
  const fromDisc = m.item?.(kind, opts.charge || 0) || {}
  const d = {
    speed,
    radius,
    damage,
    angle,
    growth,
    base,
    life,
    gravity: 0,
    vy: 0,
    element: 0,
    fixed: 0,
    ...opts,
    ...fromDisc,
  }
  const sn = Math.sin(m.yaw),
    cos = Math.cos(m.yaw)
  const dist = d.dist ?? 66
  const scale = fromDisc.damage ? 0 : d.charge || 0
  const vel = d.speed * (1 + scale * 0.35)
  const shot = {
    ...d,
    x: m.x + dist * sn,
    y: m.y + (d.height ?? 89),
    z: m.z + dist * cos,
    vx: sn * vel,
    vz: cos * vel,
    kind,
    age: 0,
    source: serial(),
    damage: d.damage + (fromDisc.damage ? 0 : d.bonus || 0),
    radius: d.radius * (1 + 0.8 * scale),
  }
  if (kind === 'vanish') shot.kind = 'spark'
  if (kind === 'needle' && m.airStart) {
    shot.vx *= Math.SQRT1_2
    shot.vz *= Math.SQRT1_2
    shot.vy = -vel * Math.SQRT1_2
  }
  m.shots.push(shot)
}

export function advanceShots(m, world, hits, play) {
  const keep = []
  for (const s of m.shots) {
    if (m.consumed?.includes(s.source)) continue
    const { x: ax, y: ay, z: az } = s
    if (!s.slide && s.kind !== 'bomb' && s.kind !== 'boomerang') guide(m, s)
    s.age++
    if (s.kind === 'boomerang' && s.age > 17) {
      const dx = m.x - s.x,
        dz = m.z - s.z,
        dist = Math.hypot(dx, dz)
      if (dist < 70) continue
      s.vx = (dx * 62) / dist
      s.vz = (dz * 62) / dist
      s.vy = (m.y + 78 - s.y) * 0.19
    }
    s.vy -= s.gravity
    s.x += s.vx
    s.y += s.vy
    s.z += s.vz
    const ground = m.floorAt?.(s.x, Math.max(s.y, ay) + 70, s.z) ?? m.floorY
    if (s.y - s.radius < ground && s.vy <= 0 && s.kind !== 'spark') {
      if (s.bounce) {
        s.vy = s.bounce
        s.y = ground + s.radius
      } else if (s.slide) {
        s.vy = 0
        s.y = ground + s.radius
      } else if (s.kind === 'bomb') s.life = s.age
      else continue
    }
    if (s.kind === 'bomb' && s.age === s.life) {
      s.radius *= 2.5
      play('hit')
    }
    const hit = {
      source: s.source,
      flags: 1,
      ax,
      ay,
      az,
      bx: s.x,
      by: s.y,
      bz: s.z,
      damage: s.damage,
      angle: s.angle,
      growth: s.growth,
      fixed: s.fixed,
      base: s.base,
      radius: s.radius,
      element: s.element,
      air: true,
      ground: true,
    }
    if (!world(hit, hits) && s.age < s.life) keep.push(s)
  }
  m.shots = keep
}

// One call per 60 Hz fighter tick. An airborne move can take different
// branches and use different action scripts from its grounded counterpart.
export function specialTick(ctx) {
  const { m, c, a, move, script, advance, endMove, along, lift, drift, drag, serial, data, world, hits } = ctx
  const id = m.id,
    f = family[id] || id,
    dir = m.direction,
    phase = m.phase,
    t = m.frame
  const elapsed = m.specialTime++
  const held = c.special,
    air = m.airStart
  let duration = script?.cancel || move?.duration || 22
  const fire = (kind, options) => article(m, serial, kind, options)
  const has = (p) =>
    ctx.factory.move(
      (air ? [P.airspecial, P.airspecial2, P.airspecial3] : [P.special, P.special2, P.special3])[p],
      dir,
    )
  const next = (p) => {
    if (has(p)) advance(p)
    else endMove()
  }
  const finished = () => t + 1 >= duration
  const emitAt = (fallback) => script?.releases[0] ?? script?.vars.find((v) => v.value > 0)?.frame ?? fallback
  const hold = (cap = 60, min = 1) => {
    if ((held && m.holdTicks < cap) || m.holdTicks < min) {
      m.holdTicks++
      m.charge = m.holdTicks / cap
      if (finished()) m.frame = -1
      return true
    }
    return false
  }
  const dash = (speed) => {
    along(speed)
    m.vy = 0
  }
  function body(damage, radius = 76, angle = 50, base = 32, growth = 82, flags = 0, offset = 40) {
    if (!m.specialSource) m.specialSource = serial()
    const sn = Math.sin(m.yaw),
      cs = Math.cos(m.yaw)
    const bx = m.x + sn * offset,
      by = m.y + 76,
      bz = m.z + cs * offset
    world(
      {
        source: m.specialSource,
        // Traveling body attacks launch along their sweep even when
        // the sender has already passed the victim by the next packet.
        flags: flags | (Math.hypot(m.vx, m.vz) > 32 ? 4 : 0),
        ax: bx - m.vx * 0.5,
        ay: by - m.vy * 0.5,
        az: bz - m.vz * 0.5,
        bx,
        by,
        bz,
        radius,
        damage,
        angle,
        growth,
        fixed: 0,
        base,
        element: 0,
        ground: true,
        air: true,
      },
      hits,
    )
  }
  if (!elapsed) {
    m.specialSource = 0
    m.shootAgain = false
  }
  if (elapsed > 370) {
    endMove()
    return true
  }
  if (m.grounded) drag(a.friction * 20)

  if (dir === 0) {
    switch (f) {
      case 'Mr':
      case 'Lg':
        if (t === emitAt(14)) fire('fire', f === 'Lg' ? {} : { gravity: 2.4, bounce: 14, vy: -3 })
        break
      case 'Fx':
        if (id === 'Wf' && !air) {
          if (t === 10) fire('laser', { damage: 7, base: 25, angle: 42 })
          break
        }
        if (!phase && finished()) next(1)
        if (phase === 1) {
          if (t === emitAt(2)) fire('laser')
          if (finished()) {
            if (held && elapsed < 175) advance(1)
            else next(2)
          }
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Pk':
        if (t === emitAt(18)) fire('electric', { vy: -12, gravity: 4, slide: true })
        break
      case 'Lk':
      case 'Ss':
      case 'Mt':
      case 'Dk':
      case 'Ms':
      case 'Dd':
        if (!phase) {
          const ready = f === 'Lk' ? 16 : duration
          if (t + 1 >= ready) next(1)
        } else if (phase === 1 && !(f === 'Ss' && air)) {
          if (!hold(f === 'Dk' ? 110 : 60, 2)) next(2)
        } else {
          const shot =
            f === 'Lk' ? 'arrow' : f === 'Mt' ? 'shadow' : f === 'Ss' ? 'charge' : f === 'Dd' ? 'star' : null
          if (shot && t === (f === 'Mt' ? 8 : f === 'Dd' ? 7 : 1)) {
            fire(shot, {
              charge: m.charge,
              gravity: f === 'Lk' ? 0.62 : 0,
              bonus: Math.round(m.charge * (f === 'Lk' ? 10 : 18)),
            })
            if (f === 'Mt' || f === 'Ss') along(-12 * m.charge)
          }
          if (finished()) endMove()
        }
        return true
      case 'Kp':
      case 'Lz':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          if (t % 6 === 0)
            fire('fire', { life: 7, radius: 34, speed: 39, damage: 2, base: 9, angle: 45, vy: -3 })
          if (finished()) {
            if (held && elapsed < 170) advance(1)
            else next(2)
          }
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Kb':
      case 'De':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          body(0, 102, 0, 0, 0, 16, 112)
          if (finished()) {
            if (held && elapsed < 140) advance(1)
            else next(2)
          }
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Pr':
        if (!phase) {
          if (finished()) next(1)
        } else if (phase === 1 && !m.triggered) {
          if (!hold(70, 4)) m.triggered = true
        } else if (phase === 1) {
          along(48 + 48 * m.charge)
          body(8 + Math.round(10 * m.charge))
          if (finished()) next(2)
        } else if (finished()) endMove()
        return true
      case 'Sn':
        if (!phase) {
          if (finished()) next(1)
          return true
        }
        if (phase === 1) {
          if (t < 10) {
            m.vy = 5
            m.grounded = false
            return false
          }
          if (t === 10) {
            let best = 1000
            m.aimPitch = -0.15
            for (const target of m.targets()) {
              const dx = target.x - m.x,
                dz = target.z - m.z
              const theta = Math.atan2(dx, dz),
                range = Math.hypot(dx, dz)
              if (range >= best || Math.abs(normalAngle(theta - m.yaw)) > 1.25) continue
              m.aimYaw = theta
              m.aimPitch = clamp((target.y - m.y) / Math.max(range, 1), -0.7, 0.7)
              best = range
            }
          }
          m.yaw = m.aimYaw
          along(82)
          m.vy = 82 * m.aimPitch
          body(10, 80, 55, 50, 70)
          if (t >= 30 || m.hitlag || (m.specialSource && m.connectedSource === m.specialSource)) {
            lift(24)
            along(-10)
            next(2)
          }
          return false
        }
        break
      case 'Ys':
        if (t >= 16 && t <= 22 && !script?.events.length) body(0, 85, 0, 0, 0, 16, 145)
        break
      case 'Ns':
        if (!phase && finished()) next(1)
        else if (phase === 1 && !hold(60, 4)) next(2)
        else if (phase === 2) {
          if (t === 4)
            fire('fire', {
              life: 5,
              speed: 30,
              dist: 180 + 320 * m.charge,
              radius: 86 + 52 * m.charge,
              damage: 8 + 12 * m.charge,
              base: 55,
            })
          if (finished()) endMove()
        }
        return true
      case 'Pp':
        if (t === 15) fire('ice', { slide: true, gravity: 3 })
        break
      case 'Pe':
        m.counter = t >= 8 && t < 35
        break
      case 'Sk':
        if (!phase && finished()) {
          m.needles = 1
          next(1)
        } else if (phase === 1) {
          if (!held || m.needles >= 6) next(2)
          else if (finished()) {
            m.needles++
            advance(1)
          }
        } else if (phase === 2) {
          if (t % 3 === 2 && t < 3 * m.needles)
            fire('needle', { dist: (air ? 70 : 80) * a.scale, height: (air ? 60 : 80) * a.scale })
          if (finished()) endMove()
        }
        return true
      case 'Zd':
        m.reflect = t >= 4 && t < 30
        break
    }
  } else if (dir === 2) {
    switch (f) {
      case 'Fx':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          dash(id === 'Wf' ? 178 : 152)
          body(id === 'Wf' ? 12 : 7, 71, id === 'Fc' ? 270 : 55)
          if (finished()) next(2)
        } else if (phase === 2) {
          if (!t) along(20)
          if (finished()) endMove(air)
        }
        return phase === 2
      case 'Mr':
        m.reflect = t >= 6 && t <= 22
        if (air && t === 9) m.vy = 12
        break
      case 'Lk':
        if (t === emitAt(5)) fire('boomerang')
        break
      case 'Ss':
        if (t === emitAt(22)) fire('missile')
        break
      case 'Ns':
        if (t === emitAt(20)) fire('fire', { gravity: air ? 1.2 : 0, vy: air ? -10 : 0, life: 21 })
        break
      case 'Ca':
        if (!phase) {
          if (t >= 15) {
            along(data.extra(0x1c, 3.18) * 20)
            if (
              m.hitlag ||
              t >= 31 ||
              m.targets().some((o) => Math.hypot(o.x - m.x, o.y - m.y, o.z - m.z) < 175)
            )
              next(1)
          }
        } else if (finished()) endMove(air)
        return true
      case 'Sn':
      case 'Pk':
      case 'Lg':
      case 'Ys':
        if (!phase && !(f === 'Sn' && air)) {
          if (f === 'Ys' ? finished() : !hold(55, 9)) next(1)
          return true
        }
        if (phase < 2) {
          if (!t && (f === 'Pk' || f === 'Lg')) lift(8)
          along((f === 'Ys' ? 48 : 62) + m.charge * 42)
          if (f === 'Sn' && !script?.events.length) body(10, 79)
          if (t >= Math.min(duration - 1, 30)) {
            if (has(2)) next(2)
            else endMove()
          }
          return f === 'Sn' || f === 'Ys' || t > 17
        }
        break
      case 'Ms':
        if (c.pressSpecial && t > 3) m.shootAgain = true
        if (t > 12 && m.shootAgain && phase < 2) {
          m.shootAgain = false
          next(phase + 1)
          return true
        }
        if (t < 10) along(14)
        break
      case 'Zd':
        if (!phase && finished()) next(1)
        else if (phase === 1 && !hold(52, 4)) {
          fire('fire', { dist: 154 + 560 * m.charge, life: 4, radius: 132, speed: 0, damage: 14, base: 58 })
          next(2)
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Pe':
      case 'Dd':
      case 'Lz':
      case 'Ts':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          if (!t) {
            lift(f === 'Dd' ? 32 : 7)
          }
          along(f === 'Lz' ? 78 : 57)
          if (!script?.events.some((e) => e.damage)) body(11)
          if (f === 'Pe' && (m.hitlag || (m.specialSource && m.connectedSource === m.specialSource))) {
            lift(30)
            along(-27)
            next(2)
            return true
          }
          if (finished() || m.hitlag) {
            if (has(2)) next(2)
            else endMove()
          }
        } else if (phase === 2 && finished()) endMove()
        return phase !== 1 || f === 'Dd'
      case 'Kp':
        if (t === 16 && !script?.events.length) body(0, 87, 0, 0, 0, 16, 95)
        break
      case 'Sk':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          const length = 185 + 50 * Math.cos(t * 0.55)
          body(3, 53, 75, 22, 42, 0, length)
          if (!held || elapsed > 170) next(2)
          else if (finished()) advance(1)
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Mt':
        m.reflect = t >= 10 && t <= 26
        break
      case 'Pp':
        if (t >= 12 && t <= 52) along(32)
        break
      case 'De':
        if (t === 26) fire('star', { vy: 10, gravity: 1.6 })
        break
      case 'Pr':
        if (t === 11) {
          along(46)
          if (air) m.vy = 13
        }
        break
    }
  } else if (dir === 1) {
    // Delay launch through the authored startup. For directional recoveries,
    // the XZ stick and the two independent vertical modifiers form a unit vector.
    if (f === 'Pp') {
      if (!phase && finished()) {
        lift(65)
        along(18)
        next(1)
      } else if (phase === 1 && finished()) next(2)
      else if (phase === 2 && finished()) endMove(true)
      return true
    }
    if (f === 'Sk') {
      if (!phase) {
        if (!m.grounded) m.vy = Math.max(-3, m.vy * 0.65)
        if (finished()) {
          fire('vanish', { dist: 0, height: 70 })
          const v = c.mod || (!c.mag ? 1 : 0),
            norm = Math.hypot(c.mag, v) || 1
          m.aimPitch = v / norm
          m.aimH = c.mag / norm
          m.aimYaw = c.yaw
          next(1)
        }
        return false
      }
      if (t < 20) {
        m.invincible = true
        along(40 * m.aimH, m.aimYaw)
        m.vy = 40 * m.aimPitch
        if (m.vy > 0) m.grounded = false
        return false
      }
      if (t === 20) {
        m.vy = 0
        along(0)
      }
      if (finished()) endMove(true)
      return true
    }
    if (['Fx', 'Mt', 'Pk', 'Zd', 'Dd', 'Ns'].includes(f)) {
      const travel =
        f === 'Fx' ? Math.round(data.extra(0x68, 30)) : f === 'Pk' ? 9 : f === 'Ns' ? 19 : f === 'Dd' ? 23 : 8
      if (!phase) {
        if (!m.grounded) m.vy = Math.max(-3, m.vy * 0.65)
        if (f === 'Dd' || f === 'Ns') {
          if (finished()) next(1)
          return false
        }
        if (!finished()) return false
        next(1)
        return false
      }
      if ((f === 'Ns' || f === 'Dd') && phase === 1) {
        if (f === 'Ns' && t === 0 && !m.triggered) {
          fire('electric', { vy: 18, life: 18 })
          m.triggered = true
        }
        if (!hold(34, 5)) next(2)
        return false
      }
      if (!t) {
        const q = c.mag > 0.3 ? c.mag : 0,
          vertical = c.mod || (!q ? 1 : 0),
          norm = Math.max(1, Math.hypot(q, vertical))
        m.aimYaw = q ? c.yaw : m.yaw
        m.aimPitch = vertical / norm
        m.aimH = q / norm
      }
      const speed =
        f === 'Fx'
          ? 20 * Math.max(1, data.extra(0x74, 3.8) - Math.max(0, t - 6) * data.extra(0x78, 0.1))
          : f === 'Ns'
            ? 90
            : f === 'Dd'
              ? 58 + 30 * m.charge
              : 107
      m.yaw = m.aimYaw
      along(speed * m.aimH)
      m.vy = speed * m.aimPitch
      if (m.vy > 0) m.grounded = false
      if (['Mt', 'Pk', 'Zd'].includes(f)) m.invincible = true
      if (f === 'Pk') body(4, 67, 60)
      if (t + 1 >= travel) {
        along(7)
        m.vy = 4
        endMove(true)
      }
      return false
    }
    if (f === 'Ts') {
      if (!phase && finished()) {
        lift(38)
        next(1)
      } else if (phase === 1) {
        m.vy = held ? 26 : 17
        drift(c)
        if (finished()) {
          if (elapsed < 80) advance(1)
          else next(2)
        }
      } else if (phase === 2 && finished()) endMove(true)
      return phase === 2
    }
    if (f === 'Ys') {
      if (t === emitAt(5)) fire('star', { vy: 47, gravity: 3 })
      if (finished()) endMove()
      return true
    }
    if (f === 'Pr') {
      if (finished()) endMove()
      return true
    }
    if (f === 'Kb' || f === 'De') {
      if (!phase && finished()) {
        lift(74)
        next(1)
      } else if (phase === 1) {
        if (t > 16) m.vy = -82
        if (f === 'De') body(15, 96, 270)
        if (m.grounded || t > 69) next(2)
      } else if (phase === 2) {
        if (!t) fire(f === 'De' ? 'star' : 'sword', { slide: true })
        if (finished()) endMove()
      }
      return true
    }
    const [launch, vertical, horizontal] = {
      Mr: [3, 72, 15],
      Lg: [5, 83, 4],
      Ca: [12, 77, 15],
      Lk: [6, 55, 21],
      Ms: [5, 80, 14],
      Ss: [3, 70, 8],
      Pe: [6, 64, 15],
      Pp: [7, 61, 16],
      Kp: [5, 52, 22],
      Dk: [3, 41, 32],
      Sn: [2, 86, 6],
      Lz: [8, 75, 16],
    }[f] || [6, 68, 12]
    if (t === launch) {
      lift(vertical)
      along(horizontal)
    }
    if ((f === 'Dk' || f === 'Kp') && t > launch && t < 43) {
      m.vy = Math.max(5, m.vy - 1.3)
      drift(c, 0.4)
      return false
    }
    if (f === 'Pe' && t > 24) {
      m.vy = Math.max(m.vy, -5)
      drift(c)
      if (c.down || finished()) endMove(true)
      return false
    }
    if (f === 'Sn' && t > 15) {
      endMove()
      return true
    }
    if (finished()) endMove(true)
    return true
  } else {
    switch (f) {
      case 'Fx':
      case 'Ns':
        if (f === 'Fx') m.reflect = true
        else m.absorb = true
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          if (f === 'Fx' && c.pressJump) {
            endMove()
            return true
          }
          if (!held) next(2)
          else if (finished()) advance(1)
        } else if (phase === 2 && finished()) endMove()
        if (!m.grounded && elapsed < 6) {
          m.vy = 0
          return false
        }
        return true
      case 'Ms':
      case 'Pe':
        if (id === 'Pe') {
          if (t === 10) fire('turnip', { gravity: 2, vy: 23 })
          break
        }
        m.counter = t >= 5 && t <= (id === 'Fe' ? 27 : 29)
        break
      case 'Pr':
        m.invincible = t < 26
        break
      case 'Sn':
      case 'Ts':
      case 'De':
        if (!phase) {
          if (finished()) next(1)
        } else if (phase === 1) {
          if (!hold(66, 4)) next(2)
        } else {
          if (f !== 'De') {
            along(56 + 54 * m.charge)
            body(7 + 8 * m.charge)
          }
          if (finished()) endMove()
        }
        return true
      case 'Lk':
      case 'Ss':
        if (t === emitAt(15))
          fire('bomb', { gravity: 2, vy: f === 'Ss' ? 0 : 24, speed: f === 'Ss' ? 0 : 26, dist: 35 })
        break
      case 'Ca':
        if (t >= 14 && t < 32) {
          along(69)
          if (air) m.vy = -46
          return false
        }
        break
      case 'Dk':
        if (!phase && finished()) next(1)
        else if (phase === 1 && finished()) {
          if (held) advance(1)
          else next(2)
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Pk':
        if (!phase && finished()) next(1)
        else if (phase === 1) {
          if (!t)
            fire('electric', {
              height: 700,
              vy: -105,
              speed: 0,
              dist: 0,
              life: 7,
              damage: 14,
              base: 53,
              radius: 65,
            })
          if (finished()) next(2)
        } else if (phase === 2 && finished()) endMove()
        return true
      case 'Pp':
        if (t >= 15 && t < 56 && t % 8 === 0) fire('ice', { life: 8, speed: 28 })
        break
      case 'Mr':
      case 'Lg':
        if (t > 6 && t < 40) {
          if (c.pressSpecial) lift(21)
          along(24 * c.mag, c.yaw)
        }
        break
      case 'Kb':
      case 'Kp':
      case 'Ys':
        if (t === 7 && m.grounded) lift(38)
        if (t > 14) {
          m.vy = -84
          m.pound = true
          body(17, 84, 275, 60, 80, 2)
        }
        if (t > 16 && m.grounded) {
          m.pound = true
          endMove()
        }
        return true
      case 'Mt':
        if (t === 15) body(10, 104, 80, 20, 50, 0, 132)
        break
      case 'Zd':
      case 'Sk':
        m.invincible = phase === 1 || t >= duration - 4
        if (!phase && finished()) {
          m.transform = true
          m.sparks.push({ kind: 'reflect', x: m.x, y: m.y + 75, z: m.z, radius: 115, life: 6 })
          endMove()
        }
        if (phase && finished()) endMove()
        return true
      case 'Dd':
        if (t === 15) fire('turnip', { vy: 14, gravity: 2 })
        break
    }
  }
  if (finished()) endMove()
  return true
}
