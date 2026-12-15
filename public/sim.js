import { costumes } from './costumes.js'
// Shared physics. Clients can replay movement, while contacts, items, the storm
// and scores are decided by the simulation host, on Node or in one browser worker.
export const DT = 1 / 60
export const RADIUS = 12
export const CAPACITY = 8
export const FIGHTERS = [
  'Fx',
  'Mr',
  'Ca',
  'Pk',
  'Lg',
  'Dk',
  'Fc',
  'Pr',
  'Kb',
  'Kp',
  'Lk',
  'Ms',
  'Mt',
  'Ns',
  'Pe',
  'Ss',
  'Ys',
  'Zd',
  'Cl',
  'Dr',
  'Fe',
  'Pc',
  'Gn',
  'Pp',
  'Gw',
]
export const EXTRA = ['Wf', 'Dd', 'Lz', 'Lc', 'Sn', 'De', 'Ts']
export const WORLD_CAPACITY = 32
export const MAPS = {
  castle: 'Castle Grounds',
  bob: 'Bob-omb Battlefield',
  lobby: 'Castle Lobby',
  whomp: "Whomp's Fortress",
  arena: 'Castle Arena',
}
// Tuned to a 24-unit arena. The relative movement and weight differences follow
// the selected roster's Melee attributes. The host never accepts player stats.
// Ground speed, aerial speed, jump impulse, knockback taken, picker description.
export const PROFILES = {
  Fx: [9.64, 8.3, 10.62, 1.07, 'Fast runner'],
  Mr: [8.31, 8.38, 10.53, 0.96, 'All-rounder'],
  Ca: [9.83, 9.09, 11.27, 0.94, 'Fast sprinter'],
  Pk: [8.88, 8.36, 10.78, 1.04, 'Nimble lightweight'],
  Lg: [8.01, 7.9, 11.64, 0.96, 'High jumper'],
  Dk: [8.51, 8.76, 11.25, 0.91, 'Heavyweight'],
  Fc: [8.31, 8.3, 12.09, 1.04, 'Highest jump'],
  Pr: [7.55, 9.71, 9.73, 1.15, 'Fastest in the air'],
  Kb: [8.12, 8.17, 10.27, 1.09, 'Lightweight'],
  Kp: [8.31, 8.22, 10.72, 0.9, 'Hardest to launch'],
  Lk: [7.93, 8.76, 10.58, 0.94, 'Heavyweight'],
  Ms: [8.88, 8.49, 11.06, 1.01, 'Agile runner'],
  Mt: [8.12, 9.3, 10.93, 1.02, 'Agile in the air'],
  Ns: [8.12, 8.57, 11.12, 0.98, 'High jumper'],
  Pe: [7.93, 9.03, 10.76, 1, 'Agile in the air'],
  Ss: [8.12, 8.46, 11.03, 0.92, 'Heavyweight'],
  Ys: [8.51, 9.3, 11.03, 0.93, 'Agile in the air'],
  Zd: [7.56, 8.63, 10.76, 1, 'Steady footing'],
  Cl: [8.51, 8.76, 10.82, 1.02, 'Agile jumper'],
  Dr: [8.31, 8.49, 10.53, 0.96, 'All-rounder'],
  Fe: [8.52, 8.49, 10.68, 1.02, 'All-rounder'],
  Pc: [8.73, 8.36, 10.78, 1.18, 'Lightest fighter'],
  Gn: [8.03, 8.17, 10.34, 0.93, 'Heavyweight'],
  Pp: [8.12, 7.95, 11.04, 1.01, 'Climbing duo'],
  Gw: [8.12, 8.38, 10.9, 1.14, 'Lightweight'],
  Wf: [9.27, 8.38, 10.79, 1.04, 'Fast runner'],
  Dd: [8.85, 8.9, 10.75, 0.99, 'Nimble runner'],
  Lz: [9.07, 8.9, 10.64, 0.92, 'Heavyweight'],
  Lc: [8.31, 8.9, 11.12, 0.98, 'High jumper'],
  Sn: [10.21, 8.83, 11.03, 1, 'Fastest runner'],
  De: [8.31, 8.01, 10.33, 0.91, 'Heavyweight'],
  Ts: [8.88, 8.68, 10.6, 1.02, 'Agile runner'],
}
export const ATTACK_CD = 0.36
export const SPECIAL_CD = 1.05
export const DODGE_CD = 0.9
export const GUARD_CD = 1.24
export const COINS = [
  { x: 6, z: 0 },
  { x: -6, z: 0 },
  { x: 0, z: 6 },
  { x: 0, z: -6 },
]
export const DURATION = 75
const COUNTDOWN = 4,
  RESULTS = 6,
  BOT_ID = 1_000_000
const EMPTY = { x: 0, z: 0 }
// Each move shares the same frame clock, reach and launch rules for people
// and CPU fighters. Directions are independent of the camera's XZ basis.
export const GRAB_CD = 0.82
export const CPU_LEVEL = 9
const MOVES = {
  attack: { time: 0.3, impact: 4 * DT, reach: 2.58, cone: 0.19, damage: 8 },
  special: { time: 0.54, impact: 12 * DT, reach: 3.14, cone: -0.35, damage: 16 },
  dodge: { time: 0.25 },
  shield: { time: 0.42 },
  grab: { time: 0.4, impact: 6 * DT, reach: 2.25, cone: 0.38, low: -1.1, high: 1.2 },
  throw: { time: 0.32 },
}
const DIRECTIONS = {
  attack: {
    1: { time: 0.34, impact: 5 * DT, reach: 2.24, cone: -0.55, damage: 9, low: -0.95, high: 3.25 },
    '-1': { time: 0.37, impact: 6 * DT, reach: 2.72, cone: -0.16, damage: 10, low: -2.7, high: 1.12 },
    2: { time: 0.35, impact: 6 * DT, reach: 2.91, cone: 0.28, damage: 10 },
  },
  special: {
    1: { time: 0.55, impact: 5 * DT, reach: 2.46, cone: -0.62, damage: 12, low: -1.8, high: 3.12 },
    '-1': { time: 0.62, impact: 12 * DT, reach: 3.28, cone: -1, damage: 14, low: -2.3, high: 1.35 },
    2: { time: 0.55, impact: 10 * DT, reach: 2.75, cone: 0.24, damage: 15 },
  },
}
function moveData(p) {
  return DIRECTIONS[p.pose]?.[p.moveDir] || MOVES[p.pose]
}
function direction(input) {
  if (!!input.up !== !!input.down) return input.up ? 1 : -1
  return Math.hypot(input.x || 0, input.z || 0) > 0.45 ? 2 : 0
}
const EPS = 1e-7
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const radial = (p) => Math.hypot(p.x, p.z)
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const living = (p) => p.alive
const human = (p) => !p.bot
export const names = [
  'Kite',
  'Pip',
  'Volt',
  'Echo',
  'Luma',
  'Cole',
  'Mica',
  'Taz',
  'Zip',
  'Gale',
  'Jet',
  'Rio',
  'Bea',
  'Moss',
  'Dash',
  'Bop',
  'Finn',
  'Sage',
  'Coco',
  'Zest',
  'Rex',
  'Gus',
  'Boom',
  'Faye',
  'Max',
  'Ivy',
  'Zig',
  'Sam',
  'Jade',
  'Rock',
  'Dew',
  'Puck',
].map((name) => name.toUpperCase())
function botCostume(m, p) {
  const count = costumes(p.fighter, m.roster.length > FIGHTERS.length).length
  if (count < 2) return 0
  const taken = new Set(m.players.filter((q) => q !== p && q.fighter === p.fighter).map((q) => q.costume))
  const first = Math.floor(Math.random() * count)
  for (let j = 0; j < count; j++) {
    const index = (first + j) % count
    if (!taken.has(index) && index !== p.costume) return index
  }
  return (p.costume + 1) % count
}

