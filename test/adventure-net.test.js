import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../public/adventure-net.js', import.meta.url), 'utf8')
const castle = 0x100101
const battlefield = 0x090101

// Each tab gets the production transport. Only PeerJS discovery and the
// ordered delivery of ArrayBuffers are replaced with in-memory connections.
class Connection extends EventEmitter {
  send(buffer) {
    const copy = buffer.slice(0)
    this.last = copy
    queueMicrotask(() => {
      if (this.open) this.other.emit('data', copy)
    })
  }
  close() {
    if (!this.open) return
    this.open = this.other.open = false
    this.emit('close')
    this.other.emit('close')
  }
}

async function room(t, count, retailSlot = -1) {
  const peers = new Map()
  class Peer extends EventEmitter {
    constructor(id) {
      super()
      this.id = id
      if (peers.has(id)) queueMicrotask(() => this.emit('error', { type: 'unavailable-id' }))
      else {
        peers.set(id, this)
        queueMicrotask(() => this.emit('open'))
      }
    }
    connect(id, options) {
      const local = Object.assign(new Connection(), options, { peer: id })
      const remote = Object.assign(new Connection(), options, { peer: this.id })
      local.other = remote
      remote.other = local
      queueMicrotask(() => {
        peers.get(id).emit('connection', remote)
        local.open = remote.open = true
        remote.emit('open')
        local.emit('open')
      })
      return local
    }
    destroy() {
      if (peers.get(this.id) === this) peers.delete(this.id)
    }
  }

  const nets = []
  t.after(() => {
    for (const net of nets.toReversed()) net.shutdown()
  })
  for (let i = 0; i < count; i++) {
    const window = { Peer, addEventListener() {}, adventureError: assert.fail }
    runInNewContext(source, {
      window,
      document: { baseURI: 'https://example.org/game/adventure.html' },
      crypto,
      URL,
      performance,
      setTimeout,
      clearTimeout,
      ArrayBuffer,
      Uint8Array,
    })
    const net = window.PeerNetwork
    net.expanded = i !== retailSlot
    net.enter = (place) => net.course(place, net.expanded)
    net.inbox = []
    net.onCrowd = (bytes, hit) => net.inbox.push([hit ? 'hit' : 'state', ...bytes])
    net.init('ACE123')
    nets.push(net)
  }
  await settle()
  assert(nets.every((net, i) => net.isConnected() && net.isHost === (i === 0)))
  return nets
}

function expectCourse(place, leader, ...followers) {
  const group = [leader, ...followers]
  const expanded = group.every((net) => net.expanded)
  for (const net of group)
    assert.deepEqual({ ...net.enter(place) }, { leader: net === leader, count: group.length, expanded })
}

function drain(net) {
  return Array.from(net.drainRecvBuffer(), (packet) => [packet.slotId, ...packet.data])
}

test('Free Roam assigns one CPU leader per course, including a pair of guests away from the host', async (t) => {
  const nets = await room(t, 4, 1)
  const [host, a, b, c] = nets
  host.enter(castle)
  a.enter(battlefield)
  b.enter(battlefield)
  c.enter(castle)
  await settle()
  expectCourse(castle, host, c)
  expectCourse(battlefield, a, b)

  for (const [i, net] of nets.entries()) net.share(Uint8Array.of(i, 255))
  await settle()
  assert.deepEqual(host.inbox.splice(0), [['hit', 3, 255]])
  assert.deepEqual(a.inbox.splice(0), [['hit', 2, 255]])
  assert.deepEqual(b.inbox.splice(0), [['state', 1, 255]])
  assert.deepEqual(c.inbox.splice(0), [['state', 0, 255]])
  const oldState = a.connections[a.hostPeerId].last
  const oldHit = b.connections[b.hostPeerId].last

  // The host enters the guests' mission. Only the host may now send CPU state.
  host.enter(battlefield)
  await settle()
  expectCourse(battlefield, host, a, b)
  expectCourse(castle, c)
  a.send(0, oldState)
  c.send(0, oldHit)
  for (const [i, net] of nets.entries()) net.share(Uint8Array.of(i))
  await settle()
  assert.deepEqual(host.inbox.splice(0), [['hit', 1], ['hit', 2]])
  assert.deepEqual(a.inbox.splice(0), [['state', 0]])
  assert.deepEqual(b.inbox.splice(0), [['state', 0]])
  assert.deepEqual(c.inbox, [])

  // A different act of the same painting forms its own group. If the retail
  // guest disconnects, the other two guests regain the expanded roster.
  host.enter(battlefield + 1)
  c.enter(battlefield)
  await settle()
  expectCourse(battlefield + 1, host)
  expectCourse(battlefield, a, b, c)
  a.shutdown()
  await settle()
  assert.equal(host.drainDisconnects(), 1 << 1)
  assert.equal(host.drainDisconnects(), 0)
  expectCourse(battlefield, b, c)
  b.share(Uint8Array.of(42))
  c.share(Uint8Array.of(43))
  await settle()
  assert.deepEqual(b.inbox, [['hit', 43]])
  assert.deepEqual(c.inbox, [['state', 42]])
  assert.deepEqual(host.inbox, [])
  for (const net of nets) assert.deepEqual(drain(net), [])
})

test('CoopDX still receives original slots and bytes when CPU updates share the same connections', async (t) => {
  const [host, a, b] = await room(t, 3)
  host.enter(castle)
  a.enter(battlefield)
  b.enter(battlefield)
  await settle()
  const bytes = [255, 4, 2, 9, 0, 2, 3, 4, 99, 88, 77, 66, 55]
  a.send(0, Uint8Array.from(bytes).buffer)
  a.share(Uint8Array.of(73))
  b.send(0, Uint8Array.of(5).buffer)
  host.send(2, Uint8Array.of(6, 7).buffer)
  host.send(0, Uint8Array.of(8).buffer)
  await settle()
  assert.deepEqual(drain(host), [[1, ...bytes], [2, 5]])
  assert.deepEqual(drain(a), [[0, 8]])
  assert.deepEqual(drain(b), [[0, 6, 7], [0, 8]])
  assert.deepEqual(b.inbox, [['state', 73]])
  assert.deepEqual(a.inbox, [])
  assert.deepEqual(host.inbox, [])

  a.send(0, Uint8Array.of(9).buffer)
  b.send(0, Uint8Array.of(10).buffer)
  await settle()
  a.shutdown()
  assert.deepEqual(drain(host), [[2, 10]])
})
