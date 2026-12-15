// Compact world snapshots keep the 32-player stream manageable.
// Only simulation state crosses the socket. Never send terrain or disc buffers.
import { FIGHTERS, EXTRA, stormCenter } from './sim.js'
import { shortTag } from './protocol.js'
import { writeCompanion, receiveCompanion } from './companion.js'
import { costumes } from './costumes.js'
import { itemVisual } from './items.js'
const roster = [...FIGHTERS, ...EXTRA, 'Sk']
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
// PeerJS rejects JSON messages of 16,300 bytes or more. Use fixed-size
// records in native matches so even 32 pairs of Climbers, 64 items, 80
// coins and 96 events together stay under that limit. No heap data is
// copied: only the fields below can leave a host or reach the next one.
function encode(rows, stride, limit, write) {
  check(rows.length <= limit)
  const bytes = new Uint8Array(rows.length * stride)
  const v = new DataView(bytes.buffer)
  rows.forEach((row, j) => write(v, j * stride, row))
  // At 31 guests every padding byte repeats 620 times per second. Omit
  // zeros using one presence mask per eight bytes, unless that costs more.
  const sparse = new Uint8Array(bytes.length + 1 + Math.ceil(bytes.length / 8))
  sparse[0] = rows.length
  let end = 1
  for (let i = 0; i < bytes.length; i += 8) {
    const mask = end++
    for (let j = 0; j < 8; j++) {
      if (!bytes[i + j]) continue
      sparse[mask] |= 1 << j
      sparse[end++] = bytes[i + j]
    }
  }
  if (end + 3 <= bytes.length) return '.' + btoa(String.fromCharCode(...sparse.subarray(0, end)))
  return btoa(String.fromCharCode(...bytes))
}
function decode(raw, stride, limit, read) {
  check(typeof raw === 'string' && raw.length <= 4 * Math.ceil((stride * limit) / 3))
  const sparse = raw.startsWith('.')
  let text
  try {
    text = atob(sparse ? raw.slice(1) : raw)
  } catch {
    check(false)
  }
  const count = sparse ? text.charCodeAt(0) : text.length / stride
  check(Number.isInteger(count) && count <= limit)
  const bytes = new Uint8Array(count * stride)
  if (sparse) {
    let next = 1
    for (let i = 0; i < bytes.length; i += 8) {
      const mask = text.charCodeAt(next++)
      for (let j = 0; j < 8; j++) {
        if (mask & (1 << j)) bytes[i + j] = text.charCodeAt(next++)
      }
    }
    check(next === text.length)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i)
  }
  const v = new DataView(bytes.buffer)
  return Array.from({ length: count }, (_, j) => read(v, j * stride))
}

const packedFlags = (p) => flags.reduce((f, key, i) => f | (p[key] ? 1 << i : 0), 0)
const actors = [
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'yaw',
  'time',
  'damage',
  'invuln',
  'stun',
  'respawn',
  'attackCd',
  'specialCd',
  'dodgeCd',
  'guardCd',
  'grabCd',
  'pummelCd',
]
const counters = ['kos', 'falls', 'wins', 'coins']
const companion = { Kb: 4, Pp: 10, Gw: 24, De: 38 }
const actorBytes = 152

function writeActor(v, i, p) {
  const tag = name(p.name)
  for (let j = 0; j < tag.length; j++) v.setUint8(i + j, tag.charCodeAt(j))
  v.setUint8(i + 4, roster.indexOf(p.fighter))
  v.setUint8(i + 5, poses.indexOf(p.pose))
  v.setUint16(i + 6, packedFlags(p), true)
  v.setUint32(i + 8, p.id, true)
  v.setUint32(i + 12, p.grabbedBy, true)
  v.setUint32(i + 16, p.holding, true)
  v.setUint8(i + 20, p.slot)
  v.setUint8(i + 21, p.costume)
  v.setUint8(i + 22, p.jumps)
  v.setInt8(i + 23, p.moveDir)
  v.setFloat64(i + 24, p.seq || 0, true)
  counters.forEach((k, j) => v.setUint16(i + 32 + j * 2, p[k], true))
  actors.forEach((k, j) => v.setFloat32(i + 40 + j * 4, p[k] ?? 0, true))
  v.setInt16(i + 112, p.animation ?? -1, true)
  v.setInt16(i + 114, p.motion ?? 0, true)
  v.setFloat32(i + 116, p.frame ?? 0, true)
  v.setFloat32(i + 120, p.itemScale ?? 1, true)
  v.setInt16(i + 124, p.heldItem ?? -1, true)
  v.setUint8(i + 126, p.capFlags)
  v.setUint8(i + 127, +!!p.shield)
  const nativeKind = companion[p.fighter]
  if (nativeKind) writeCompanion(v, i + 128, { ...p, nativeKind })
}

