// GitHub Pages transport. One deterministic signaling ID per area, mode and room.
// Only the elected host runs the simulation. Guests never receive the host's files.
import { asInput, applySelection, normalizeJoin, roomKey } from './protocol.js'
import { unpack, pack } from './wire.js'
import { CAPACITY, WORLD_CAPACITY } from './sim.js'

const rand = () => crypto.getRandomValues(new Uint32Array(1))[0]
const identity = () => 1 + (rand() % 999999)
const write = (conn, msg) => {
  if (!conn?.open || conn.dataChannel?.bufferedAmount > 131072) return
  try {
    conn.send(msg)
  } catch {
    conn.close()
  }
}
const prefix = () => {
  // Different deployments and wire versions must not accidentally meet each other.
  let hash = 2166136261
  for (const ch of new URL('./', location.href).href) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619)
  return 'sm64w4-' + (hash >>> 0).toString(36)
}
// Chrome may decline same-device WebRTC when no usable local ICE pair exists.
// After signaling confirms a host, offer an in-profile data channel first.
class TabConnection {
  constructor(key) {
    this.bus = new BroadcastChannel(key)
    this.open = true
    this.events = new Map()
    this.heard = performance.now()
    this.bus.onmessage = ({ data }) => {
      this.heard = performance.now()
      if (data?.t === 'bye') {
        this.close()
        return
      }
      if (data?.t !== 'pulse') this.events.get('data')?.(data)
    }
    this.timer = setInterval(() => {
      if (performance.now() - this.heard > 16000) this.close()
      else this.send({ t: 'pulse' })
    }, 2500)
  }
  on(event, handler) {
    this.events.set(event, handler)
  }
  send(data) {
    if (this.open) this.bus.postMessage(data)
  }
  close() {
    if (!this.open) return
    this.send({ t: 'bye' })
    this.open = false
    clearInterval(this.timer)
    this.bus.close()
    this.events.get('close')?.()
  }
}
export class PagesSocket {
  readyState = 1
  guests = new Map()
  constructor(options = {}) {
    this.options = options
    this.generation = 0
    setTimeout(() => this.onopen?.(), 0)
    addEventListener('pagehide', () => this.leave())
  }
  emit(msg) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
  send(raw) {
    const msg = JSON.parse(raw)
    if (msg.t === 'leave') return this.leave()
    if (msg.t === 'join') {
      this.leave()
      const clean = normalizeJoin(msg)
      if (!clean) return this.emit({ t: 'error', message: 'Check your room code and fighter.' })
      this.user = { ...clean, id: identity() }
      this.key = prefix() + '-' + roomKey(clean)
      if (msg.solo) return this.host(true)
      this.connect()
      return
    }
    if (!this.user) return
    if (msg.t === 'ping') {
      if (this.connection?.open) write(this.connection, msg)
      else if (this.hosting) this.emit({ t: 'pong', at: msg.at })
      return
    }
    if (!this.active) return
    if (msg.t === 'frame' && this.hosting) {
      this.previous = msg
      // A dead WebRTC connection can stay open for over a minute. A
      // running guest sends inputs and a ping every 2.5 seconds, including
      // when spectating. Reclaim silent slots in a single membership update.
      const now = performance.now()
      let changed = false
      for (const [conn, peer] of this.guests) {
        if (peer.native && now - peer.seen > 10000) {
          this.guests.delete(conn)
          changed = true
          conn.close()
        } else write(conn, msg)
      }
      if (changed) this.emit({ t: 'members', peers: this.members() })
      this.emit(msg)
    } else if (msg.t === 'fighter' || msg.t === 'input') {
      if (this.hosting) this.process(this.user, msg)
      else {
        if (msg.t === 'fighter' && this.user.mode === 'brawl') applySelection(this.user, msg)
        write(this.connection, msg)
      }
    }
  }
  leave() {
    this.generation++
    clearTimeout(this.timeout)
    clearTimeout(this.retry)
    this.probe?.close()
    this.connection?.close()
    for (const conn of this.guests.keys()) if (conn instanceof TabConnection) conn.close()
    this.user = null
    this.active = false
    this.hosting = false
    this.previous = null
    this.connection = null
    this.attempts = 0
    this.guests.clear()
    this.peer?.destroy()
    this.peer = null
  }
  fail(message) {
    const playing = this.active
    this.leave()
    this.emit({ t: playing ? 'lost' : 'error', message })
  }
  connect() {
    const run = ++this.generation
    this.hosting = false
    this.connection = null
    this.peer?.destroy()
    if (!globalThis.Peer) return this.fail('Signaling is unavailable. Choose Offline in room options.')
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => {
      if (run === this.generation)
        this.fail('Could not reach this room. Retry, use another room, or choose Offline.')
    }, 15000)
    // Claim the shared ID first. If already occupied, join that browser as a guest.
    const enter = (asHost) => {
      const peer = (this.peer = new globalThis.Peer(
        asHost ? this.key : this.key + '-' + rand().toString(36),
        this.options,
      ))
      const current = () => run === this.generation && this.peer === peer
      peer.on('connection', (conn) => {
        if (!current() || !this.hosting) {
          conn.close()
          return
        }
        this.accept(conn, run)
      })
      peer.on('open', () => {
        if (!current()) return
        if (asHost) {
          if (!this.hosting) this.host(false)
          return
        }
        if (this.connection) return
        const conn = (this.connection = peer.connect(this.key, { serialization: 'json', reliable: true }))
        if (!conn) return this.retryElection()
        this.attach(conn, current)
      })
      peer.on('error', (err) => {
        if (!current()) return
        if (asHost && err.type === 'unavailable-id') {
          this.peer = null
          peer.destroy()
          this.tryTab(run, () => enter(false))
        } else if (err.type === 'peer-unavailable' && !asHost) this.retryElection()
        else if (!this.active) this.fail('Could not reach the meeting service. Retry or choose Offline.')
      })
      peer.on('disconnected', () => {
        if (!current() || !this.active) return
        setTimeout(() => {
          if (current() && peer.disconnected && !peer.destroyed) peer.reconnect()
        }, 1500)
      })
    }
    enter(true)
  }
  attach(conn, current) {
    this.connection = conn
    const hello = () => {
      if (current()) write(conn, { ...this.user, t: 'join' })
    }
    if (conn instanceof TabConnection) queueMicrotask(hello)
    else conn.on('open', hello)
    conn.on('data', (msg) => {
      if (!current() || !msg || typeof msg !== 'object') return
      if (msg.t === 'joined' && Number.isInteger(msg.id) && msg.id > 0 && msg.id < 1000000) {
        this.user.id = msg.id
        this.joined()
      } else if (msg.t === 'frame' && this.active) {
        // Only allow bounded state packets from another browser.
        try {
          const state = unpack(msg, this.user.map, this.user.mode, this.user.expanded)
          if (
            !!state.native !== this.user.native ||
            (state.native && state.players.length !== WORLD_CAPACITY)
          ) {
            throw Error('Incompatible world update')
          }
          if (!state.players.some((p) => p.id === this.user.id && !p.bot)) return
          this.previous = pack(state)
          this.emit(this.previous)
        } catch {
          this.fail('Received invalid match data. Choose another room.')
        }
      } else if (msg.t === 'pong' && Number.isFinite(msg.at)) this.emit({ t: 'pong', at: msg.at })
      else if (msg.t === 'full') this.fail('This room is full. Try another area or create a room.')
    })
    conn.on('close', () => {
      if (current()) this.retryElection()
    })
    conn.on('error', () => {
      if (current()) this.retryElection()
    })
  }
  tryTab(run, fallback) {
    if (!globalThis.BroadcastChannel) return fallback()
    const probe = (this.probe = new BroadcastChannel(this.key))
    const token = crypto.randomUUID()
    const timeout = setTimeout(() => {
      probe.close()
      if (this.generation === run) fallback()
    }, 400)
    probe.onmessage = ({ data }) => {
      if (this.generation !== run || data?.ready !== token) return
      clearTimeout(timeout)
      probe.close()
      this.attach(new TabConnection(this.key + token), () => this.generation === run)
    }
    probe.postMessage({ ask: token })
  }
  retryElection() {
    if (++this.attempts > 4) return this.fail('Room connection lost. Please rejoin.')
    this.generation++
    this.peer?.destroy()
    this.peer = null
    this.retry = setTimeout(() => this.connect(), 300 + (rand() % 420))
  }
  joined() {
    clearTimeout(this.timeout)
    this.attempts = 0
    const { id, map, mode, room } = this.user
    if (!this.active) {
      this.active = true
      this.emit({ t: 'joined', id, map, mode, room })
    }
  }
  members() {
    const entry = ({ id, fighter, name, expanded, costume }) => ({ id, fighter, name, expanded, costume })
    return [this.user, ...this.guests.values()].map(entry)
  }
  host(solo) {
    this.hosting = true
    if (!solo && globalThis.BroadcastChannel) {
      const run = this.generation
      const hub = (this.probe = new BroadcastChannel(this.key))
      hub.onmessage = ({ data }) => {
        if (this.generation !== run || typeof data?.ask !== 'string' || !/^[a-f0-9-]{36}$/.test(data.ask))
          return
        this.accept(new TabConnection(this.key + data.ask), run)
        hub.postMessage({ ready: data.ask })
      }
    }
    this.joined()
    const { map, mode, expanded, native } = this.user
    this.emit({
      t: 'lead',
      map,
      mode,
      expanded,
      native,
      peers: this.members(),
      previous: this.previous,
      handoff: !!this.previous,
    })
  }
  accept(conn, run) {
    let peer,
      last = performance.now(),
      budget = 180
    const deadline = setTimeout(() => {
      if (!peer) conn.close()
    }, 6000)
    conn.on('data', (msg) => {
      if (run !== this.generation || !msg || typeof msg !== 'object') return
      const now = performance.now()
      budget = Math.min(180, budget + (now - last) * 0.12) - 1
      last = now
      if (budget < 0) {
        conn.close()
        return
      }
      if (!peer) {
        if (msg.t !== 'join') {
          conn.close()
          return
        }
        const clean = normalizeJoin(msg),
          u = this.user
        if (!clean || roomKey(clean) !== roomKey(u)) {
          conn.close()
          return
        }
        if (1 + this.guests.size >= (u.map === 'arena' ? CAPACITY : WORLD_CAPACITY)) {
          write(conn, { t: 'full' })
          return
        }
        const ids = new Set(this.members().map((p) => p.id))
        let id = Number.isInteger(msg.id) && msg.id > 0 && msg.id < 1000000 ? msg.id : identity()
        while (ids.has(id)) id = identity()
        peer = { ...clean, id, seen: now }
        this.guests.set(conn, peer)
        clearTimeout(deadline)
        write(conn, { t: 'joined', id })
        this.emit({ t: 'members', peers: this.members() })
      } else if (this.guests.has(conn)) {
        peer.seen = now
        if (msg.t === 'ping' && Number.isFinite(msg.at)) write(conn, { t: 'pong', at: msg.at })
        else this.process(peer, msg)
      }
    })
    const drop = () => {
      clearTimeout(deadline)
      if (run === this.generation && this.guests.delete(conn))
        this.emit({ t: 'members', peers: this.members() })
    }
    conn.on('close', drop)
    conn.on('error', drop)
  }
  process(peer, msg) {
    if (msg.t === 'input') {
      const input = asInput(msg)
      if (input && input.seq > (peer.seq ?? -1)) {
        peer.seq = input.seq
        this.emit({ t: 'commands', updates: [[peer.id, input]] })
      }
    } else if (msg.t === 'fighter' && peer.mode === 'brawl' && applySelection(peer, msg)) {
      this.emit({ t: 'members', peers: this.members() })
    }
  }
}
