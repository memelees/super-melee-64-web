import { MAPS, FIGHTERS, EXTRA } from './sim.js'
import { costumes } from './costumes.js'
export function asInput(msg) {
  if (
    !Number.isSafeInteger(msg.seq) ||
    msg.seq < 0 ||
    !Number.isFinite(msg.x) ||
    !Number.isFinite(msg.z) ||
    Math.abs(msg.x) > 1 ||
    Math.abs(msg.z) > 1 ||
    (msg.cameraYaw !== undefined && (!Number.isFinite(msg.cameraYaw) || Math.abs(msg.cameraYaw) > Math.PI))
  )
    return
  for (const key of ['jump', 'attack', 'special', 'dodge', 'up', 'down', 'grab', 'shield']) {
    if (msg[key] !== undefined && typeof msg[key] !== 'boolean') return
  }
  return {
    seq: msg.seq,
    x: msg.x,
    z: msg.z,
    cameraYaw: msg.cameraYaw,
    jump: !!msg.jump,
    attack: !!msg.attack,
    special: !!msg.special,
    dodge: !!msg.dodge,
    shield: !!msg.shield,
    up: !!msg.up,
    down: !!msg.down,
    grab: !!msg.grab,
  }
}

// Transformations and partners have costume files but are not selectable.
function selectable(fighter, costume, expanded) {
  return (
    (FIGHTERS.includes(fighter) || (expanded && EXTRA.includes(fighter))) &&
    Number.isInteger(costume) &&
    !!costumes(fighter, expanded)[costume]
  )
}

export function normalizeJoin(message) {
  const mode = message.mode ?? 'royale'
  if (mode !== 'royale' && mode !== 'brawl') return
  if (typeof (message.room ?? '') !== 'string' || typeof (message.name ?? '') !== 'string') return
  const room = (message.room || '').trim().toUpperCase()
  if (room && !/^[A-Z0-9]{6}$/.test(room)) return
  const fighter = message.fighter ?? FIGHTERS[0]
  const map = message.map ?? 'arena'
  if (!Object.hasOwn(MAPS, map) || typeof map !== 'string') return
  const name = shortTag(message.name)
  const expanded = message.expanded === true
  const costume = message.costume ?? 0
  if (!selectable(fighter, costume, expanded)) return
  const native = map !== 'arena' && message.native === true
  return { mode, room, name, fighter, map, expanded, costume, native }
}

// Anyone in a native room may become its host and needs the same roster.
export function roomKey({ native, expanded, map, mode, room }) {
  const build = native ? (expanded ? 'aka' : 'native') : 'js'
  return [build, map, mode, room || 'open'].join('-')
}

export function shortTag(str) {
  const raw =
    typeof str === 'string'
      ? str
          .slice(0, 48)
          .normalize('NFKC')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 4)
      : ''
  return raw ? (raw + '00').slice(0, Math.max(raw.length, 3)) : 'ACE'
}

export function applySelection(player, msg) {
  const { fighter, costume = 0 } = msg
  if (!selectable(fighter, costume, player.expanded)) return false
  player.fighter = fighter
  player.costume = costume
  return true
}