function readActor(v, i) {
  const p = {
    name: name(String.fromCharCode(...new Uint8Array(v.buffer, i, 4))),
    fighter: roster[v.getUint8(i + 4)],
    pose: poses[v.getUint8(i + 5)],
    id: v.getUint32(i + 8, true),
    grabbedBy: v.getUint32(i + 12, true),
    holding: v.getUint32(i + 16, true),
    slot: v.getUint8(i + 20),
    costume: v.getUint8(i + 21),
    jumps: v.getUint8(i + 22),
    moveDir: v.getInt8(i + 23),
    seq: v.getFloat64(i + 24, true),
    animation: v.getInt16(i + 112, true),
    motion: v.getInt16(i + 114, true),
    frame: v.getFloat32(i + 116, true),
    itemScale: v.getFloat32(i + 120, true),
    heldItem: v.getInt16(i + 124, true),
    capFlags: v.getUint8(i + 126),
    shield: !!v.getUint8(i + 127),
  }
  const bits = v.getUint16(i + 6, true)
  flags.forEach((k, j) => (p[k] = !!(bits & (1 << j))))
  counters.forEach((k, j) => (p[k] = v.getUint16(i + 32 + j * 2, true)))
  actors.forEach((k, j) => (p[k] = v.getFloat32(i + 40 + j * 4, true)))
  check(
    Number.isSafeInteger(p.seq) &&
      p.seq >= 0 &&
      validNumbers(actors.map((k) => p[k])) &&
      [p.x, p.y, p.z, p.vx, p.vy, p.vz].every((n) => Math.abs(n) < 32768) &&
      p.animation >= -1 &&
      p.animation <= 1023 &&
      p.motion >= -1 &&
      p.motion <= 1023 &&
      p.frame >= 0 &&
      p.frame <= 16000 &&
      p.heldItem >= -1 &&
      p.heldItem <= 1023 &&
      p.itemScale >= 0.34 &&
      p.itemScale <= 3,
  )
  if (companion[p.fighter]) {
    const details = { kind: companion[p.fighter] }
    receiveCompanion(v, i + 128, details)
    for (const key of ['partner', 'spit', 'hat', 'hiddenParts']) p[key] = details[key]
  }
  return p
}

const axes = ['x', 'y', 'z'],
  velocities = ['vx', 'vy', 'vz']
const angle = Math.PI / 32768
export const itemBytes = 56
export function writeItem(v, i, e) {
  v.setUint16(i, e.itemKind, true)
  v.setUint16(i + 2, e.serial, true)
  for (let j = 0; j < 3; j++) {
    v.setFloat32(i + 4 + j * 4, e[axes[j]], true)
    v.setFloat32(i + 16 + j * 4, e[velocities[j]] ?? 0, true)
    v.setInt16(i + 28 + j * 2, Math.round((e.rotation?.[j] || 0) / angle), true)
    const scale = Math.round((e.scale?.[j] ?? 1) * 1024)
    v.setInt16(i + 34 + j * 2, Math.max(-32768, Math.min(32767, scale)), true)
  }
  v.setUint32(i + 40, e.hide, true)
  v.setFloat32(i + 44, e.frame ?? 0, true)
  v.setUint16(i + 48, Math.round((e.radius || 0) * 128), true)
  v.setInt16(i + 50, e.animation ?? -1, true)
  v.setUint16(i + 52, (e.motion & 1023) | (e.held ? 1024 : 0) | (e.drop ? 2048 : 0), true)
  v.setInt8(i + 54, e.owner ?? -1)
}
export function readItem(v, i) {
  const itemKind = v.getUint16(i, true),
    bits = v.getUint16(i + 52, true)
  const e = {
    itemKind,
    kind: itemVisual(itemKind),
    serial: v.getUint16(i + 2, true),
    rotation: [],
    scale: [],
    hide: v.getUint32(i + 40, true),
    frame: v.getFloat32(i + 44, true),
    radius: v.getUint16(i + 48, true) / 128,
    animation: v.getInt16(i + 50, true),
    motion: bits & 1023,
    held: !!(bits & 1024),
    drop: !!(bits & 2048),
    owner: v.getInt8(i + 54),
  }
  for (let j = 0; j < 3; j++) {
    e[axes[j]] = v.getFloat32(i + 4 + j * 4, true)
    e[velocities[j]] = v.getFloat32(i + 16 + j * 4, true)
    e.rotation.push(v.getInt16(i + 28 + j * 2, true) * angle)
    e.scale.push(v.getInt16(i + 34 + j * 2, true) / 1024)
  }
  check(
    itemKind <= 511 &&
      e.animation >= -1 &&
      e.animation <= 1023 &&
      e.owner >= -1 &&
      e.owner < 32 &&
      [e.x, e.y, e.z, e.vx, e.vy, e.vz, e.frame].every((n) => Math.abs(n) < 32768),
  )
  return e
}