function pose(p, name) {
  if (p.pose !== name) {
    p.pose = name
    p.time = 0
  }
}

function resetBody(p, x, z, protection) {
  Object.assign(p, {
    x,
    y: 0,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.atan2(-x, -z),
    pose: 'idle',
    time: 0,
    swimming: false,
    damage: 0,
    stun: 0,
    attackCd: 0,
    specialCd: 0,
    dodgeCd: 0,
    guardCd: 0,
    grabCd: 0,
    grabbedBy: 0,
    holding: 0,
    moveDir: 0,
    pummelCd: 0,
    recoveryUsed: false,
    invuln: protection,
    jumps: 0,
    jumpHeld: false,
    dodgeHeld: false,
    grounded: true,
    respawn: 0,
    alive: true,
    queued: false,
  })
}

function makePlayer({ id, name, fighter, costume = 0 }, slot, bot = false) {
  if (!Number.isInteger(costume) || !costumes(fighter, true)[costume]) costume = 0
  const p = { id, name, fighter, costume, slot, bot, kos: 0, falls: 0, wins: 0, seq: 0, coins: 0, star: false }
  resetBody(p, 0, 0, 0)
  return p
}

// Mutate just one player's movement, returning the action started this tick.
// Positive Z corresponds to yaw zero. Attack modifiers are sampled on startup.
export function stepPlayer(p, input = EMPTY, dt = DT, terrain = null) {
  if (!p.alive) return
  const profile = PROFILES[p.fighter] || PROFILES.Mr
  p.time += dt
  for (const timer of ['attackCd', 'specialCd', 'dodgeCd', 'guardCd', 'grabCd', 'pummelCd', 'invuln', 'stun']) {
    p[timer] = Math.max(0, (p[timer] || 0) - dt)
  }
  const jump = !!input.jump && !p.jumpHeld
  const dodge = !!input.dodge && !p.dodgeHeld
  p.jumpHeld = !!input.jump
  p.dodgeHeld = !!input.dodge
  // A new jump or dodge press shortens the victim's remaining escape timer.
  if (p.grabbedBy) {
    if (jump || dodge) p.time += 0.2
    return
  }
  const scale = Math.max(1, Math.hypot(input.x || 0, input.z || 0))
  const dx = (input.x || 0) / scale,
    dz = (input.z || 0) / scale
  const moving = Math.hypot(dx, dz) > 0.05
  const move = moveData(p)
  const canGrab = (input.grab || (input.shield && input.attack)) && p.grabCd <= EPS && p.grounded
  const shieldGrab = p.pose === 'shield' && canGrab
  const locked = !!p.holding || (!shieldGrab && move && p.time + EPS < move.time)
  let action
  if (p.stun > EPS) {
    pose(p, 'hit')
    const drag = Math.exp(-0.6 * dt)
    // Directional influence can bend a launch, without canceling knockback.
    const speed = Math.hypot(p.vx, p.vz)
    const bend = clamp((p.vz * dx - p.vx * dz) / Math.max(1, speed), -1, 1) * dt * 1.35
    const sin = Math.sin(bend),
      cos = Math.cos(bend)
    const vx = p.vx
    p.vx = (vx * cos + p.vz * sin) * drag
    p.vz = (p.vz * cos - vx * sin) * drag
  } else {
    if (!locked) {
      if (moving) p.yaw = Math.atan2(dx, dz)
      const dir = direction(input)
      if (dodge && p.dodgeCd <= EPS) {
        action = 'dodge'
        p.dodgeCd = DODGE_CD
        p.invuln = Math.max(p.invuln, 0.21)
      } else if (canGrab) {
        action = 'grab'
        p.grabCd = GRAB_CD
      } else if (input.shield && p.grounded && p.guardCd <= EPS) {
        action = 'shield'
        p.guardCd = GUARD_CD
        p.invuln = 0
      } else if (jump && p.jumps < 2) {
        p.vy = profile[2] * (p.jumps ? 10 / 11 : 1) * (terrain ? 1.18 : 1)
        p.jumps++
        p.grounded = false
        action = 'jump'
      } else if (input.special && p.specialCd <= EPS && !(dir === 1 && p.recoveryUsed)) {
        action = 'special'
        p.specialCd = SPECIAL_CD
        if (dir === 1) {
          // A single rising recovery per airtime. Direction steers its arc.
          p.vy = profile[2] * 1.38
          p.grounded = false
          p.recoveryUsed = true
          p.jumps = 2
        } else if (dir === -1 && !p.grounded) p.vy = -14
      } else if (input.attack && p.attackCd <= EPS) {
        action = 'attack'
        p.attackCd = ATTACK_CD
      }
      if (action) {
        p.pose = action
        p.time = 0
        p.moveDir = dir
        if (action === 'attack' || action === 'special' || action === 'grab') p.invuln = 0
      } else {
        p.moveDir = 0
        if (p.grounded) pose(p, moving ? 'run' : 'idle')
        else pose(p, p.vy > 0 ? 'jump' : 'fall')
      }
    }
    if (p.pose === 'dodge') {
      p.vx = 13.2 * Math.sin(p.yaw)
      p.vz = 13.2 * Math.cos(p.yaw)
    } else {
      let speed = profile[p.grounded ? 0 : 1] * (p.swimming ? 0.65 : terrain ? 1.16 : 1),
        lunge = 0
      if (p.pose === 'shield' || p.pose === 'throw' || p.holding) speed = 0
      if (p.pose === 'grab' && !p.holding) {
        speed = 1.7
        lunge = p.time < 0.1 ? 3 : 0
      }
      if (p.pose === 'attack') {
        speed = p.moveDir === 2 ? 4.6 : 3.1
        lunge = p.time < 0.12 && p.moveDir !== 1 ? 4.2 : 0
      }
      if (p.pose === 'special') {
        speed = p.moveDir === 1 ? 7.5 : p.moveDir === -1 ? 0.7 : 2.4
        lunge = p.moveDir === 2 && p.time < 0.19 ? 10.8 : p.moveDir === 0 && p.time < 0.25 ? 5.2 : 0
      }
      const ax = dx * speed + lunge * Math.sin(p.yaw) - p.vx
      const az = dz * speed + lunge * Math.cos(p.yaw) - p.vz
      const factor = Math.min(1, ((p.grounded ? 76 : 27) * dt) / (Math.hypot(ax, az) || 1))
      p.vx += ax * factor
      p.vz += az * factor
    }
  }
  const previous = terrain ? { x: p.x, y: p.y, z: p.z, grounded: p.grounded } : null
  const wet = terrain && p.swimming && !p.stun && action !== 'jump' && p.pose !== 'special'
  p.x += p.vx * dt
  p.z += p.vz * dt
  if (wet) {
    // Native host controls preserve horizontal travel while Q/E adjust depth.
    const depth = Number(!!input.up) - Number(!!input.down)
    const target = depth ? depth * 5.1 : moving || input.up || input.down ? 0 : -1.15
    p.vy += (target - p.vy) * (1 - Math.pow(0.88, dt / DT))
    const surface = terrain.water(p.x, p.z) - 0.84
    if (p.y <= surface && p.y + p.vy * dt > surface) p.vy = (surface - p.y) / dt
  } else {
    p.vy -= 30 * dt
    if (!p.grounded && input.down && !input.up && p.vy < 0 && !p.stun && !move && !action)
      p.vy = Math.min(p.vy, -12)
  }
  const previousY = p.y
  p.y += p.vy * dt
  if (terrain) {
    // A deep jump, special or launch keeps its own arc. Only a fresh entry
    // from above the lake should catch on the surface automatically.
    const submerged = previous.y <= terrain.water(previous.x, previous.z) - 0.84 + EPS
    terrain.move(p, previous, submerged)
    if (wet && p.y <= terrain.water(p.x, p.z) - 0.84 + EPS) {
      p.swimming = true
      p.jumps = 0
    }
    if (!locked && !action && !p.stun) {
      if (p.grounded || p.swimming) pose(p, moving ? 'run' : 'idle')
      else pose(p, p.vy > 0 ? 'jump' : 'fall')
    }
  } else if (previousY >= -0.2 && p.y <= 0 && p.vy <= 0 && radial(p) <= RADIUS) {
    p.y = 0
    p.vy = 0
    p.grounded = true
    p.jumps = 0
  } else {
    if (p.grounded) p.jumps = 1
    p.grounded = false
    if (p.pose === 'idle' || p.pose === 'run') pose(p, 'fall')
  }
  if (p.grounded || p.swimming) p.recoveryUsed = false
  return action
}

