// Compact world snapshots keep the 32-player stream manageable.
// Only simulation state crosses the socket. Never send terrain or disc buffers.
import { FIGHTERS, EXTRA, stormCenter } from './sim.js'
import { shortTag } from './protocol.js'
const roster = [...FIGHTERS, ...EXTRA]
const poses = [
  'idle',
  'run',
  'jump',
  'fall',
  'attack',
  'special',
  'dodge',
  'hit',
  'ko',
  'shield',
  'grab',
  'held',
  'throw',
]
const eventTypes = [
  'spawn',
  'hit',
  'ko',
  'heal',
  'storm',
  'jump',
  'attack',
  'special',
  'dodge',
  'shield',
  'block',
  'star',
  'grab',
  'throw',
]
const numeric = [
  'id',
  'slot',
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'yaw',
  'time',
  'damage',
  'kos',
  'falls',
  'wins',
  'seq',
  'jumps',
  'invuln',
  'stun',
  'respawn',
  'attackCd',
  'specialCd',
  'dodgeCd',
  'guardCd',
  'coins',
  'costume',
  'grabCd',
  'grabbedBy',
  'holding',
  'moveDir',
  'pummelCd',
]
const flags = [
  'bot',
  'alive',
  'grounded',
  'jumpHeld',
  'dodgeHeld',
  'swimming',
  'queued',
  'star',
  'recoveryUsed',
]
const r = (n) => Math.round(n * 1000) / 1000
const name = shortTag
function check(ok) {
  if (!ok) throw Error('Invalid match state')
}
function validNumbers(row) {
  return Array.isArray(row) && row.every((n) => Number.isFinite(n) && Math.abs(n) < 1e12)
}
export function pack(data) {
  return {
    t: 'frame',
    tick: data.tick,
    phase: data.phase,
    round: data.round,
    remaining: r(data.remaining),
    radius: r(data.radius),
    winner: data.winner?.id || 0,
    players: data.players.map((p) => [
      p.name,
      roster.indexOf(p.fighter),
      poses.indexOf(p.pose),
      flags.reduce((f, key, i) => f + (p[key] ? 1 << i : 0), 0),
      ...numeric.map((key) => r(p[key] || 0)),
    ]),
    events: data.events
      .slice(0, 96)
      .map((e) => [eventTypes.indexOf(e.type), e.id, e.target || 0, r(e.x), r(e.y), r(e.z), e.damage || 0]),
    coins: data.coins.map((c) => [r(c.x), r(c.y || 0), r(c.z), +c.active]),
  }
}
export function unpack(data, map, mode) {
  const { tick, round, remaining, radius, phase } = data
  check(validNumbers([tick, round, remaining, radius]) && ['countdown', 'live', 'result'].includes(phase))
  check(
    Array.isArray(data.players) &&
      data.players.length <= 32 &&
      Array.isArray(data.events) &&
      data.events.length <= 96 &&
      Array.isArray(data.coins) &&
      data.coins.length <= 80,
  )
  const seen = new Set(),
    slots = new Set()
  const players = data.players.map((row) => {
    check(Array.isArray(row) && row.length === 4 + numeric.length && validNumbers(row.slice(1)))
    const p = { name: name(row[0]), fighter: roster[row[1]], pose: poses[row[2]] }
    numeric.forEach((k, i) => (p[k] = row[4 + i]))
    flags.forEach((k, i) => (p[k] = !!(row[3] & (1 << i))))
    check(
      Number.isInteger(p.costume) &&
        p.costume >= 0 &&
        p.costume < 8 &&
        p.fighter &&
        p.pose &&
        p.slot >= 0 &&
        p.slot < 32 &&
        Number.isInteger(p.slot) &&
        !seen.has(p.id) &&
        !slots.has(p.slot),
    )
    seen.add(p.id)
    slots.add(p.slot)
    return p
  })
  const events = data.events.map((e) => {
    check(validNumbers(e) && e.length === 7 && eventTypes[e[0]])
    return { type: eventTypes[e[0]], id: e[1], target: e[2], x: e[3], y: e[4], z: e[5], damage: e[6] }
  })
  const coins = data.coins.map((c) => {
    check(validNumbers(c) && c.length === 4)
    return { x: c[0], y: c[1], z: c[2], active: !!c[3] }
  })
  return {
    t: 'state',
    tick,
    phase,
    round,
    remaining,
    radius,
    players,
    events,
    coins,
    map,
    mode,
    center: map === 'arena' ? { x: 0, z: 0 } : stormCenter(map),
    winner: players.find((p) => p.id === data.winner) || null,
    alive: players.filter((p) => p.alive).length,
  }
}
