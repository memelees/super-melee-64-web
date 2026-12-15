import { MAPS, FIGHTERS, EXTRA } from './sim.js'
import { costumes } from './costumes.js'
export function asInput(msg) {
  if (
    !Number.isSafeInteger(msg.seq) ||
    msg.seq < 0 ||
    !Number.isFinite(msg.x) ||
    !Number.isFinite(msg.z) ||
    Math.abs(msg.x) > 1 ||
    Math.abs(msg.z) > 1
  )
    return
  for (const key of ['jump', 'attack', 'special', 'dodge', 'up', 'down', 'grab', 'shield']) {
    if (msg[key] !== undefined && typeof msg[key] !== 'boolean') return
  }
  return {
    seq: msg.seq,
    x: msg.x,
    z: msg.z,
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

export function normalizeJoin(message) {
  const mode = message.mode ?? 'royale'
  if (mode !== 'royale' && mode !== 'brawl') return
  if (typeof (message.room ?? '') !== 'string' || typeof (message.name ?? '') !== 'string') return
  const room = (message.room || '').trim().toUpperCase()
  if (room && !/^[A-Z0-9]{6}$/.test(room)) return
  const fighter = message.fighter ?? FIGHTERS[0]
  const map = message.map ?? 'arena'
  if (!Object.hasOwn(MAPS, map) || typeof map !== 'string') return
  if (!FIGHTERS.includes(fighter) && !(EXTRA.includes(fighter) && message.expanded === true)) return
  const name = shortTag(message.name)
  const expanded = message.expanded === true
  const costume = message.costume ?? 0
  if (!Number.isInteger(costume) || !costumes(fighter, expanded)[costume]) return
  return { mode, room, name, fighter, map, expanded, costume }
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
  if (
    typeof fighter !== 'string' ||
    !Number.isInteger(costume) ||
    !costumes(fighter, player.expanded)[costume]
  )
    return false
  player.fighter = fighter
  player.costume = costume
  return true
}