export const SUMMITS = { bob: { x: 30.72, y: 42.93, z: -46.07 }, whomp: { x: 0, y: 35.84, z: 0 } }
export function stormCenter(map) {
  return map === 'whomp'
    ? { x: 0, z: 0 }
    : map === 'bob'
      ? { x: -12, z: 21 }
      : map === 'lobby'
        ? { x: -10.23, z: 7.17 }
        : { x: 0, z: 26 }
}
function entryPoints(terrain, map) {
  let [first, ...rest] = terrain.spawns
  if (map === 'castle') first = { x: 0, y: terrain.floor(0, 20, 21), z: 21 }
  if (map === 'lobby') return [first, rest[1], rest[2], rest[3], rest[0], ...rest.slice(4)]
  if (map === 'whomp') return terrain.spawns
  const offsets =
    map === 'castle'
      ? [
          [-4, -6],
          [5, -9],
          [-6, -13],
          [8, -4],
          [-11, -8],
          [3, -15],
          [-2, -19],
          [11, -12],
        ]
      : [
          [4, -4],
          [9, -6],
          [5, -10],
          [14, -12],
          [10, -2],
          [17, -5],
          [3, -16],
          [12, -19],
        ]
  const near = [first]
  for (const [dx, dz] of offsets) {
    const x = first.x + dx,
      z = first.z + dz,
      y = terrain.floor(x, first.y + 4, z)
    if (Number.isFinite(y) && terrain.safe(x, y, z) && Math.abs(y - first.y) < 4) near.push({ x, y, z })
  }
  return [...near, ...rest.filter((pt) => near.every((q) => distance(pt, q) > 3))]
}
export function createMatch(mode = 'royale', terrain = null, map = 'arena', expanded = false) {
  const center = stormCenter(map)
  const starts = terrain ? entryPoints(terrain, map) : []
  const startRadius = terrain ? (map === 'lobby' ? 65 : map === 'whomp' ? 72 : 114) : RADIUS
  let coins = COINS
  if (terrain) {
    coins = []
    for (const [i, pt] of starts.entries()) {
      const x = pt.x + Math.sin(i * 1.9) * 3.2,
        z = pt.z + Math.cos(i * 1.9) * 3.2
      const y = terrain.floor(x, pt.y + 2, z)
      if (
        Number.isFinite(y) &&
        Math.abs(pt.y - y) < 3 &&
        terrain.water(x, z) < y &&
        coins.every((c) => distance(c, { x, z }) > 4)
      )
        coins.push({ x, y, z })
    }
  }
  return {
    terrain,
    map,
    starts,
    center: terrain ? center : EMPTY,
    capacity: terrain ? WORLD_CAPACITY : CAPACITY,
    roster: expanded ? [...FIGHTERS, ...EXTRA] : FIGHTERS,
    startRadius,
    duration: terrain ? 175 : DURATION,
    mode,
    tick: 0,
    phase: mode === 'royale' ? 'countdown' : 'live',
    round: 1,
    remaining: mode === 'royale' ? COUNTDOWN : 0,
    radius: startRadius,
    winner: null,
    players: [],
    events: [],
    coins: coins.map((c) => ({ ...c, active: true })),
    coinTimers: coins.map(() => 0),
    lastHits: new Map(),
    brains: new Map(),
  }
}

