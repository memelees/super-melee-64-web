import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { createArenaServer } from '../server.js'
import { asInput, normalizeJoin, applySelection, roomKey } from '../public/protocol.js'
import { pack, unpack } from '../public/wire.js'

function world() {
  const players = Array.from({ length: 32 }, (_, slot) => ({
    id: slot === 0 ? 1 : 1_000_000 + slot,
    slot,
    bot: slot !== 0,
    name: 'A' + String(slot).padStart(3, '0'),
    fighter: 'Pp',
    costume: 2,
    pose: 'attack',
    seq: 361,
    x: slot / 2,
    y: 16.75,
    z: -21.125,
    vx: 4,
    vy: 7,
    vz: -11,
    alive: true,
    star: true,
    damage: 52.75,
    animation: 217,
    motion: 341,
    frame: 12.25,
    itemScale: 1.5,
    capFlags: 3,
    heldItem: 10,
    shield: true,
    partner: {
      dx: -3.25,
      dy: 1,
      dz: 0,
      yaw: 1.55,
      animation: 314,
      frame: 22.5,
      motion: 361,
      percent: 37.625,
      grounded: true,
      shield: false,
    },
  }))
  return {
    tick: 9999999,
    round: 12,
    phase: 'countdown',
    remaining: 21.5,
    radius: 131.75,
    winner: players[16],
    players,
    native: true,
    coins: Array.from({ length: 80 }, (_, i) => ({ x: 10, y: i, z: -1, active: !!(i % 2) })),
    events: Array.from({ length: 96 }, (_, i) => ({
      type: 'hit',
      id: players[i % 32].id,
      target: players[(i + 1) % 32].id,
      damage: 123.5,
      x: 99.75,
      y: 23.125,
      z: -5,
    })),
    items: Array.from({ length: 64 }, (_, i) => ({
      itemKind: i % 2 ? 10 : 54,
      serial: 65535 - i,
      owner: i % 32,
      held: !!(i % 2),
      x: i,
      y: 32.5,
      z: -71.125,
      vx: 0.25,
      vy: 2,
      vz: -0.5,
      frame: 55.75,
      animation: 45,
      motion: 1001,
      hide: 0x800012ff,
      radius: 4.25,
      rotation: [0, Math.PI / 2, -Math.PI / 4],
      scale: [1.25, -1, 0.5],
    })),
  }
}

test('a full native world fits one PeerJS JSON message and survives host transfer', () => {
  const state = world()
  const packet = pack(state)
  const raw = JSON.stringify(packet)
  // PeerJS JSON channels cannot chunk oversized packets. WS also has a 24 KiB cap.
  assert(Buffer.byteLength(raw) < 16300)
  const resumed = unpack(JSON.parse(raw), 'castle', 'royale')
  assert.equal(resumed.native, true)
  assert.equal(resumed.players.length, 32)
  assert.equal(resumed.winner, resumed.players[16])
  assert.deepEqual(resumed.coins, state.coins)
  assert.deepEqual(resumed.events, state.events)
  for (const [i, p] of resumed.players.entries()) {
    for (const [key, value] of Object.entries(state.players[i])) {
      if (key !== 'partner') assert.deepEqual(p[key], value, key)
    }
    assert(Math.abs(p.partner.yaw - 1.55) < 0.0001)
    assert.deepEqual({ ...p.partner, yaw: 1.55 }, state.players[i].partner)
  }
  assert.equal(resumed.items.length, 64)
  for (const [i, e] of resumed.items.entries())
    assert.deepEqual(e, { ...state.items[i], drop: false, kind: i % 2 ? 'star' : 'laser' })
  assert.deepEqual(pack(resumed), packet)
})

test('native forms and grab links travel with the correct slot', () => {
  const state = world()
  const [zelda, kirby, watch, dedede] = state.players
  Object.assign(zelda, { fighter: 'Sk', costume: 6, holding: kirby.id, moveDir: -2 })
  Object.assign(kirby, { fighter: 'Kb', hat: 2, grabbedBy: zelda.id })
  Object.assign(watch, { fighter: 'Gw', hiddenParts: Uint16Array.from([1, 2, 3, 4, 0, 0, 5, 65535]) })
  Object.assign(dedede, { fighter: 'De', spit: { serial: 123, age: 4, y: -2, yaw: 0.25 } })
  const copy = unpack(pack(state), 'bob', 'brawl')
  const [a, b, c, d] = copy.players
  assert.equal(a.fighter, 'Sk')
  assert.equal(a.costume, 6)
  assert.equal(a.holding, b.id)
  assert.equal(a.moveDir, -2)
  assert.equal(b.grabbedBy, a.id)
  assert.equal(b.hat, 2)
  assert.deepEqual(c.hiddenParts, watch.hiddenParts)
  assert.deepEqual(d.spit, dedede.spit)
  assert.equal(a.partner, undefined)
  assert.throws(() => unpack(pack(state), 'bob', 'brawl', false), /Invalid/)
})

