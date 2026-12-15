// Optional host for servers that have no cartridge. Browser storage and all
// rendering remain separate from this local worker's 60 Hz simulation.
import { makeTerrain } from './terrain.js'
import { createMatch, stepMatch, joinPlayer, leavePlayer, snapshot, DT } from './sim.js'
import { unpack, pack } from './wire.js'
let game,
  latest = 0,
  acc = 0
const inputs = new Map(),
  times = new Map()
let currentPeers = [],
  awaitingReconnect = null
function sync(peers) {
  currentPeers = peers
  for (const q of peers) awaitingReconnect?.delete(q.id)

  for (const p of game.players.slice()) {
    if (!p.bot && !awaitingReconnect?.has(p.id) && !peers.some((q) => q.id === p.id)) {
      leavePlayer(game, p.id)
      inputs.delete(p.id)
      times.delete(p.id)
    }
  }
  for (const q of peers) {
    const player = game.players.find((p) => p.id === q.id)
    if (player) Object.assign(player, { fighter: q.fighter, costume: q.costume || 0 })
    else joinPlayer(game, q)
  }
}
self.onmessage = ({ data }) => {
  if (data.t === 'lead') {
    const { rom, map, mode, expanded, previous, peers } = data
    game = createMatch(mode, map === 'arena' ? null : makeTerrain(rom, map), map, expanded)
    if (previous) {
      const state = unpack(previous, map, mode)
      for (const k of ['tick', 'round', 'phase', 'remaining', 'radius', 'players', 'coins', 'winner'])
        game[k] = state[k]
      game.coinTimers = game.coins.map((c) => (c.active ? 0 : 6))
      if (data.handoff) {
        // Peers rejoin one at a time after a Pages host disconnects.
        // Keep their slots and damage while the new data channels open.
        awaitingReconnect = new Set(game.players.filter((p) => !p.bot).map((p) => p.id))
        setTimeout(() => {
          awaitingReconnect = null
          sync(currentPeers)
        }, 4000)
      }
    }
    sync(peers)
    latest = performance.now()
  } else if (data.t === 'members') sync(data.peers)
  else if (data.t === 'commands') {
    for (const [id, input] of data.updates) {
      // A display frame may send several inputs together. Keep a brief tap
      // until the simulation consumes it.
      const previous = inputs.get(id)
      if (previous && previous.seq !== game.players.find((p) => p.id === id)?.seq) {
        for (const k of ['jump', 'attack', 'special', 'grab', 'shield', 'dodge', 'up', 'down'])
          input[k] ||= previous[k]
      }
      inputs.set(id, input)
      times.set(id, performance.now())
    }
  }
}
setInterval(() => {
  if (!game) return
  const now = performance.now()
  acc += Math.min(0.125, (now - latest) * 0.001)
  latest = now
  for (const [id, t] of times)
    if (now - t > 500) {
      inputs.delete(id)
      times.delete(id)
    }
  while (acc >= DT) {
    acc -= DT
    stepMatch(game, inputs)
    if (game.tick % 3 === 0) postMessage(pack(snapshot(game)))
  }
}, 8)
