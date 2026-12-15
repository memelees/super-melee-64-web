// Browser adaptation of Super Melee 64's fixed 2:1 host/fighter bridge.
// One Melee unit is 10 course units. Speeds use course units per world tick.
// The rotating XZ axis follows Smash Royale's m3d_move and combat rules.
import { nativeBattle } from './native-battle.js'
import { WATER } from './environment.js'
import { candidate, influence } from './aim.js'
import { POSE as P } from './moves.js'
import { specialTick, advanceShots } from './specials.js'
const DEG = Math.PI / 180,
  H = 1.25 * 20,
  STICK = 0.2875
const clamp = (v, l, h) => Math.max(l, Math.min(h, v))
const approach = (v, w, d) => v + clamp(w - v, -d, d)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const abs = Math.abs
const normals = [P.jab, P.jab2, P.jab3, P.dashattack, P.smash, P.tilt, P.aerial, P.grab]
const specials = [P.special, P.airspecial, P.special2, P.airspecial2, P.special3, P.airspecial3]
const canJumpWall = new Set([
  'Mr',
  'Fx',
  'Fc',
  'Ca',
  'Pk',
  'Pc',
  'Ss',
  'Cl',
  'Pr',
  'Pe',
  'Sn',
  'Wf',
  'Dd',
  'Ts',
  'Lz',
])
const airLandIndex = { 0: 0, 2: 1, '-2': 2, 1: 3, '-1': 4 }

