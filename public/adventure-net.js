// Transport contract for CoopDX's socket_websocket.c and web_auto_network().
// The engine owns the game session. Signalling is used only to find a host.
;(() => {
  'use strict'
  const MAX_SLOTS = 15 // MAX_PLAYERS minus the host
  const MAX_PACKET = 3000
  const RING_SIZE = 128 * 1024
  const protocol = 'roam-v4'
  const nonce = () =>
    Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('')

  function roomKey(room) {
    // Separate builds sharing one signalling service, including multiple
    // Pages sites under the same origin. Ignore UI query and hash parameters.
    let hash = 2166136261
    for (const char of new URL('./', document.baseURI).href)
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
    return ['sm64', protocol, (hash >>> 0).toString(36), room].join('-')
  }

  // A local tab uses the same binary contract as an RTCDataChannel. Create
  // this channel only after the signalling service confirms the room exists.
  class TabConnection {
    constructor(key, id) {
      this.peer = id
      this.bus = new BroadcastChannel(key)
      this.open = true
      this.heard = performance.now()
      this.bus.onmessage = ({ data }) => {
        this.heard = performance.now()
        if (data === 'bye') this.close()
        else if (data !== 'pulse') this.data?.(data)
      }
      this.timer = setInterval(() => {
        if (performance.now() - this.heard > 20000) this.close()
        else this.send('pulse')
      }, 3000)
    }
    send(data) {
      if (this.open) this.bus.postMessage(data)
    }
    close() {
      if (!this.open) return
      this.send('bye')
      this.open = false
      clearInterval(this.timer)
      this.bus.close()
      this.closed?.()
    }
  }

  const net = (window.PeerNetwork = {
    peer: null,
    isHost: false,
    hostPeerId: '',
    roomId: '',
    connections: Object.create(null),
    slotToPeer: Object.create(null),
    MAX_SLOTS,
    init,
    send,
    kickSlot,
    course,
    share,
    drainRecvBuffer,
    drainDisconnects,
    shutdown,
    isConnected() {
      return this.isHost || !!this.connections[this.hostPeerId]?.open
    },
  })
  let session = null

  function shutdown() {
    const old = session
    if (!old) return
    session = null
    clearTimeout(old.deadline)
    clearTimeout(old.fallback)
    for (const timer of old.pending) clearTimeout(timer)
    old.hub?.close()
    old.tab?.close()
    const peer = net.peer
    const connections = Object.values(net.connections)
    net.isHost = false
    net.peer = null
    net.connections = Object.create(null)
    net.slotToPeer = Object.create(null)
    for (const conn of connections) conn.close()
    peer?.destroy?.()
  }

  function fail(s, message) {
    if (s !== session) return
    shutdown()
    window.adventureError?.(message)
  }

  function init(id) {
    const room = String(id || window.adventureOptions?.room || 'open')
      .trim()
      .toLowerCase()
    const solo = !!window.adventureOptions?.solo
    if (session && net.roomId === room && session.solo === solo) return
    shutdown()
    const s = (session = { solo, queue: [], bytes: 0, gone: 0, pending: new Set() })
    if (!/^[a-z0-9_-]{1,64}$/.test(room)) return fail(s, 'This room code is invalid.')
    net.roomId = room
    net.hostPeerId = roomKey(room)
    if (solo) {
      // C needs a truthy peer and a resolved role. No network or discovery.
      net.peer = { id: net.hostPeerId, disconnected: false }
      net.isHost = true
      return
    }
    if (!window.Peer) return fail(s, 'Online play is unavailable. Choose Offline to keep playing.')
    s.deadline = setTimeout(() => fail(s, 'Could not connect to this room. Retry or choose Offline.'), 20000)
    connect(s, true)
  }

  function connect(s, claim) {
    if (s !== session) return
    let peer
    try {
      peer = net.peer = new window.Peer(claim ? net.hostPeerId : net.hostPeerId + '-' + nonce())
    } catch {
      return fail(s, 'Could not start online play. Choose Offline to keep playing.')
    }
    const active = () => s === session && net.peer === peer
    peer.on('open', () => {
      if (!active()) return
      if (claim) {
        net.isHost = true
        clearTimeout(s.deadline)
        listenForTabs(s)
      } else {
        const conn = peer.connect(net.hostPeerId, { reliable: true, serialization: 'raw', label: protocol })
        if (!conn) return fail(s, 'Could not reach the room host.')
        attach(s, conn, 0)
      }
    })
    peer.on('connection', (conn) => {
      if (
        !active() ||
        !net.isHost ||
        conn.label !== protocol ||
        conn.serialization !== 'raw' ||
        !conn.peer.startsWith(net.hostPeerId + '-')
      )
        return conn.close()
      const slot = freeSlot()
      if (!slot || net.connections[conn.peer]) return conn.close()
      attach(s, conn, slot)
    })
    peer.on('error', (e) => {
      if (!active()) return
      if (claim && e.type === 'unavailable-id' && !net.isHost) {
        net.peer = null
        peer.destroy()
        joinLocalOrRemote(s)
      } else if (!net.isConnected()) fail(s, 'Could not reach the room host. Retry or choose Offline.')
    })
    const lost = () => {
      if (active()) fail(s, 'Connection lost. Rejoin the room or choose Offline.')
    }
    peer.on('close', lost)
    peer.on('disconnected', lost)
  }

  function freeSlot() {
    // Give C a tick to forget the old occupant before handing out this slot.
    for (let i = 1; i <= MAX_SLOTS; i++) if (!net.slotToPeer[i] && !(session.gone & (1 << i))) return i
    return 0
  }

  function drainDisconnects() {
    if (!session) return 0
    const mask = session.gone
    session.gone = 0
    return mask
  }

  function listenForTabs(s) {
    if (!window.BroadcastChannel) return
    const hub = (s.hub = new BroadcastChannel(net.hostPeerId))
    hub.onmessage = ({ data }) => {
      if (session !== s || typeof data?.ask !== 'string' || !/^[a-f0-9]{32}$/.test(data.ask)) return
      const key = net.hostPeerId + '-' + data.ask
      if (net.connections[key]) return
      const slot = freeSlot()
      if (slot) attach(s, new TabConnection(key, key), slot)
      hub.postMessage({ ready: data.ask, full: !slot })
    }
  }

  function joinLocalOrRemote(s) {
    if (!window.BroadcastChannel) return connect(s, false)
    const token = nonce()
    const key = net.hostPeerId + '-' + token
    const hub = (s.hub = new BroadcastChannel(net.hostPeerId))
    const tab = (s.tab = new TabConnection(key, net.hostPeerId))
    s.fallback = setTimeout(() => {
      if (s !== session || !s.tab) return
      hub.close()
      tab.close()
      s.tab = null
      connect(s, false)
    }, 500)
    hub.onmessage = ({ data }) => {
      if (s !== session || !s.tab || data?.ready !== token) return
      clearTimeout(s.fallback)
      hub.close()
      if (data.full) return fail(s, 'This room is full. Choose another room.')
      s.tab = null
      net.peer = { id: key, disconnected: false }
      attach(s, tab, 0)
    }
    hub.postMessage({ ask: token })
  }

  function attach(s, conn, slot) {
    const id = conn.peer
    net.connections[id] = conn
    if (slot) net.slotToPeer[slot] = id
    const active = () => session === s && net.connections[id] === conn
    const deadline = setTimeout(() => {
      if (active() && !conn.open) close()
    }, 15000)
    s.pending.add(deadline)
    let wasOpen = false
    function close() {
      s.pending.delete(deadline)
      clearTimeout(deadline)
      if (!active()) return
      delete net.connections[id]
      delete net.slotToPeer[slot]
      conn.close()
      if (!slot)
        return fail(
          s,
          wasOpen
            ? 'The host left. Rejoin or start a new room.'
            : 'Could not reach the host. Try another room or choose Offline.',
        )
      if (wasOpen) s.gone |= 1 << slot
      if (s.locations?.delete(slot)) assign(s)
      // Never deliver late packets from the previous owner of a reused slot.
      s.queue = s.queue.filter((pkt) => pkt.slotId !== slot)
      s.bytes = s.queue.reduce((n, pkt) => n + 4 + pkt.data.length, 0)
    }
    function opened() {
      wasOpen = true
      s.pending.delete(deadline)
      clearTimeout(deadline)
      if (active() && !slot) clearTimeout(s.deadline)
    }
    // A host relays all players. Give guest receivers proportionally more
    // headroom, while bounding the queue and the work per C update.
    const rate = slot ? 500 : 4000
    let budget = rate,
      last = performance.now()
    function receive(buffer) {
      if (!active()) return
      const now = performance.now()
      budget = Math.min(rate, budget + ((now - last) * rate) / 1000) - 1
      last = now
      if (
        budget < 0 ||
        !(buffer instanceof ArrayBuffer) ||
        !buffer.byteLength ||
        buffer.byteLength > MAX_PACKET
      )
        return close()
      if (buffer.byteLength >= 10 && new DataView(buffer).getUint32(0) === FIGHTERS)
        return route(s, slot, buffer)
      const size = 4 + buffer.byteLength
      if (s.bytes + size > 4 * RING_SIZE || s.queue.length >= 4096) return
      s.bytes += size
      s.queue.push({ slotId: slot, data: new Uint8Array(buffer) })
    }
    if (conn instanceof TabConnection) {
      conn.data = receive
      conn.closed = close
    } else {
      conn.on('open', opened)
      conn.on('data', receive)
      conn.on('error', close)
      conn.on('close', close)
    }
    if (conn.open) opened()
  }

  // Keep CPU updates off CoopDX's packet queue. One player in each
  // level/area/act runs the AI. The room host assigns that role from
  // authenticated connection slots, even when exploring another course.
  const FIGHTERS = 0xff464734
  function packet(key, type, flag, count, data) {
    const bytes = new Uint8Array(12 + (data?.byteLength || 0))
    const head = new DataView(bytes.buffer)
    head.setUint32(0, FIGHTERS)
    head.setUint32(4, key)
    bytes[8] = type
    bytes[9] = +flag
    bytes[10] = count
    if (data) bytes.set(data, 12)
    return bytes.buffer
  }

  function assign(s) {
    const groups = new Map()
    for (const [slot, place] of s.locations) {
      if (!place.key) continue
      const group = groups.get(place.key) || { leader: slot, seats: [], expanded: true }
      group.leader = Math.min(slot, group.leader)
      group.seats.push(slot)
      group.expanded &&= place.expanded
      groups.set(place.key, group)
    }
    s.groups = groups
    for (const [key, group] of groups) {
      const count = group.seats.length
      for (const slot of group.seats) {
        const leader = slot === group.leader
        if (!slot) s.role = { leader, count, expanded: group.expanded }
        else send(slot, packet(key, 1, +leader | (group.expanded ? 2 : 0), count))
      }
    }
  }

  function locate(s, slot, key, expanded) {
    s.locations ||= new Map()
    const old = s.locations.get(slot)
    if (old?.key === key && old.expanded === expanded) return
    s.locations.set(slot, { key, expanded })
    assign(s)
  }

  function course(key, expanded) {
    const s = session
    const alone = { leader: true, count: 1, expanded }
    if (!s || s.solo || !net.isConnected()) return alone
    if (s.key !== key || expanded !== s.expanded) {
      s.key = key
      s.expanded = expanded
      s.role = null
      if (net.isHost) locate(s, 0, key, expanded)
      else send(0, packet(key, 0, expanded, 0))
    }
    return s.role || alone
  }

  function distribute(s, slot, key, type, buffer) {
    const group = s.groups?.get(key)
    if (!group || !group.seats.includes(slot) || (type === 2) !== (slot === group.leader)) return
    for (const dest of group.seats) {
      if (dest === slot || (type === 3 && dest !== group.leader)) continue
      if (dest) send(dest, buffer)
      else net.onCrowd?.(new Uint8Array(buffer, 12), type === 3)
    }
  }

  function route(s, slot, buffer) {
    if (buffer.byteLength < 12) return
    const key = new DataView(buffer).getUint32(4)
    const bytes = new Uint8Array(buffer)
    const type = bytes[8]
    if (net.isHost) {
      if (!type && bytes.length === 12) locate(s, slot, key, !!bytes[9])
      else if (type === 2 || type === 3) distribute(s, slot, key, type, buffer)
    } else if (key === s.key) {
      if (type === 1 && bytes[10] && bytes[10] <= 16)
        s.role = { leader: !!(bytes[9] & 1), count: bytes[10], expanded: !!(bytes[9] & 2) }
      else if ((type === 2 || type === 3) && s.role?.leader === (type === 3))
        net.onCrowd?.(bytes.subarray(12), type === 3)
    }
  }

  function share(bytes) {
    const s = session
    if (!s?.key || !(s.role?.count > 1) || !bytes?.length || bytes.length > MAX_PACKET - 12) return
    const type = s.role.leader ? 2 : 3
    const buffer = packet(s.key, type, 0, 0, bytes)
    if (net.isHost) distribute(s, 0, s.key, type, buffer)
    else send(0, buffer)
  }

  function kickSlot(slot) {
    if (net.isHost && slot > 0) net.connections[net.slotToPeer[slot]]?.close()
  }

  function send(slot, data) {
    if (
      !session ||
      session.solo ||
      !(data instanceof ArrayBuffer) ||
      !data.byteLength ||
      data.byteLength > MAX_PACKET
    )
      return
    const write = (conn) => {
      if (!conn?.open || conn.dataChannel?.bufferedAmount > 512 * 1024) return
      try {
        conn.send(data)
      } catch {
        conn.close()
      }
    }
    if (!net.isHost) write(net.connections[net.hostPeerId])
    else if (slot === 0) Object.values(net.connections).forEach(write)
    else write(net.connections[net.slotToPeer[slot]])
  }

  function drainRecvBuffer() {
    if (!session) return []
    const s = session
    let bytes = 0,
      count = 0
    for (const pkt of s.queue) {
      const size = 4 + pkt.data.length
      if (bytes + size >= RING_SIZE) break
      bytes += size
      count++
    }
    s.bytes -= bytes
    return s.queue.splice(0, count)
  }
  window.addEventListener('pagehide', shutdown)
})()