function event(m, type, p, extra = {}) {
  m.events.push({ type, id: p.id, x: p.x, y: p.y, z: p.z, ...extra })
}

function nextSlot(m) {
  let i = 0
  while (m.players.some((p) => p.slot === i)) i++
  return i
}

function spawn(m, p, shield = 1.5) {
  if (p.bot) {
    p.costume = botCostume(m, p)
    m.brains.delete(p.id)
  }
  if (m.terrain) {
    const others = m.players.filter((q) => q !== p && q.alive)
    const points = m.starts
    const offset = p.bot ? (p.slot + p.falls * 5) % points.length : p.slot % Math.min(7, points.length)
    let start = points[offset]
    for (let i = 0; i < points.length; i++) {
      const candidate = points[(offset + i) % points.length]
      if (others.every((q) => distance(q, candidate) > (p.bot ? 3 : 1.6))) {
        start = candidate
        break
      }
    }
    resetBody(p, start.x, start.z, shield)
    p.y = start.y
    p.yaw = p.bot
      ? Math.atan2(m.center.x - p.x, m.center.z - p.z)
      : { castle: Math.PI, lobby: -2.09, bob: 2.3, whomp: 2.05 }[m.map]
    m.lastHits.delete(p.id)
    event(m, 'spawn', p)
    return
  }
  // Prefer open space so that a returning fighter can't be hit immediately.
  let best = -1,
    x = 0,
    z = 0
  const others = m.players.filter((q) => q !== p && q.alive)
  for (let i = 0; i < CAPACITY; i++) {
    const angle = ((i + p.slot * 4) * Math.PI) / 4
    const point = { x: Math.cos(angle) * 4.1, z: Math.sin(angle) * 4.1 }
    const gap = Math.min(...others.map((q) => distance(point, q)))
    if (gap > best) {
      best = gap
      x = point.x
      z = point.z
    }
  }
  resetBody(p, x, z, shield)
  m.lastHits.delete(p.id)
  event(m, 'spawn', p)
}

function startLine(m) {
  const sorted = [...m.players].sort((a, b) => a.slot - b.slot)
  for (let i = 0; i < sorted.length; i++) {
    if (m.terrain) {
      const pt = m.terrain.spawns[i % m.terrain.spawns.length]
      resetBody(sorted[i], pt.x, pt.z, 1.3)
      sorted[i].y = pt.y
      sorted[i].yaw = Math.atan2(m.center.x - pt.x, m.center.z - pt.z)
      continue
    }
    const angle = (2 * Math.PI * i) / sorted.length
    resetBody(sorted[i], Math.sin(angle) * 8, Math.cos(angle) * 8, 0.45)
  }
}

function addBots(m) {
  const minimum = m.terrain ? WORLD_CAPACITY : m.mode === 'royale' ? 6 : 2
  while (m.players.length < minimum) {
    const slot = nextSlot(m)
    const bot = makePlayer(
      {
        id: BOT_ID + slot,
        name: names[slot],
        fighter: m.roster[(slot + m.round - 1) % m.roster.length],
      },
      slot,
      true,
    )
    bot.costume = -1
    if (m.mode !== 'brawl') bot.costume = botCostume(m, bot)
    m.players.push(bot)
    if (m.mode === 'brawl') spawn(m, bot, 0.45)
  }
}

function discard(m, p) {
  releaseGrab(m, p)
  m.players.splice(m.players.indexOf(p), 1)
  m.lastHits.delete(p.id)
  m.brains.delete(p.id)
  for (const [id, hit] of m.lastHits) if (hit.id === p.id) m.lastHits.delete(id)
}

export function joinPlayer(m, data) {
  if (m.players.filter(human).length >= m.capacity) return null
  const replace = m.players.find((p) => p.bot && p.alive) || m.players.find((p) => p.bot)
  const slot = replace?.slot ?? nextSlot(m)
  if (replace) discard(m, replace)
  const p = makePlayer(data, slot)
  m.players.push(p)
  if (m.mode === 'brawl') {
    spawn(m, p, m.terrain ? 3 : 0.65)
    addBots(m)
  } else if (m.phase === 'countdown') {
    addBots(m)
    startLine(m)
  } else if (m.phase === 'live' && replace?.alive) {
    // Keep the round fair: take the bot's existing damage and position.
    resetBody(p, replace.x, replace.z, 0.85)
    Object.assign(p, {
      y: replace.y,
      grounded: replace.grounded,
      jumps: replace.jumps,
      damage: replace.damage,
      yaw: replace.yaw,
      vy: replace.vy,
    })
    event(m, 'spawn', p)
  } else {
    Object.assign(p, { alive: false, queued: true, pose: 'ko' })
  }
  return p
}

export function leavePlayer(m, id) {
  const p = m.players.find((q) => q.id === id)
  if (!p) return
  discard(m, p)
  if (!m.players.some(human)) {
    m.players.length = 0
    return
  }
  if (m.terrain && m.mode === 'royale' && m.phase !== 'countdown') {
    // A departing player leaves an opponent in exactly the same condition.
    // Keep the slot even after elimination so late joins cannot gain a life.
    m.players.push({
      ...p,
      id: BOT_ID + p.slot,
      bot: true,
      name: names[p.slot],
      costume: botCostume(m, p),
      seq: 0,
    })
    return
  }
  if (m.mode === 'brawl' || m.phase === 'countdown') {
    addBots(m)
    if (m.mode === 'royale') startLine(m)
  }
}

function beginRound(m) {
  m.items = []
  m.round++
  m.winner = null
  m.phase = 'countdown'
  m.remaining = COUNTDOWN
  m.radius = m.startRadius
  m.brains.clear()
  m.lastHits.clear()
  m.coinTimers.fill(0)
  for (const coin of m.coins) coin.active = true
  m.players = m.players.filter(human)
  addBots(m)
  for (const p of m.players) {
    p.kos = 0
    p.falls = 0
  }
  startLine(m)
}