export function controller(id, factory, data, play = () => {}, battle, costume = 0) {
  const a = data.attributes
  const m = {
    id,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    grounded: true,
    vx: 0,
    vy: 0,
    vz: 0,
    active: false,
    percent: 0,
    weight: a.weight,
    invincible: false,
    hitlag: 0,
    stun: 0,
    locked: false,
    shield: 0,
    pose: P.idle,
    direction: 0,
    frame: 0,
    effects: [],
    shots: [],
    sparks: [],
    consumed: [],
    reflect: false,
    absorb: false,
    counter: false,
    charge: 0,
    jumps: 0,
    land: 0,
    targets: () => [],
    moveData: (pose, dir) => {
      const clip = factory.move(pose, dir)
      return clip ? { ...clip, script: data.script(clip.index) } : null
    },
    throwData: (dir) => data.script(factory.move(P.throw, dir)?.index)?.thrown[0] || null,
  }
  let last = {},
    nextSource = 0,
    space = '',
    coins = 0,
    lives = null,
    lastTick,
    move,
    script,
    aimTarget,
    spent = 0,
    squatHeld = false,
    jabQueued = false,
    fallFast = false,
    brake = 0,
    jumpBuffer = 0,
    dodgeBuffer = 0,
    tiltAge = 99,
    lastModifier = 0,
    stickAge = 99,
    lastStick = 0,
    shieldAge = 99,
    airborne = false,
    chargeTicks = 0,
    wallAge = 99,
    wallX = 0,
    wallZ = 0,
    wasHurt = 0,
    previous = new Map(),
    sources = new Map()
  const serial = () => (nextSource = (nextSource % 65535) + 1)
  const native = nativeBattle(battle, id, factory, serial, play, costume)
  function origin(pose, dir = 0) {
    m.animation = undefined
    move = factory.move(pose, dir)
    script = data.script(move?.index)
    m.pose = pose
    m.direction = dir
    m.frame = 0
    if (!specials.includes(pose)) m.charge = 0
    previous.clear()
    sources.clear()
    aimTarget = normals.includes(pose) ? candidate(m) : null
    spent = 0
    chargeTicks = 0
  }
  function ordinary() {
    origin(m.grounded ? P.idle : P.fall)
  }
  function along(speed, yaw = m.yaw) {
    m.vx = Math.sin(yaw) * speed
    m.vz = Math.cos(yaw) * speed
  }
  function face(target, speed) {
    m.yaw = wrap(m.yaw + clamp(wrap(target - m.yaw), -speed, speed))
  }
  function drag(amount) {
    const n = Math.hypot(m.vx, m.vz)
    if (n > 0) {
      const f = Math.max(0, 1 - amount / n)
      m.vx *= f
      m.vz *= f
    }
  }
  function drift(c, force = 1) {
    const mag = c.mag
    if (mag < STICK) {
      drag(a.drag * 20 * force)
      return
    }
    const cap = a.air * H,
      rate = (a.drift * mag + a.driftBase) * H * force
    const target = cap * mag
    const lateral = m.vx * Math.cos(c.yaw) - m.vz * Math.sin(c.yaw)
    const forward = m.vx * Math.sin(c.yaw) + m.vz * Math.cos(c.yaw)
    const vr = approach(forward, target, forward > target ? a.drag * 20 : rate)
    const vl = approach(lateral, 0, rate)
    m.vx = Math.sin(c.yaw) * vr + Math.cos(c.yaw) * vl
    m.vz = Math.cos(c.yaw) * vr - Math.sin(c.yaw) * vl
  }
  function gravity() {
    const limit = (fallFast ? a.fast : a.terminal) * 20
    if (m.vy > -limit) m.vy = Math.max(-limit, m.vy - a.gravity * 20)
    else if (!fallFast) m.vy = approach(m.vy, -limit, a.gravity * 20)
  }
  function lift(v) {
    m.grounded = false
    m.vy = v
    m.launched = true
    fallFast = false
  }
  function groundJump(c) {
    const speed = Math.min(a.jumpMax * H, Math.hypot(m.vx, m.vz) * a.carry + a.jumpH * c.mag * H)
    const back = c.mag > STICK && Math.cos(c.yaw - m.yaw) < -0.17
    if (c.mag > STICK) along(speed, c.yaw)
    lift(20 * (squatHeld ? a.jump : a.hop))
    m.jumps = 1
    origin(P.jump, back ? -2 : 2)
    play('jump')
  }
  function airJump(c) {
    if (wallAge < 8 && canJumpWall.has(id) && c.mag > STICK && c.x * wallX + c.z * wallZ > 0.1) {
      m.yaw = Math.atan2(wallX, wallZ)
      lift(a.wallY * 20)
      along(a.wallX * 20)
      origin(P.walljump)
      wallAge = 99
    } else {
      if (m.jumps >= a.jumps) return false
      const back = c.mag > STICK && Math.cos(c.yaw - m.yaw) < -0.17
      const mult = a.double || Math.max(0.65, 1.16 - 0.08 * m.jumps)
      lift(a.jump * mult * 20)
      if (c.mag > STICK) along(Math.min(a.jumpMax, a.doubleH || a.air) * c.mag * H, c.yaw)
      m.jumps++
      origin(P.doublejump, back ? -2 : 2)
    }
    play('jump')
    return true
  }
  function normal(c) {
    const v = c.mod
    if (!m.grounded) {
      const back = c.mag >= STICK && Math.cos(c.yaw - m.yaw) < -0.17
      origin(P.aerial, v || (c.mag >= STICK ? (back ? -2 : 2) : 0))
    } else if ((v && tiltAge < 4) || (!v && c.mag > 0.78 && stickAge < 4)) {
      if (!v) m.yaw = c.yaw
      origin(P.smash, v || 2)
    } else if (!v && [P.run, P.dash].includes(m.pose)) {
      origin(P.dashattack, 2)
    } else if (v || c.mag > STICK) {
      if (!v) m.yaw = c.yaw
      origin(P.tilt, v || 2)
    } else origin(P.jab)
    play('attack')
  }
  function dodge(c) {
    if (!m.grounded) {
      origin(P.airdodge)
      const pitch = c.mod
      const n = Math.max(1, Math.hypot(c.mag, pitch))
      m.vx = (c.x * 62) / n
      m.vz = (c.z * 62) / n
      m.vy = (pitch * 62) / n
    } else if (c.mag > STICK) {
      const back = Math.cos(c.yaw - m.yaw) < -0.17
      origin(P.roll, back ? -2 : 2)
      m.rollYaw = c.yaw
    } else origin(P.dodge)
    play('jump')
  }
  function choose(c) {
    const air = !m.grounded
    if (jumpBuffer > 0) {
      if (!air) {
        jumpBuffer = 0
        squatHeld = c.jump
        origin(P.jumpsquat)
        return
      }
      if (airJump(c)) {
        jumpBuffer = 0
        return
      }
    }
    if (c.pressGrab || (!air && c.shield && c.pressAttack)) {
      if (!air) {
        origin(P.grab)
        play('grab')
      } else if (!c.shield) dodge(c)
      return
    }
    if (c.pressSpecial) {
      const d = c.mod || (c.mag > STICK ? 2 : 0)
      if (c.mag > STICK && d === 2) m.yaw = c.yaw
      m.charge = 0
      m.specialTime = 0
      m.aimYaw = m.yaw
      m.airStart = air
      m.phase = 0
      m.triggered = false
      m.connectedSource = 0
      m.holdTicks = 0
      origin(air ? P.airspecial : P.special, d)
      play('special')
      return
    }
    if (c.pressAttack) {
      jabQueued = false
      normal(c)
      return
    }
    if (dodgeBuffer > 0 || (c.pressShield && (air || c.mag > STICK || c.down))) {
      dodgeBuffer = 0
      dodge(c)
      return
    }
    if (c.shield && !air) {
      if (m.pose !== P.shield) {
        origin(P.shield)
        play('block')
      }
      m.shield = 1
      drag(a.friction * 40)
      return
    }
    if (air) {
      if (c.mag >= STICK && Math.cos(c.yaw - m.yaw) > -0.17) face(c.yaw, 4 * DEG)
      if (m.vy < 0 && m.pose !== P.fall) origin(P.fall)
      return
    }
    if (c.mod === -1) {
      if (m.pose !== P.crouch) origin(P.crouch)
      drag(a.friction * 20)
      return
    }
    if (c.mag > STICK) {
      const reverse = Math.cos(c.yaw - m.yaw) < -0.17
      if (c.mag > 0.78 && (stickAge === 0 || reverse || [P.dash, P.run].includes(m.pose))) {
        if (![P.dash, P.run].includes(m.pose) || reverse) {
          origin(P.dash)
          along(a.dash * H, c.yaw)
        }
        if (m.pose === P.dash && m.frame >= Math.min(16, move?.duration || 12)) origin(P.run)
        const target = a.run * c.mag * H
        m.yaw = c.yaw
        along(approach(Math.hypot(m.vx, m.vz), target, (a.dashAccel * c.mag + a.dashBase) * H))
      } else {
        if (m.pose !== P.walk) origin(P.walk)
        m.yaw = c.yaw
        along(approach(Math.hypot(m.vx, m.vz), a.walk * c.mag * H, (a.walkAccel * c.mag + a.walkBase) * H))
      }
    } else {
      if ([P.dash, P.run].includes(m.pose)) {
        origin(P.brake)
        brake = 6
      }
      if (brake > 0) brake--
      else if (m.pose !== P.idle) origin(P.idle)
      drag(a.friction * H * (m.pose === P.brake ? 2 : 1))
    }
  }
  function frameHits(hits, world) {
    if (!script) return
    for (const e of script.events) {
      if (m.frame < e.start || m.frame >= e.end || e.grabbed) continue
      // Chain and grapple tips belong to separate item objects. Sweep
      // their extension across the same active interval as the grab.
      const joint =
        e.bone === 139 && m.pose === P.grab
          ? [8 + Math.min(1, (m.frame - script.start + 1) / 6) * (id === 'Ss' ? 22 : 17), 7, 0]
          : factory.joint(m.pose, m.direction, m.frame, e.bone, e.x, e.y, e.z, e.common)
      if (!joint || joint.some((x) => !Number.isFinite(x))) continue
      const [f, u, l] = joint
      const sn = Math.sin(m.yaw),
        cs = Math.cos(m.yaw)
      const x = m.x + (sn * f + cs * l) * 10,
        y = m.y + u * 10,
        z = m.z + (cs * f - sn * l) * 10
      if (!sources.has(e.phase)) sources.set(e.phase, serial())
      const source = sources.get(e.phase)
      const old = previous.get(e.slot)
      const start = old?.source === source ? old : { x, y, z }
      previous.set(e.slot, { x, y, z, source })
      const grab = m.pose === P.grab || (e.element === 8 && specials.includes(m.pose))
      const down = m.direction === -1
      const flags = grab ? 16 : (down ? 2 : 0) | (m.pose === P.smash ? 32 : 0)
      if (!grab && !e.damage && e.element !== 6) continue
      const hit = {
        source,
        flags,
        ax: start.x,
        ay: start.y,
        az: start.z,
        bx: x,
        by: y,
        bz: z,
        radius: clamp(e.radius * (e.ignoreScale ? 1 : a.scale) * 10, 2, 360),
        damage: clamp(e.damage * (1 + m.charge), 0, 99),
        angle: e.angle,
        growth: e.growth,
        fixed: e.fixed,
        base: e.base,
        element: e.element,
        ground: e.ground,
        air: e.air,
      }
      world(hit, hits)
      if (down && m.grounded && !grab) m.pound = true
    }
  }
  function tick(c, hits, world, sub) {
    if (wallAge < 99) wallAge++
    if (jumpBuffer > 0) jumpBuffer--
    if (dodgeBuffer > 0) dodgeBuffer--
    if (c.down && !last.down && !m.grounded && m.vy < 0 && !c.attack && !c.special) {
      fallFast = true
      m.vy = -a.fast * 20
    }
    if (c.pressJump) jumpBuffer = 5
    if (c.pressDodge || (c.pressShield && m.pose === P.jumpsquat)) dodgeBuffer = 5
    if (c.pressShield) shieldAge = 0
    if ((c.pressAttack || (c.attack && id === 'Ca')) && [P.jab, P.jab2].includes(m.pose)) jabQueued = true
    if (c.mag > 0.78 && lastStick <= 0.78) stickAge = 0
    if (c.mod !== lastModifier) tiltAge = 0
    lastModifier = c.mod
    lastStick = c.mag
    const special = specials.includes(m.pose)
    const normalMove = normals.includes(m.pose)
    const end = script?.cancel || move?.duration || 16
    const free =
      !normalMove && !special && ![P.jumpsquat, P.helpless, P.roll, P.airdodge, P.dodge].includes(m.pose)
    if (m.pose === P.land && m.frame < m.land) {
      drag(a.friction * 20)
    } else if (m.pose === P.jumpsquat) {
      if (!c.jump) squatHeld = false
      if (m.frame >= a.squat) {
        groundJump(c)
        if (dodgeBuffer > 0 && c.mag > STICK) {
          dodge(c)
          dodgeBuffer = 0
        }
      }
    } else if (m.pose === P.helpless) {
      if (m.grounded) ordinary()
    } else if (m.pose === P.roll || m.pose === P.dodge || m.pose === P.airdodge) {
      if (m.frame >= end) {
        if (m.pose === P.airdodge && !m.grounded) origin(P.helpless)
        else ordinary()
      }
    } else if (
      normalMove &&
      jabQueued &&
      m.frame >= (script?.combo ?? (script?.last || 6)) &&
      factory.move(m.pose + 1, 0)
    ) {
      jabQueued = false
      origin(m.pose + 1)
      play('attack')
    } else if (free || (normalMove && m.frame >= end)) {
      if (normalMove) {
        m.charge = 0
        jabQueued = false
        ordinary()
      }
      choose(c)
    }
    let pause = false,
      physical = true
    if (normals.includes(m.pose)) {
      if (m.grounded) drag(a.friction * 20 * (m.pose === P.dashattack ? 0.36 : 1))
      if (spent < 30 * DEG && m.frame < (script?.start ?? 0)) {
        const target = m.track ? m.track(aimTarget) : aimTarget
        const assisted = target && [P.tilt, P.dashattack, P.aerial, P.grab, P.smash].includes(m.pose)
        const manual = c.mag > STICK && m.pose !== P.aerial
        if (assisted || manual) {
          const yaw = assisted ? Math.atan2(target.x - m.x, target.z - m.z) : c.yaw
          const rate = assisted ? ([P.grab, P.smash].includes(m.pose) ? 3 : 2.5) : 6
          const step = Math.min(rate * DEG, 30 * DEG - spent)
          const change = clamp(wrap(yaw - m.yaw), -step, step)
          spent += abs(change)
          m.yaw = wrap(m.yaw + change)
        }
      }
      const charge = script?.charge
      if (
        m.pose === P.smash &&
        c.attack &&
        charge &&
        m.frame === charge.frame &&
        chargeTicks < charge.frames
      ) {
        m.charge = ((charge.rate - 1) * ++chargeTicks) / charge.frames
        pause = true
      }
      frameHits(hits, world)
    } else if (specials.includes(m.pose)) {
      const advance = (phase) => {
        pause = true
        m.phase = phase
        origin(
          (m.airStart ? [P.airspecial, P.airspecial2, P.airspecial3] : [P.special, P.special2, P.special3])[
            phase
          ],
          m.direction,
        )
      }
      const endMove = (helpless = false) => {
        m.charge = 0
        if (helpless && !m.grounded) origin(P.helpless)
        else ordinary()
      }
      physical = specialTick({
        m,
        c,
        a,
        move,
        script,
        advance,
        endMove,
        along,
        lift,
        drift,
        drag,
        serial,
        factory,
        data,
        world,
        hits,
        sound: play,
      })
      if (!pause && specials.includes(m.pose)) frameHits(hits, world)
    } else if (m.pose === P.roll || m.pose === P.dodge || m.pose === P.airdodge) {
      const air = m.pose === P.airdodge
      m.invincible = m.frame >= (air ? 4 : 2) && m.frame <= (air ? 29 : 16)
      if (m.pose === P.roll) along(m.frame < 4 || m.frame > 19 ? 0 : 35, m.rollYaw)
      else if (air) {
        physical = false
        m.vx *= 0.93
        m.vy *= 0.93
        m.vz *= 0.93
      } else drag(8)
    }
    if (!m.grounded && physical) {
      drift(c, m.pose === P.helpless ? 0.4 : 1)
      if (!m.launched || sub) gravity()
    }
    if (!pause) m.frame++
    m.frame %= 36000
    stickAge++
    tiltAge++
    shieldAge++
  }

  function update(view, buttons, duel, strike) {
    const [
      x,
      y,
      z,
      yaw,
      intended,
      stick,
      floor,
      vx,
      vy,
      vz,
      free,
      level,
      area,
      count,
      stock,
      hp,
      nx,
      nz,
      timer,
    ] = view
    const room = [level, area, view[27]].join('/')
    const changed =
      space !== room || lives !== stock || (lastTick != null && (timer < lastTick || timer - lastTick > 60))
    // Special terrain stays with CoopDX on a browser-only fighter.
    const traversal = !!(native && battle?._battleEnvironment)
    const active = !!free && (free !== 2 || traversal)
    // A frozen tick skips the fighter engine. Keep its course collision
    // mode so hitlag in the water cannot start a regular SM64 swim stroke.
    if (active && traversal && (m.hitlag || m.locked || m.stun)) view[39] = 1
    const grounded = !!floor
    if (changed || !active || !m.active) {
      native?.restart(active && m.swappedIn)
      m.nativeEffects = []
      m.grounded = grounded
      m.yaw = yaw
      m.vx = vx
      m.vy = vy
      m.vz = vz
      m.jumps = grounded ? 0 : 1
      m.land = 0
      m.downAir = false
      m.charge = 0
      airborne = !grounded
      fallFast = false
      jumpBuffer = 0
      dodgeBuffer = 0
      jabQueued = false
      m.stun = m.hitlag = 0
      m.locked = false
      ordinary()
      if (changed) {
        m.shots = []
        m.sparks = []
        if (lives != null && lives !== stock) m.percent = 0
      }
    }
    if (m.swappedIn) {
      m.swappedIn = false
      if (active) {
        m.phase = 1
        m.specialTime = 1
        m.airStart = !grounded
        origin(grounded ? P.special2 : P.airspecial2, -1)
      }
    }
    if (!changed) {
      if (count > coins) m.percent = Math.max(0, m.percent - 10 * (count - coins))
      if (view[25] > wasHurt) m.percent += Math.min(50, view[25] - wasHurt) * 2
    }
    space = room
    coins = count
    lives = stock
    wasHurt = view[25]
    lastTick = timer
    m.x = x
    m.y = y
    m.z = z
    m.active = active
    m.launched = false
    m.pound = false
    m.shield = 0
    m.invincible = !!view[24]
    m.reflect = m.absorb = m.counter = false
    m.floorY = view[26]
    if (nx || nz) {
      wallAge = 0
      wallX = nx
      wallZ = nz
    }
    if (grounded && airborne) {
      if (m.pose === P.airdodge) {
        m.land = 10
      } else if (m.pose === P.aerial) {
        m.land = Math.ceil(a.landing[airLandIndex[m.direction]] * (shieldAge <= 14 ? 0.5 : 1))
      } else m.land = m.pose === P.helpless ? 22 : a.land
      const finishingSlam = (id === 'Kb' || id === 'De') && m.direction === 1 && m.phase === 1
      if (!specials.includes(m.pose) || (m.direction === 1 && !finishingSlam)) {
        origin(P.land)
      }
      if (m.downAir) m.pound = true
      m.jumps = 0
      m.vy = 0
      fallFast = false
    } else if (!grounded && !airborne) {
      m.vy = vy
      m.jumps = 1
      if (!specials.includes(m.pose) && !m.locked) origin(P.fall)
    } else if (!grounded && abs(m.vy - vy) > 4 && !m.hitlag && !m.stun) {
      m.vy = vy
    }
    if (grounded) m.jumps = 0
    m.grounded = grounded
    const mag = clamp(stick, 0, 1)
    const c = {
      ...buttons,
      stickX: buttons.x || 0,
      stickY: -(buttons.z || 0),
      x: Math.sin(intended) * mag,
      z: Math.cos(intended) * mag,
      mag,
      yaw: intended,
      mod: buttons.up ? 1 : buttons.down ? -1 : 0,
    }
    if (
      active &&
      !(view[31] & WATER) &&
      !grounded &&
      buttons.pound &&
      !last.pound &&
      !m.locked &&
      !m.stun &&
      !m.hitlag
    ) {
      m.active = false
      view[19] = 2
      last = { ...buttons }
      duel.tick(m, [], c)
      return
    }
    const hits = []
    let picked = false
    function world(hit, list) {
      const { source, flags, ax, ay, az, bx, by, bz, radius } = hit
      // A command grab can hit course enemies even when the object
      // cannot be carried. Regular grabs keep native pickup semantics.
      const courseFlags = flags & 16 && specials.includes(m.pose) ? flags & ~16 : flags
      if (flags & 1 && m.blocked?.(ax, ay, az, bx, by, bz)) return true
      const contact = active && !picked ? strike(source, courseFlags, ax, ay, az, bx, by, bz, radius) : 0
      if (contact === 2) {
        picked = true
        return true
      }
      if (contact === 3) return true
      if (!list.some((o) => o.source === source && o.bx === bx && o.by === by && o.bz === bz)) list.push(hit)
      if (contact === 1) {
        if (!(flags & 1)) m.connectedSource = source
        if (!(flags & 1)) m.hitlag = Math.max(m.hitlag, Math.floor(hit.damage / 6 + 1))
        m.sparks.push({ x: bx, y: by, z: bz, radius: radius + 28, kind: 'spark', life: 5 })
        play('hit')
      }
      return contact > 0
    }
    // Only the compatibility duel sets these JS timers. Native groups
    // keep advancing both Melee ticks during hitlag, grabs and hitstun.
    if (native && (m.locked || m.stun)) {
      native.restart()
      m.animation = undefined
      m.nativeEffects = []
    }
    if (active && native && battle?._battlePickup && m.nativeScene === battle) {
      try {
        duel.prepareItems?.(m, battle, view, c)
      } catch (error) {
        console.warn('Melee item data unavailable. Reopen both game files.', error.message)
        battle.networkFailed = true
        m.nativeScene = m.drop = m.request = undefined
        m.nativeEffects = []
      }
    }
    let frozen = m.hitlag > 0
    if (frozen) {
      m.hitlag--
      if (!m.hitlag && m.stun && (m.pose === P.hit || m.pose === P.tumble)) influence(m, c)
    } else if (m.stun > 0) {
      m.stun--
      if (grounded && m.vy <= 0) {
        m.vy = 0
        drag(a.friction * 30)
      } else {
        m.grounded = false
        gravity()
        gravity()
        drag(1)
      }
      m.frame += 2
      if (!m.stun) ordinary()
    } else if (active && !m.locked && !native?.step(m, view, c, hits, world)) {
      for (let sub = 0; sub < 2 && !picked; sub++) {
        for (const key of ['Attack', 'Special', 'Grab', 'Jump', 'Shield', 'Dodge'])
          c['press' + key] = !!buttons[key.toLowerCase()] && !last[key.toLowerCase()]
        tick(c, hits, world, sub)
        last = { ...buttons }
      }
    }
    last = { ...buttons }
    if (!active) m.shots = []
    advanceShots(m, world, hits, play)
    m.effects = [...(m.nativeEffects || []), ...m.shots, ...m.sparks]
    m.sparks = m.sparks.filter((s) => --s.life > 0)
    m.downAir =
      !m.grounded &&
      (m.downAir ||
        (m.direction === -1 &&
          (m.pose === P.aerial || (['Kb', 'Kp', 'Ys'].includes(id) && specials.includes(m.pose)))))
    if (picked) m.active = false
    const before = m.percent
    duel.tick(m, hits, c)
    if (m.connected) m.connectedSource = m.connected
    if (m.percent > before) play(m.shield ? 'block' : 'hit')
    frozen ||= m.hitlag > 0
    if (frozen && grounded) m.grounded = true
    else if (m.vy > 0) m.grounded = false
    airborne = !m.grounded
    if (!m.active) return
    view[3] = wrap(m.yaw)
    view[6] = +m.grounded
    view[7] = frozen ? 0 : clamp(m.vx, -240, 240)
    view[8] = frozen ? 0 : clamp(m.vy, -240, 240)
    view[9] = frozen ? 0 : clamp(m.vz, -240, 240)
    view[19] = 1
    view[20] = +(m.invincible || m.shield > 0)
    view[21] = +(m.pound || m.downAir)
    view[22] = +m.launched
    if (m.nativeHeld || (m.locked && m.pose === P.held)) {
      view[0] = m.x
      view[1] = m.y
      view[2] = m.z
      view[23] = 1
    }
  }
  return { update, state: m }
}
