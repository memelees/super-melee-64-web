import { asInput, normalizeJoin, applySelection, roomKey } from './public/protocol.js'
import { serveAkaneia } from './local-akaneia.js'
import { pack, unpack } from './public/wire.js'
import { makeTerrain } from './public/terrain.js'
import { existsSync, openAsBlob } from 'node:fs'
import { readCartridge } from './public/import.js'
import { WORLD_CAPACITY, MAPS } from './public/sim.js'
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { CAPACITY, DT, createMatch, joinPlayer, leavePlayer, stepMatch, snapshot } from './public/sim.js'

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url))
const VENDOR = new Map(
  ['three.module.js', 'three.core.js'].map((name) => [
    '/vendor/' + name,
    fileURLToPath(new URL('./node_modules/three/build/' + name, import.meta.url)),
  ]),
)
// The Mac launcher can reuse the three engine files in a local static build.
// Limit the file server to these names, even for builds outside the project.
const ADVENTURE = new Map(
  ['sm64coopdx.js', 'sm64coopdx.wasm', 'sm64coopdx.data', 'THIRD-PARTY-NOTICES.txt'].map((name) => [
    '/engine/' + name,
    fileURLToPath(new URL('./dist/engine/' + name, import.meta.url)),
  ]),
)
ADVENTURE.set('/vendor/peerjs.min.js', fileURLToPath(new URL('./dist/vendor/peerjs.min.js', import.meta.url)))
const BATTLE = new Map(
  ['battle.js', 'battle.wasm'].map((name) => [
    '/engine/' + name,
    fileURLToPath(new URL('./dist/engine/' + name, import.meta.url)),
  ]),
)
const MIME = {
  '.data': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
}

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload))
}

function fail(response, status) {
  response.writeHead(status, { 'Content-Type': 'text/plain' })
  response.end(String(status))
}

async function serve(request, response, lobby, adventure) {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Cache-Control', 'no-cache')
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(response, 405)
  const path = decodeURIComponent(request.url.split('?')[0])
  if (path === '/local-akaneia') return serveAkaneia(request, response)
  if (path === '/health') {
    const { online, players, capacity, modes, counts } = lobby()
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    return response.end(
      JSON.stringify({ ok: true, online, players, capacity, modes, counts, worldCapacity: WORLD_CAPACITY }),
    )
  }
  if (
    !path.startsWith('/') ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.split('/').some((s) => s.startsWith('.'))
  )
    return fail(response, 404)
  const resource = path === '/' ? '/index.html' : path
  const type = MIME[extname(resource)]
  if (!type) return fail(response, 404)
  let file = VENDOR.get(resource) || (adventure && (ADVENTURE.get(resource) || BATTLE.get(resource)))
  if (!file) {
    const target = resolve(PUBLIC, '.' + resource)
    if (!target.startsWith(PUBLIC)) return fail(response, 404)
    file = await realpath(target)
    if (!file.startsWith(PUBLIC)) return fail(response, 404)
  }
  if (adventure && resource === '/index.html') {
    const html = (await readFile(file, 'utf8')).replace(
      '<html lang="en">',
      '<html lang="en" data-adventure' + ([...BATTLE.values()].every(existsSync) ? ' data-native' : '') + '>',
    )
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(html) })
    return response.end(request.method === 'HEAD' ? undefined : html)
  }
  const info = await stat(file)
  if (!info.isFile()) return fail(response, 404)
  response.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size })
  if (request.method === 'HEAD') return response.end()
  const stream = createReadStream(file)
  stream.on('error', () => response.destroy())
  response.on('close', () => stream.destroy())
  stream.pipe(response)
}

function validOrigin(req) {
  // Browsers include Origin on WebSocket upgrades. Non-browser clients may omit it.
  const value = req.headers.origin
  if (value === undefined) return true
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === value &&
      url.host === req.headers.host?.toLowerCase()
    )
  } catch {
    return false
  }
}