test('dense and sparse records preserve long input sequences, short names and pending effects', () => {
  const state = world()
  state.coins = [{ x: 1.25, y: 10.5, z: 8, active: false }]
  state.events = []
  state.items = []
  Object.assign(state.players[1], { seq: Number.MAX_SAFE_INTEGER, name: 'a<bc>de' })
  const packet = pack(state)
  assert(packet.players.startsWith('.'))
  const copy = unpack(packet, 'castle', 'brawl')
  assert.equal(copy.players[1].seq, Number.MAX_SAFE_INTEGER)
  assert.equal(copy.players[1].name, 'ABCD')
  assert.deepEqual(copy.coins, state.coins)
  assert.deepEqual(copy.items, [])
  state.coins = [{ x: Math.PI, y: Math.SQRT2, z: Math.E, active: true }]
  const dense = pack(state)
  assert(!dense.coins.startsWith('.'))
  assert.deepEqual(pack(unpack(dense, 'castle', 'brawl')), dense)
})

test('native packets reject bad lengths, invalid poses, non-finite values and unusable palettes', () => {
  const state = world()
  const packet = pack(state)
  const read = (msg) => unpack(msg, 'lobby', 'brawl')
  for (const key of ['players', 'coins', 'items', 'events']) {
    for (const bad of [packet[key].slice(4), packet[key] + 'AAAA', '***', './w==', '.AQ==', [], null])
      assert.throws(() => read({ ...packet, [key]: bad }), /Invalid/)
  }
  for (const change of [
    { costume: 6 },
    { pose: 'other' },
    { animation: -9 },
    { slot: 1 },
    { frame: NaN },
    { x: Infinity },
    { itemScale: 9999 },
  ]) {
    const bad = world()
    Object.assign(bad.players[0], change)
    assert.throws(() => read(pack(bad)), /Invalid/)
  }
  for (const change of [{ owner: 32 }, { itemKind: 512 }, { animation: -4 }, { vx: Infinity }]) {
    const bad = world()
    Object.assign(bad.items[0], change)
    assert.throws(() => read(pack(bad)), /Invalid/)
  }
})

test('join and fighter-change validation share roster and costume rules, and camera yaw is bounded', () => {
  const user = normalizeJoin({ map: 'castle', native: true, fighter: 'Zd', costume: 4 })
  assert(user.native)
  assert.notEqual(roomKey(user), roomKey({ ...user, expanded: true }))
  assert.notEqual(roomKey(user), roomKey({ ...user, native: false }))
  assert.equal(normalizeJoin({ map: 'arena', native: true }).native, false)
  for (const choice of [
    { fighter: 'Sk' },
    { fighter: 'Nn' },
    { fighter: 'Sn' },
    { fighter: 'Zd', costume: 5 },
  ]) {
    assert.equal(normalizeJoin(choice), undefined)
    assert.equal(applySelection(user, choice), false)
  }
  assert.equal(user.fighter, 'Zd')
  assert.equal(user.costume, 4)
  assert(applySelection({ ...user, expanded: true }, { fighter: 'Sn', costume: 6 }))
  const input = { seq: 33, x: -0.3, z: 0.4, shield: true, up: true }
  assert(asInput(input))
  for (const cameraYaw of [-Math.PI, 0, Math.PI])
    assert.equal(asInput({ ...input, cameraYaw }).cameraYaw, cameraYaw)
  for (const cameraYaw of ['1', -4, 7, Infinity, NaN])
    assert.equal(asInput({ ...input, cameraYaw }), undefined)
})