// The native game sets fighter CPU difficulty in its engine. Here, difficulty
// comes from the controller alone. It observes positions and visible wind-ups,
// never human input packets, and plays under the same cooldowns as everyone.
function botTarget(m, p, brain) {
  let best = null,
    score = Infinity
  for (const q of m.players) {
    if (!q.alive || p === q) continue
    const d = distance(p, q)
    const height = Math.abs(q.y - p.y)
    // Favor a nearby punish or a high-percentage target on the same floor.
    const cost =
      d +
      Math.max(0, height - 1.5) * 3.3 +
      (q.invuln > 0.12 ? 6 : 0) +
      (q.grabbedBy ? 2 : 0) -
      (q.id === brain.target ? 1.9 : 0) -
      Math.min(1.8, q.damage / 80) -
      (q.stun > 0.07 ? 1 : 0) +
      (m.mode === 'royale' ? Math.max(0, distance(q, m.center) - m.radius) * 1.8 : 0)
    if (cost < score) {
      score = cost
      best = q
    }
  }
  brain.target = best?.id
  return best
}

function safeLanding(m, p, x, z) {
  const radius = Math.hypot(x - m.center.x, z - m.center.z)
  if (!m.terrain) return radius < RADIUS - 0.7
  const h = m.terrain.floor(x, p.y + 2.6, z)
  return Number.isFinite(h) && h >= p.y - 3.6 && h > m.terrain.water(x, z) - 0.85
}

function avoidLedge(m, p, input, margin) {
  if (!p.grounded) return input
  const { x, z } = input
  if (safeLanding(m, p, p.x + x * margin, p.z + z * margin)) return input
  const side = p.slot % 2 ? 1 : -1
  for (const a of [side * 0.82, -side * 0.82, side * 1.57, -side * 1.57, Math.PI]) {
    const dx = x * Math.cos(a) + z * Math.sin(a)
    const dz = z * Math.cos(a) - x * Math.sin(a)
    if (safeLanding(m, p, p.x + dx * margin, p.z + dz * margin)) return { ...input, x: dx, z: dz }
  }
  return { x: 0, z: 0 }
}

function botRoute(m, p, target, brain) {
  const t = m.terrain
  const floor = t.floor(p.x, p.y + 0.48, p.z)
  const safeHere = p.grounded && Number.isFinite(floor) && floor > t.water(p.x, p.z) - 0.5
  if (safeHere) brain.lastGround = { x: p.x, z: p.z, y: p.y }
  if (!brain.check || m.tick >= brain.nextCheck) {
    brain.nextCheck = m.tick + 45
    const stuck = brain.check && distance(p, brain.check) < 0.65 && distance(p, target) > 4
    brain.check = { x: p.x, z: p.z }
    if (stuck) {
      let best = Infinity
      for (const a of t.spawns) {
        const d = distance(a, p)
        if (d < 4 || d > 32 || Math.abs(a.y - p.y) > 7) continue
        const cost = distance(a, target) + d * 0.65 + Math.abs(a.y - p.y) + Math.random() * 4
        if (cost < best) {
          brain.detour = a
          brain.until = m.tick + 92
          best = cost
        }
      }
      brain.hop = m.tick + 6
    }
  }
  if (brain.detour && m.tick < brain.until && distance(p, brain.detour) > 1.6 && distance(p, target) > 4)
    target = brain.detour
  const d = distance(p, target) || 1
  let x = (target.x - p.x) / d,
    z = (target.z - p.z) / d
  const ahead = t.floor(p.x + x * 1.55, p.y + 4, p.z + z * 1.55)
  const jumpable = safeLanding(m, p, p.x + x * 5.7, p.z + z * 5.7)
  const falling = !p.grounded && p.vy < 0 && !Number.isFinite(floor)
  if (falling && !jumpable && brain.lastGround) {
    const back = distance(p, brain.lastGround) || 1
    x = (brain.lastGround.x - p.x) / back
    z = (brain.lastGround.z - p.z) / back
  }
  const need =
    falling ||
    p.swimming ||
    ahead > p.y + 0.55 ||
    brain.hop > m.tick ||
    (ahead < p.y - 2.2 && jumpable) ||
    (target.y > p.y + 1.2 && d < 5)
  if (need && p.jumps < 2 && !p.jumpHeld && (p.grounded || p.swimming || p.vy < 0.5))
    return { x, z, jump: true, up: p.swimming }
  if (need && !p.grounded && p.vy < -0.8 && !p.specialCd && !p.recoveryUsed)
    return { x, z, up: true, special: true }
  if (p.swimming) return { x, z, up: true }
  return jumpable ? { x, z } : avoidLedge(m, p, { x, z }, 1.8)
}