export async function localServer({ adventure = false } = {}) {
  const path = process.env.SM64_ROM
  const rom = path ? await readCartridge(await openAsBlob(path)) : null
  return createArenaServer(rom, adventure && [...ADVENTURE.values()].every(existsSync))
}
export function createArenaServer(rom = null, adventure = false) {
  // A dedicated host can supply its own local cartridge. On an asset-free
  // deployment the first active browser runs the same simulation in a Worker.
  const levels = new Map()
  const level = (map) => {
    if (!rom || map === 'arena') return null
    if (!levels.has(map)) levels.set(map, makeTerrain(rom, map))
    return levels.get(map)
  }
  const rooms = new Map()
  let nextId = 1
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 24576, perMessageDeflate: false })
  const http = createServer((req, res) => {
    serve(req, res, lobby, adventure).catch(() => {
      if (!res.headersSent) fail(res, 404)
      else res.destroy()
    })
  })
  function lobby() {
    const modes = { royale: 0, brawl: 0 }
    const counts = Object.fromEntries(Object.keys(MAPS).map((key) => [key, { royale: 0, brawl: 0 }]))
    let online = 0
    for (const room of rooms.values()) {
      online += room.peers.size
      if (!room.code) {
        modes[room.mode] += room.peers.size
        counts[room.map][room.mode] += room.peers.size
      }
    }
    return { t: 'lobby', counts, mode: 'royale', online, players: modes.royale, modes, capacity: CAPACITY }
  }
  function updateLobby() {
    const counts = lobby()
    for (const ws of sockets.clients) if (!ws.room) send(ws, counts)
  }
  function syncRoom(room, prefer = null) {
    if (room.match || !room.peers.size) return
    const peers = [...room.peers].map((p) => p.player)
    if (!prefer && room.leader?.hidden) prefer = [...room.peers].find((p) => !p.hidden)
    if (prefer || !room.peers.has(room.leader)) {
      if (room.leader && room.peers.has(room.leader)) send(room.leader, { t: 'stop' })
      room.leader = prefer || [...room.peers].find((p) => !p.hidden) || [...room.peers][0]
      room.lastFrame = performance.now()
      send(room.leader, {
        t: 'lead',
        mode: room.mode,
        map: room.map,
        expanded: room.expanded,
        native: room.native,
        peers,
        previous: room.previous,
      })
    } else send(room.leader, { t: 'members', peers })
  }
  function broadcast(room, packet) {
    for (const ws of room.peers) {
      if (ws.bufferedAmount > 1024 * 1024) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 128 * 1024) ws.send(packet)
    }
  }
  function leave(ws) {
    const room = ws.room
    if (room) {
      room.peers.delete(ws)
      room.inputs.delete(ws.id)
      if (room.match) leavePlayer(room.match, ws.id)
      else syncRoom(room)
      if (!room.peers.size) rooms.delete(room.key)
      ws.room = null
      ws.pending = null
      ws.seq = -1
      updateLobby()
    } else send(ws, lobby())
  }
  function report(ws, message) {
    send(ws, { t: 'error', message })
  }
  function join(ws, msg) {
    const data = normalizeJoin(msg)
    if (!data) return report(ws, 'Check the fighter, mode and six-character room code.')
    if (ws.room) return report(ws, 'Leave the current match before joining another.')
    const key = roomKey(data)
    let room = rooms.get(key)
    if (!room) {
      // Native matches need the elected browser's local disc, even if
      // this server has the cartridge for JavaScript simulation.
      const terrain = data.native ? null : level(data.map)
      const match =
        terrain || data.map === 'arena' ? createMatch(data.mode, terrain, data.map, data.expanded) : null
      room = {
        key,
        code: data.room,
        mode: data.mode,
        map: data.map,
        expanded: data.expanded,
        native: data.native,
        match,
        peers: new Set(),
        inputs: new Map(),
        previous: null,
      }
      rooms.set(key, room)
    }
    const capacity = room.map === 'arena' ? CAPACITY : WORLD_CAPACITY
    if (room.peers.size >= capacity)
      return report(
        ws,
        'All ' + (capacity === 8 ? 'eight' : capacity) + ' places are taken. Try another room.',
      )
    ws.player = {
      name: data.name,
      fighter: data.fighter,
      costume: data.costume,
      id: ws.id,
      expanded: data.expanded,
    }
    const p = room.match ? joinPlayer(room.match, ws.player) : null
    ws.room = room
    room.peers.add(ws)
    send(ws, { t: 'joined', id: ws.id, map: room.map, mode: room.mode, room: data.room, slot: p?.slot })
    syncRoom(room)
    updateLobby()
  }
  function handle(ws, msg) {
    if (!msg || typeof msg !== 'object') return report(ws, 'Invalid message.')
    switch (msg.t) {
      case 'frame': {
        const room = ws.room
        if (!room || room.match || room.leader !== ws) return
        if (!Number.isSafeInteger(msg.tick) || msg.tick < 0 || msg.tick <= (room.previous?.tick ?? -1)) return
        try {
          const state = unpack(msg, room.map, room.mode, room.expanded)
          if (state.players.length !== WORLD_CAPACITY || !!state.native !== room.native) return
          for (const p of state.players)
            if (!p.bot) {
              const owner = [...room.peers].find((s) => s.id === p.id)
              if (owner) {
                p.name = owner.player.name
                // The selection stays Zelda throughout a native transformation.
                if (!(room.native && owner.player.fighter === 'Zd' && p.fighter === 'Sk'))
                  p.fighter = owner.player.fighter
                p.costume = owner.player.costume
              }
            }
          room.previous = pack(state)
          room.lastFrame = performance.now()
          broadcast(room, JSON.stringify(room.previous))
        } catch {
          ws.close(1008, 'Invalid world update')
        }
        return
      }
      case 'visibility': {
        ws.hidden = !!msg.hidden
        const room = ws.room
        if (room && !room.match && room.leader?.hidden) {
          const active = [...room.peers].find((s) => !s.hidden)
          if (active) syncRoom(room, active)
        }
        return
      }
      case 'fighter': {
        const { room, player } = ws
        if (!room || room.mode !== 'brawl' || !applySelection(player, msg)) return
        if (room.match)
          Object.assign(
            room.match.players.find((p) => p.id === ws.id),
            { fighter: player.fighter, costume: player.costume },
          )
        else syncRoom(room)
        return
      }
      case 'ping':
        if (Number.isFinite(msg.at)) send(ws, { t: 'pong', at: msg.at })
        return
      case 'join':
        return join(ws, msg)
      case 'leave':
        return leave(ws)
      case 'input': {
        if (!ws.room) return
        const input = asInput(msg)
        if (!input || input.seq <= ws.seq) return
        ws.seq = input.seq
        ws.lastInput = performance.now()
        // Coalesce packets without losing short presses between server ticks.
        if (ws.pending)
          for (const key of ['jump', 'attack', 'special', 'dodge', 'up', 'down', 'grab', 'shield']) {
            input[key] ||= ws.pending[key]
          }
        ws.pending = input
        return
      }
      default:
        return report(ws, 'Unknown message.')
    }
  }
  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws' || !validOrigin(req) || sockets.clients.size >= 256) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req))
  })
  sockets.on('connection', (ws) => {
    // IDs below one million belong to humans. Bots use a disjoint range.
    if (nextId >= 1_000_000) nextId = 1
    while ([...sockets.clients].some((peer) => peer.id === nextId)) nextId++
    ws.id = nextId++
    ws.seq = -1
    ws.alive = true
    ws.lastInput = 0
    let budget = 180,
      check = performance.now()
    ws.on('message', (bytes, binary) => {
      const now = performance.now()
      budget = Math.min(180, budget + (now - check) * 0.12) - 1
      check = now
      if (binary || budget < 0 || (bytes.length > 2048 && ws.room?.leader !== ws))
        return ws.close(1008, 'Unsupported data or message rate')
      let msg
      try {
        msg = JSON.parse(bytes.toString())
      } catch {
        return report(ws, 'Invalid JSON.')
      }
      handle(ws, msg)
    })
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.once('close', () => leave(ws))
    send(ws, lobby())
  })
  function tick(now) {
    for (const room of rooms.values()) {
      const { match, peers, inputs } = room
      for (const ws of peers) {
        if (ws.pending) {
          inputs.set(ws.id, ws.pending)
          ws.pending = null
        } else if (now - ws.lastInput > 450) inputs.delete(ws.id)
      }
      if (!match) {
        if (now - room.lastFrame > 5000) {
          const other = [...peers].find((p) => !p.hidden && p !== room.leader)
          if (other) syncRoom(room, other)
        }
        if (inputs.size) send(room.leader, { t: 'commands', updates: [...inputs] })
        inputs.clear()
        continue
      }
      stepMatch(match, inputs)
      if (match.terrain) {
        if (match.tick % 3 === 0) broadcast(room, JSON.stringify(pack(snapshot(match))))
      } else if (match.tick % 2 === 0) {
        broadcast(
          room,
          JSON.stringify(snapshot(match), (_key, n) =>
            typeof n === 'number' && !Number.isInteger(n) ? Math.round(n * 10000) / 10000 : n,
          ),
        )
      }
    }
  }
  let last = performance.now(),
    accumulator = 0
  const clock = setInterval(() => {
    const now = performance.now()
    accumulator += Math.min(0.125, (now - last) / 1000)
    last = now
    while (accumulator >= DT) {
      tick(now)
      accumulator -= DT
    }
  }, 8)
  const heartbeats = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) {
        ws.terminate()
        continue
      }
      ws.alive = false
      ws.ping()
    }
  }, 15000)
  http.once('close', () => {
    clearInterval(clock)
    clearInterval(heartbeats)
    for (const ws of sockets.clients) ws.terminate()
    sockets.close()
  })
  clock.unref()
  heartbeats.unref()
  return http
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1'
  const server = await localServer()
  server.listen(Number(process.env.PORT || 8640), host, () => {
    console.log('Super Melee 64 listening on http://' + host + ':' + server.address().port)
  })
}