test(
  'local native worlds use a browser leader even on a cartridge server and migrate on disconnect',
  { timeout: 5000 },
  async (t) => {
    // No terrain or image bytes need to be read by this relay.
    const http = createArenaServer({})
    const peers = []
    t.after(() => {
      for (const ws of peers) ws.terminate()
      http.close()
    })
    http.listen(0, '127.0.0.1')
    await once(http, 'listening')
    function connect() {
      const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/ws')
      peers.push(ws)
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw)
        ws.emit('packet:' + msg.t, msg)
      })
      return {
        wait: (type) => once(ws, 'packet:' + type).then(([msg]) => msg),
        send: (msg) => ws.send(JSON.stringify(msg)),
        close: () => ws.close(),
      }
    }
    const a = connect()
    await a.wait('lobby')
    const leader = a.wait('lead')
    const join = {
      t: 'join',
      native: true,
      map: 'castle',
      mode: 'brawl',
      name: 'ABC',
      fighter: 'Zd',
      costume: 4,
    }
    a.send(join)
    const initial = await leader
    assert(initial.native)
    const b = connect()
    await b.wait('lobby')
    const members = a.wait('members')
    b.send({ ...join, name: 'DEF', fighter: 'Fx', costume: 3 })
    const {
      peers: [first, second],
    } = await members
    const state = world()
    Object.assign(state.players[0], { id: first.id, fighter: 'Sk' })
    Object.assign(state.players[1], { id: second.id, fighter: 'Sk', bot: false })
    const frame = b.wait('frame')
    a.send(pack(state))
    const delivered = await frame
    const [one, two] = unpack(delivered, 'castle', 'brawl').players
    assert.equal(one.name, 'ABC')
    assert.equal(one.fighter, 'Sk')
    assert.equal(one.costume, 4)
    assert.equal(two.fighter, 'Fx')
    assert.equal(two.costume, 3)
    const commands = a.wait('commands')
    b.send({ t: 'input', seq: 1, x: 1, z: 0, cameraYaw: -2.1, up: true, special: true })
    const [[id, input]] = (await commands).updates
    assert.equal(id, second.id)
    assert.equal(input.cameraYaw, -2.1)
    assert(input.up && input.special)
    const handoff = b.wait('lead')
    a.close()
    const next = await handoff
    assert(next.native)
    assert.deepEqual(next.previous, delivered)
  },
)

test('a silent WebRTC guest frees a native slot even without a close event', async () => {
  const { PagesSocket } = await import('../public/pages.js')
  const events = []
  const socket = Object.assign(Object.create(PagesSocket.prototype), {
    hosting: true,
    active: true,
    user: { id: 1 },
    guests: new Map(),
    emit: (msg) => events.push(msg),
  })
  const closed = []
  for (let i = 2; i <= 32; i++) {
    const conn = {
      open: true,
      send() {},
      close() {
        closed.push(i)
      },
    }
    socket.guests.set(conn, { id: i, native: true, seen: performance.now() - (i < 5 ? 11000 : 4000) })
  }
  socket.send(JSON.stringify({ t: 'frame' }))
  assert.deepEqual(closed, [2, 3, 4])
  assert.equal(events.length, 2)
  assert.equal(events[0].t, 'members')
  assert.equal(events[0].peers.length, 29)
  assert.equal(events[1].t, 'frame')
})

test('a native trap restores the completed match once and leaves the score intact', async (t) => {
  const { createNativeMatch } = await import('../public/world-battle.js')
  const m = world()
  m.terrain = { water: () => -Infinity, out: () => false }
  m.items = [
    { itemKind: 12, x: 1, y: 2, z: 3 },
    { itemKind: 54, x: 2, y: 3, z: 4 },
  ]
  const trap = new WebAssembly.RuntimeError('test trap')
  const dropped = [],
    scenes = []
  t.mock.method(console, 'warn', () => {})
  const engine = createNativeMatch(() => {
    const heap = new Float32Array(32 * 32)
    scenes.push(heap)
    return {
      HEAPF32: heap,
      _worldBuffer: () => 0,
      _worldInit: () => true,
      _worldStep() {
        throw trap
      },
      _worldDrop(...args) {
        dropped.push(args)
      },
    }
  }, m)
  engine.step(m, new Map(), () => {})
  assert.equal(scenes.length, 2)
  assert.equal(scenes[1][12], m.players[0].damage)
  assert.deepEqual(dropped, [[12, 10, 22, 30]])
  assert.throws(() => engine.step(m, new Map(), () => {}), trap)
  assert.equal(scenes.length, 2)
})