function decide(m, p, brain) {
  if (p.grabbedBy) {
    // React after the catch, then attempt a fresh escape press every 5–8 frames.
    if (brain.holder !== p.grabbedBy) {
      brain.holder = p.grabbedBy
      brain.escape = m.tick + 5
    }
    if (m.tick >= brain.escape) {
      brain.escape = m.tick + 5 + Math.floor(Math.random() * 4)
      return { jump: true }
    }
    return EMPTY
  }
  brain.holder = 0
  if (p.holding) {
    // Squeeze in a pummel before the earliest throw frame.
    if (p.time < 0.32 && !p.pummelCd) return { attack: true }
    const q = m.players.find((q) => q.id === p.holding)
    if (!q) return EMPTY
    const gap = distance(q, m.center)
    if (gap < 1 || q.damage < 35) return { up: true }
    return { x: (q.x - m.center.x) / gap, z: (q.z - m.center.z) / gap }
  }
  const r = distance(p, m.center)
  const center = { x: (m.center.x - p.x) / (r || 1), z: (m.center.z - p.z) / (r || 1) }
  if (p.stun > 0) return center
  if (!m.terrain && (r > RADIUS - 1.1 || p.y < -0.02)) {
    if (!p.grounded && p.vy < 0.5 && p.jumps < 2 && !p.jumpHeld) return { ...center, jump: true }
    if (!p.grounded && p.vy < -0.5 && !p.specialCd && !p.recoveryUsed)
      return { ...center, up: true, special: true }
    return center
  }
  const target = botTarget(m, p, brain)
  if (!target) return EMPTY
  const gap = distance(p, target) || 0.01,
    height = target.y - p.y
  const escaping = m.mode === 'royale' && (r > m.radius - 0.7 || (r > m.radius - 2.8 && gap > 4))
  const future = clamp(gap / 42, 0.045, 0.2)
  const tx = target.x + target.vx * future - p.x,
    tz = target.z + target.vz * future - p.z
  const lead = Math.hypot(tx, tz) || 0.01
  const x = tx / lead,
    z = tz / lead
  const aim = { x, z }
  const danger = moveData(target)
  const windup = danger?.impact - target.time
  const looking = (Math.sin(target.yaw) * (p.x - target.x) + Math.cos(target.yaw) * (p.z - target.z)) / gap
  const threat =
    windup > 0 &&
    target.time >= 2 * DT - EPS &&
    windup < 0.12 &&
    gap < danger.reach + 0.85 &&
    Math.abs(height) < 2.1 &&
    looking > danger.cone - 0.12
  const onEdge = !m.terrain && r > RADIUS - 2.7
  if (threat && !p.stun && !p.invuln) {
    if (p.grounded && !p.guardCd && target.pose !== 'grab' && Math.random() < 0.81) return { shield: true }
    if (!p.dodgeCd) {
      const side = onEdge || escaping ? center : { x: z * brain.side, z: -x * brain.side }
      return avoidLedge(m, p, { ...side, dodge: true }, 4.25)
    }
    if (p.grounded && target.pose === 'grab') return { ...aim, jump: true }
  }
  // Forecast where the target will be, rather than blindly repeating attacks.
  const canFight = (!escaping || gap < 2.6) && gap < 5.1 && target.invuln < 0.1 && !target.grabbedBy
  if (canFight && m.tick >= brain.ready && !p.stun && !(moveData(p)?.time > p.time)) {
    if (target.pose === 'shield' && gap < 2.35 && p.grounded && !p.grabCd && Math.abs(height) < 1.1)
      return { ...aim, grab: true }
    if (height > 1.1 && height < 3.55 && gap < 2.3 && !p.attackCd) return { ...aim, attack: true, up: true }
    if (height > 2.35 && height < 4.2 && gap < 2.5 && !p.specialCd && !p.recoveryUsed)
      return { ...aim, up: true, special: true }
    if (height < -0.85 && height > -3 && gap < 2.6 && !p.attackCd) return { ...aim, attack: true, down: true }
    if (Math.abs(height) < 1.55) {
      const crowd = m.players.some(
        (q) => q !== p && q !== target && q.alive && Math.abs(q.y - p.y) < 1.3 && distance(p, q) < 2.7,
      )
      if (crowd && !p.specialCd && p.grounded && gap < 3.1) return { ...aim, special: true, down: true }
      if (gap < 2.05 && !p.grabCd && p.grounded && Math.random() < 0.15) return { ...aim, grab: true }
      if (lead < 2.85 && gap < 3.3 && !p.attackCd) {
        if (target.stun > 0.12 && !p.specialCd && target.damage > 52) return { ...aim, special: true }
        if (!p.grounded && p.vy < 0 && gap < 2.45) return { ...aim, attack: true, down: true }
        if (gap < 2.35 && target.damage < 42 && Math.random() < 0.34) return { ...aim, attack: true, up: true }
        // A short flick turns the body without committing to a rushing strike.
        if (gap < 2 && Math.random() < 0.65) return { x: x * 0.22, z: z * 0.22, attack: true }
        return { ...aim, attack: true }
      }
      if (
        lead > 2.4 &&
        lead < 4.45 &&
        !p.specialCd &&
        !onEdge &&
        safeLanding(m, p, p.x + x * 3.4, p.z + z * 3.4) &&
        (target.damage > 44 || Math.random() < 0.26)
      )
        return { ...aim, special: true }
    }
  }
  let dest = escaping ? m.center : target
  if (!escaping && p.damage > 42 && gap > 4) {
    let nearest = 7.5
    for (const c of m.coins) {
      const d = distance(p, c)
      if (
        c.active &&
        d < nearest &&
        Math.abs((c.y || 0) - p.y) < 2.7 &&
        (m.mode !== 'royale' || distance(c, m.center) < m.radius - 1)
      ) {
        nearest = d
        dest = c
      }
    }
  }
  if (dest === target && gap < 3.5 && Math.abs(height) < 1.65 && !p.swimming) {
    const spacing = target.invuln > 0.12 ? 3.3 : p.attackCd > 0.04 ? 2.5 : 1.85
    const approach = clamp((gap - spacing) * 1.3, -0.86, 0.8)
    const side = brain.side * 0.52
    return avoidLedge(
      m,
      p,
      { x: clamp(x * approach + z * side, -1, 1), z: clamp(z * approach - x * side, -1, 1) },
      2.1,
    )
  }
  if (m.terrain) return botRoute(m, p, dest, brain)
  if (escaping) return center
  if (dest !== target) {
    const d = distance(p, dest) || 1
    return { x: (dest.x - p.x) / d, z: (dest.z - p.z) / d }
  }
  if (height > 1.6 && gap < 5 && p.grounded) return { ...aim, jump: true }
  return aim
}

function chooseInput(m, p) {
  let brain = m.brains.get(p.id)
  if (!brain) {
    brain = { ready: m.tick + 5 + (p.slot % 6), side: p.slot % 2 ? -1 : 1, think: 0 }
    m.brains.set(p.id, brain)
  }
  // At most one new decision every 3-5 ticks. Damage, grabs and platform
  // recovery change the immediate task and should not reuse an old button.
  if (m.tick >= brain.think || p.grabbedBy || p.holding || p.stun || p.swimming || (p.y < -0.1 && !m.terrain)) {
    brain.think = m.tick + (12 - CPU_LEVEL) + Math.floor(Math.random() * 3)
    if (Math.random() < 0.11) brain.side *= -1
    brain.input = decide(m, p, brain)
  }
  return brain.input
}