function writeEvent(v, i, e) {
  v.setUint8(i, eventTypes.indexOf(e.type))
  v.setUint32(i + 1, e.id, true)
  v.setUint32(i + 5, e.target, true)
  axes.forEach((k, j) => v.setFloat32(i + 9 + j * 4, e[k], true))
  v.setFloat32(i + 21, e.damage || 0, true)
}
function readEvent(v, i) {
  return [
    v.getUint8(i),
    v.getUint32(i + 1, true),
    v.getUint32(i + 5, true),
    ...axes.map((_, j) => v.getFloat32(i + 9 + j * 4, true)),
    v.getFloat32(i + 21, true),
  ]
}
function writeCoin(v, i, c) {
  axes.forEach((k, j) => v.setFloat32(i + j * 4, c[k] || 0, true))
  v.setUint8(i + 12, +c.active)
}
function readCoin(v, i) {
  return [...axes.map((_, j) => v.getFloat32(i + j * 4, true)), v.getUint8(i + 12)]
}

export function pack(data) {
  const header = {
    t: 'frame',
    tick: data.tick,
    phase: data.phase,
    round: data.round,
    remaining: r(data.remaining),
    radius: r(data.radius),
    winner: data.winner?.id || 0,
  }
  if (data.native) {
    return {
      ...header,
      native: true,
      players: encode(data.players, actorBytes, 32, writeActor),
      items: encode(data.items || [], itemBytes, 64, writeItem),
      events: encode(data.events.slice(0, 96), 25, 96, writeEvent),
      coins: encode(data.coins, 13, 80, writeCoin),
    }
  }
  return {
    ...header,
    players: data.players.map((p) => [
      p.name,
      roster.indexOf(p.fighter),
      poses.indexOf(p.pose),
      packedFlags(p),
      ...numeric.map((key) => r(p[key] || 0)),
    ]),
    events: data.events
      .slice(0, 96)
      .map((e) => [eventTypes.indexOf(e.type), e.id, e.target || 0, r(e.x), r(e.y), r(e.z), e.damage || 0]),
    coins: data.coins.map((c) => [r(c.x), r(c.y || 0), r(c.z), +c.active]),
  }
}
function legacyPlayer(row) {
  check(Array.isArray(row) && row.length === 4 + numeric.length && validNumbers(row.slice(1)))
  const p = { name: name(row[0]), fighter: roster[row[1]], pose: poses[row[2]] }
  numeric.forEach((k, i) => (p[k] = row[4 + i]))
  flags.forEach((k, i) => (p[k] = !!(row[3] & (1 << i))))
  return p
}

export function unpack(data, map, mode, expanded = true) {
  const { tick, round, remaining, radius, phase } = data
  check(validNumbers([tick, round, remaining, radius]) && ['countdown', 'live', 'result'].includes(phase))
  const native = data.native === true
  let players, items, eventRows, coinRows
  if (native) {
    check(map !== 'arena' && Number.isSafeInteger(tick) && tick >= 0 && Number.isSafeInteger(round))
    players = decode(data.players, actorBytes, 32, readActor)
    items = decode(data.items, itemBytes, 64, readItem)
    eventRows = decode(data.events, 25, 96, readEvent)
    coinRows = decode(data.coins, 13, 80, readCoin)
  } else {
    check(
      Array.isArray(data.players) &&
        data.players.length <= 32 &&
        Array.isArray(data.events) &&
        data.events.length <= 96 &&
        Array.isArray(data.coins) &&
        data.coins.length <= 80,
    )
    players = data.players.map(legacyPlayer)
    eventRows = data.events
    coinRows = data.coins
  }
  const seen = new Set(),
    slots = new Set()
  for (const p of players) {
    check(
      Number.isInteger(p.costume) &&
        costumes(p.fighter, !native || expanded)[p.costume] &&
        (native || p.fighter !== 'Sk') &&
        p.pose &&
        p.slot >= 0 &&
        p.slot < 32 &&
        Number.isInteger(p.slot) &&
        !seen.has(p.id) &&
        !slots.has(p.slot),
    )
    seen.add(p.id)
    slots.add(p.slot)
  }
  const events = eventRows.map((e) => {
    check(validNumbers(e) && e.length === 7 && eventTypes[e[0]])
    return { type: eventTypes[e[0]], id: e[1], target: e[2], x: e[3], y: e[4], z: e[5], damage: e[6] }
  })
  const coins = coinRows.map((c) => {
    check(validNumbers(c) && c.length === 4)
    return { x: c[0], y: c[1], z: c[2], active: !!c[3] }
  })
  return {
    t: 'state',
    ...(native ? { native, items } : {}),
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