function findContacts(m, players) {
  const hits = []
  for (const p of players) {
    const move = moveData(p)
    // A migrating host resumes a snapshot rounded to the nearest millisecond.
    if (!move?.impact || Math.abs(p.time - move.impact) > 0.001 || p.holding || p.grabbedBy) continue
    const fx = Math.sin(p.yaw),
      fz = Math.cos(p.yaw)
    let grab = null
    for (const q of players) {
      const height = q.y - p.y
      if (p === q || q.invuln > EPS || height < (move.low ?? -1.72) || height > (move.high ?? 1.72)) continue
      const d = distance(p, q) || 0.001
      if (d > move.reach) continue
      const x = d < 0.3 ? fx : (q.x - p.x) / d,
        z = d < 0.3 ? fz : (q.z - p.z) / d
      if (x * fx + z * fz < move.cone) continue
      // Solid level geometry blocks contact through walls or between floors.
      if (m.terrain?.camera) {
        const src = { x: p.x, y: p.y + 0.9, z: p.z },
          dst = { x: q.x, y: q.y + 0.9, z: q.z }
        const stop = m.terrain.camera(src, dst)
        if (Math.hypot(stop.x - dst.x, stop.y - dst.y, stop.z - dst.z) > 0.15) continue
      }
      const hit = { p, q, x, z, kind: p.pose, heavy: p.pose === 'special', damage: move.damage, dir: p.moveDir }
      if (p.pose === 'grab') {
        if (!q.grabbedBy && !q.holding && (!grab || d < grab.d)) grab = { ...hit, d }
      } else hits.push(hit)
    }
    if (grab) hits.push(grab)
  }
  return hits
}

// Keep both ends of a hold in snapshot state so disconnects, knockouts and
// interruptions never leave a fighter tethered to an absent opponent.
function releaseGrab(m, p) {
  if (!p.grabbedBy && !p.holding) return
  const owner = p.holding ? p : m.players.find((q) => q.id === p.grabbedBy)
  const victim = p.grabbedBy ? p : m.players.find((q) => q.id === p.holding)
  if (owner?.holding && (owner === p || owner.holding === victim?.id)) {
    owner.holding = 0
    if (owner.pose === 'grab') owner.time = Math.max(0.4, owner.time)
  }
  if (victim?.grabbedBy && (victim === p || victim.grabbedBy === owner?.id)) {
    victim.grabbedBy = 0
    if (victim.pose === 'held') pose(victim, 'fall')
  }
}
function resolveGrabs(m, commands) {
  for (const p of m.players) {
    if (p.grabbedBy && !m.players.some((q) => q.id === p.grabbedBy && q.holding === p.id)) releaseGrab(m, p)
    if (!p.holding) continue
    const q = m.players.find((v) => v.id === p.holding)
    if (!p.alive || !q?.alive || q.grabbedBy !== p.id || p.stun || p.pose !== 'grab') {
      releaseGrab(m, p)
      continue
    }
    const input = commands.get(p.id) || EMPTY
    const prev = { x: q.x, y: q.y, z: q.z, grounded: q.grounded }
    q.x = p.x + 0.96 * Math.sin(p.yaw)
    q.z = p.z + 0.96 * Math.cos(p.yaw)
    q.y = p.y + 0.08
    q.yaw = p.yaw + Math.PI
    q.vx = q.vy = q.vz = 0
    q.grounded = false
    m.terrain?.move(q, prev, true)
    if (q.time >= 1.08 - EPS) {
      releaseGrab(m, p)
      q.invuln = 0.24
      continue
    }
    // Buttons during the initial catch cannot trigger a throw accidentally.
    const dir = direction(input)
    if (p.time >= 1.04 || (p.time >= 0.25 - EPS && (dir || input.special))) {
      releaseGrab(m, p)
      if (dir === 2) p.yaw = Math.atan2(input.x || 0, input.z || 0)
      p.moveDir = dir
      pose(p, 'throw')
      event(m, 'throw', p, { target: q.id })
      applyHit(m, { p, q, x: Math.sin(p.yaw), z: Math.cos(p.yaw), kind: 'throw', dir, heavy: true, damage: 11 })
    } else if (input.attack && !input.shield && p.pummelCd <= EPS) {
      p.pummelCd = 0.22
      dealDamage(m, p, q, 3)
    }
  }
}
function dealDamage(m, p, q, damage) {
  q.damage = Math.min(999, q.damage + damage)
  m.lastHits.set(q.id, { id: p.id, tick: m.tick })
  event(m, 'hit', q, { id: p.id, target: q.id, damage })
}
function applyHit(m, { p, q, x, z, heavy, kind, damage, dir }) {
  if (kind === 'grab') {
    if (p.stun || p.holding || p.grabbedBy || q.holding || q.grabbedBy) return
    p.holding = q.id
    p.yaw = Math.atan2(x, z)
    p.pummelCd = 0
    q.grabbedBy = p.id
    q.stun = q.vx = q.vy = q.vz = 0
    pose(q, 'held')
    return
  }
  if (q.pose === 'shield') {
    const perfect = q.time < 0.12
    if (perfect) {
      releaseGrab(m, p)
      p.stun = 0.32
      p.vx = -x * 6
      p.vz = -z * 6
      p.pose = 'hit'
      p.time = 0
    } else {
      q.vx = x * (heavy ? 6 : 3)
      q.vz = z * (heavy ? 6 : 3)
    }
    event(m, 'block', q, { target: p.id, perfect })
    return
  }
  releaseGrab(m, q)
  const power = q.damage * (m.mode === 'royale' ? 0.85 : 1)
  const launch = PROFILES[q.fighter][3]
  const speed = launch * (heavy ? 10.4 + 0.106 * power : 6.8 + 0.076 * power)
  const rise = launch * (heavy ? 5.5 + 0.049 * power : 3.6 + 0.037 * power)
  const horizontal = speed * (dir === 1 ? 0.46 : dir === -1 ? 0.72 : dir === 2 ? 1.08 : 1)
  q.vx = x * horizontal
  q.vz = z * horizontal
  if (dir === 1) q.vy = rise + speed * 0.62
  else if (dir === -1) q.vy = kind === 'throw' || q.grounded ? rise * 1.2 : -speed * 0.95
  else q.vy = rise * (dir === 2 ? 0.89 : 1)
  q.stun = Math.min(0.82, heavy ? 0.29 + 0.0024 * power : 0.19 + 0.00155 * power)
  q.grounded = false
  q.pose = 'hit'
  q.time = 0
  dealDamage(m, p, q, damage)
}

function separate(players) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i]
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]
      if (a.grabbedBy || b.grabbedBy || Math.abs(a.y - b.y) > 1.55 || a.pose === 'dodge' || b.pose === 'dodge')
        continue
      const d = distance(a, b)
      if (d >= 1.04) continue
      const push = (1.04 - d) * 0.5
      const dx = d ? (a.x - b.x) / d : 1,
        dz = d ? (a.z - b.z) / d : 0
      a.x += push * dx
      a.z += push * dz
      b.x -= push * dx
      b.z -= push * dz
    }
  }
}

function knockOut(m, p) {
  releaseGrab(m, p)
  const hit = m.lastHits.get(p.id)
  const attacker = hit && m.tick - hit.tick < 5 / DT && m.players.find((q) => q.id === hit.id)
  if (attacker) attacker.kos++
  m.lastHits.delete(p.id)
  p.falls++
  p.alive = false
  p.respawn = m.mode === 'brawl' ? 1.7 : 0
  p.vx = 0
  p.vy = 0
  p.vz = 0
  pose(p, 'ko')
  event(m, 'ko', p, { id: attacker?.id || 0, target: p.id })
}

function pickups(m, players) {
  m.coins.forEach((coin, i) => {
    if (!coin.active) {
      m.coinTimers[i] -= DT
      if (m.coinTimers[i] <= EPS) coin.active = true
      else return
    }
    for (const p of players) {
      if (
        (!p.damage && (p.bot || !m.terrain || m.mode === 'royale')) ||
        Math.abs(p.y - (coin.y ?? 0)) > 1.3 ||
        distance(p, coin) > 0.95 ||
        p.stun > EPS
      )
        continue
      const heal = Math.min(18, p.damage)
      p.coins++
      p.damage -= heal
      coin.active = false
      m.coinTimers[i] = 13
      event(m, 'heal', p, { x: coin.x, y: (coin.y ?? 0) + 0.85, z: coin.z, damage: heal })
      break
    }
  })
}

function closeRound(m) {
  const remaining = m.players.filter(living)
  if (remaining.length > 1 && m.remaining > EPS) return
  // At time, rank remaining fighters by damage, then KOs and central position.
  const winner = remaining.sort(
    (a, b) => a.damage - b.damage || b.kos - a.kos || distance(a, m.center) - distance(b, m.center),
  )[0]
  if (winner) {
    winner.wins++
    const { id, name, fighter, slot } = winner
    m.winner = { id, name, fighter, slot }
  }
  m.phase = 'result'
  m.remaining = RESULTS
}

export function stepMatch(m, inputs = new Map()) {
  m.tick++
  for (const p of m.players) {
    const seq = inputs.get(p.id)?.seq
    if (seq !== undefined) p.seq = seq
  }
  if (m.mode === 'royale') {
    m.remaining = Math.max(0, m.remaining - DT)
    if (m.phase === 'countdown') {
      if (m.remaining <= EPS) {
        m.phase = 'live'
        m.remaining = m.duration
      }
      return
    }
    if (m.phase === 'result') {
      if (m.remaining <= EPS) beginRound(m)
      return
    }
    m.radius = 1 + (m.startRadius - 1) * Math.min(1, m.remaining / (m.duration - (m.terrain ? 27 : 7)))
  }
  if (m.engine) {
    for (const p of m.players)
      if (!p.alive && m.mode === 'brawl' && (p.respawn -= DT) <= EPS) spawn(m, p)
    m.engine.step(m, inputs, event)
  } else legacyStep(m, inputs)
  const livingPlayers = m.players.filter(living)
  pickups(m, livingPlayers)
  for (const p of livingPlayers) {
    const end = SUMMITS[m.map]
    if (
      end &&
      m.mode === 'brawl' &&
      !p.bot &&
      !p.star &&
      distance(p, end) < 1.85 &&
      Math.abs(p.y - end.y) < 2.25
    ) {
      p.star = true
      event(m, 'star', p)
    }
    const r = distance(p, m.center)
    if (m.terrain ? m.terrain.out(p) || p.damage >= 165 : r > RADIUS + 5 || p.y < -4.6) {
      knockOut(m, p)
      continue
    }
    if (m.mode === 'royale' && m.tick % 36 === 0 && r > m.radius && p.invuln <= EPS) {
      const damage = m.remaining < 15 ? 10 : 4
      p.damage += damage
      p.vx += ((p.x - m.center.x) / r) * 3.2
      p.vz += ((p.z - m.center.z) / r) * 3.2
      event(m, 'storm', p, { damage })
      if (p.damage >= 165) knockOut(m, p)
    }
  }
  if (m.mode === 'royale') closeRound(m)
}

function legacyStep(m, inputs) {
  // All controllers observe the same completed frame.
  const commands = new Map()
  for (const p of m.players) if (p.alive) commands.set(p.id, p.bot ? chooseInput(m, p) : inputs.get(p.id) || EMPTY)
  for (const p of m.players) {
    if (!p.alive) {
      if (m.mode === 'brawl' && (p.respawn -= DT) <= EPS) spawn(m, p)
      continue
    }
    const input = commands.get(p.id)
    if (
      m.terrain &&
      !p.bot &&
      (input.attack || input.special || input.grab) &&
      !input.x &&
      !input.z &&
      !p.stun &&
      !MOVES[p.pose]
    ) {
      let gap = 3.75
      for (const q of m.players) {
        if (q === p || !q.alive || Math.abs(q.y - p.y) > 2) continue
        const d = distance(q, p)
        if (d < gap) {
          gap = d
          p.yaw = Math.atan2(q.x - p.x, q.z - p.z)
        }
      }
    }
    const action = stepPlayer(p, input, DT, m.terrain)
    if (action) event(m, action, p)
  }
  resolveGrabs(m, commands)
  const livingPlayers = m.players.filter(living)
  // Gather contacts before applying any hit so same-frame trades are possible.
  for (const hit of findContacts(m, livingPlayers)) applyHit(m, hit)
  separate(livingPlayers)
}

// Snapshot consumes pending events once per room, before broadcasting to all.
export function snapshot(m) {
  const { tick, mode, players, coins, phase, round, remaining, radius, winner } = m
  return {
    t: 'state',
    ...(m.engine && { native: true, items: m.items || [] }),
    map: m.map,
    center: m.center,
    tick,
    mode,
    players,
    coins,
    events: m.events.splice(0),
    phase,
    round,
    remaining,
    radius,
    winner,
    alive: players.filter(living).length,
  }
}
