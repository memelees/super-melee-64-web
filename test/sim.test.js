import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import WebSocket from 'ws'
import { createArenaServer } from '../server.js'
import {
  createMatch,
  joinPlayer,
  leavePlayer,
  stepMatch,
  snapshot,
  stepPlayer,
  DT,
  RADIUS,
  CAPACITY,
} from '../public/sim.js'

const human = (id) => ({ id, name: 'Player ' + id, fighter: 'Fx' })
const run = (m, frames, inputs) => {
  for (let i = 0; i < frames; i++) stepMatch(m, inputs)
}
function duel() {
  const m = createMatch('brawl')
  const a = joinPlayer(m, human(1)),
    b = joinPlayer(m, human(2))
  Object.assign(a, { x: 0, z: 0, yaw: 0, invuln: 0 })
  Object.assign(b, { x: 0, z: 2, yaw: Math.PI, invuln: 0 })
  snapshot(m)
  return { m, a, b }
}

test('movement is normalized and two distinct jumps are allowed before landing', () => {
  const { a, b } = duel()
  for (let i = 0; i < 15; i++) {
    stepPlayer(a, { x: 1, z: 0 })
    stepPlayer(b, { x: 1, z: 1 })
  }
  assert.ok(Math.abs(a.vx - Math.hypot(b.vx, b.vz)) < 1e-5)
  assert.equal(stepPlayer(a, { jump: true }), 'jump')
  for (let i = 0; i < 15; i++) stepPlayer(a, { jump: true })
  assert.equal(a.jumps, 1)
  stepPlayer(a, { jump: false })
  assert.equal(stepPlayer(a, { jump: true }), 'jump')
  stepPlayer(a, { jump: false })
  assert.equal(stepPlayer(a, { jump: true }), undefined)
  assert.equal(a.jumps, 2)
  for (let i = 0; i < 70; i++) stepPlayer(a)
  assert.equal(a.y, 0)
  assert.equal(a.jumps, 0)
  assert.equal(a.grounded, true)
})

test('a strike hits once at the expected frame, scaling knockback with existing damage', () => {
  const { m, a, b } = duel()
  const buttons = new Map([[a.id, { attack: true, seq: 1 }]])
  run(m, 4, buttons)
  assert.equal(b.damage, 0)
  stepMatch(m)
  assert.equal(b.damage, 8)
  const initial = b.vz
  assert.ok(initial > 0)
  run(m, 10)
  const events = snapshot(m).events.filter((e) => e.type === 'hit')
  assert.equal(events.length, 1)
  assert.equal(events[0].id, a.id)
  assert.equal(events[0].target, b.id)
  assert.deepEqual(snapshot(m).events, [])
  const second = duel()
  second.b.damage = 80
  run(second.m, 5, buttons)
  assert.ok(second.b.vz > initial)
})

test('simultaneous hits trade, while dodging or facing away prevents hits', () => {
  const { m, a, b } = duel()
  run(
    m,
    5,
    new Map([
      [a.id, { attack: true }],
      [b.id, { attack: true }],
    ]),
  )
  assert.equal(a.damage, 8)
  assert.equal(b.damage, 8)
  const dodge = duel()
  run(
    dodge.m,
    5,
    new Map([
      [a.id, { attack: true }],
      [b.id, { dodge: true }],
    ]),
  )
  assert.equal(dodge.b.damage, 0)
  assert.ok(dodge.b.invuln > 0)
  const behind = duel()
  behind.a.yaw = Math.PI
  run(behind.m, 5, new Map([[a.id, { attack: true }]]))
  assert.equal(behind.b.damage, 0)
})

test('royale adjusts launch force without reducing accumulated damage', () => {
  const { m, a, b } = duel()
  m.mode = 'royale'
  m.remaining = 60
  b.damage = 100
  run(m, 5, new Map([[a.id, { attack: true }]]))
  assert.equal(b.damage, 108)
})

test('fighter profiles affect running, jumping and launch resistance', () => {
  const fast = duel(),
    heavy = duel()
  fast.a.fighter = 'Ca'
  heavy.a.fighter = 'Pr'
  for (let i = 0; i < 14; i++) {
    stepPlayer(fast.a, { x: 1 })
    stepPlayer(heavy.a, { x: 1 })
  }
  assert.ok(fast.a.x > heavy.a.x)
  stepPlayer(fast.a, { jump: true })
  stepPlayer(heavy.a, { jump: true })
  assert.ok(fast.a.vy > heavy.a.vy)
  const x = duel(),
    y = duel()
  x.b.fighter = 'Dk'
  y.b.fighter = 'Pr'
  for (const { m, a } of [x, y]) run(m, 5, new Map([[a.id, { attack: true }]]))
  assert.ok(y.b.vz > x.b.vz)
})

test('special launches damaged rivals off stage, awards credit, and brawl respawns them', () => {
  const { m, a, b } = duel()
  a.z = 8
  b.z = 10
  b.damage = 95
  run(m, 13, new Map([[a.id, { special: true }]]))
  assert.equal(b.damage, 111)
  run(m, 55)
  assert.equal(a.kos, 1)
  assert.equal(b.alive, false)
  assert.equal(b.falls, 1)
  const ko = snapshot(m).events.find((e) => e.type === 'ko')
  assert.equal(ko.target, b.id)
  assert.equal(ko.id, a.id)
  run(m, 100)
  assert.equal(b.alive, true)
  assert.equal(b.damage, 0)
  assert.ok(b.invuln > 0)
  assert.equal(a.kos, 1)
})

test('coins only trigger on a damaged fighter and renew after 13 seconds', () => {
  const { m, a } = duel()
  const coin = m.coins[0]
  Object.assign(a, { x: coin.x, z: coin.z })
  stepMatch(m)
  assert.equal(coin.active, true)
  a.damage = 25
  stepMatch(m)
  assert.equal(a.damage, 7)
  assert.equal(coin.active, false)
  assert.equal(snapshot(m).events.find((e) => e.type === 'heal').damage, 18)
  a.x = 0
  run(m, 13 / DT)
  assert.equal(coin.active, true)
})

test('brawl fills an empty seat with a bot and removes it as another human enters', () => {
  const m = createMatch('brawl')
  joinPlayer(m, human(1))
  assert.equal(m.players.length, 2)
  assert.equal(m.players.filter((p) => p.bot).length, 1)
  joinPlayer(m, human(2))
  assert.equal(m.players.length, 2)
  assert.equal(m.players.filter((p) => p.bot).length, 0)
  leavePlayer(m, 1)
  assert.equal(m.players.filter((p) => p.bot).length, 1)
  leavePlayer(m, 2)
  assert.equal(m.players.length, 0)
})

test('royale replaces living bots, queues late entrants, and returns all humans next round', () => {
  const m = createMatch()
  const first = joinPlayer(m, human(1))
  assert.equal(m.players.length, 6)
  assert.equal(m.phase, 'countdown')
  run(m, 4 / DT, new Map([[first.id, { x: 1, z: 0 }]]))
  assert.equal(first.x, 0)
  assert.equal(m.phase, 'live')
  const bot = m.players.find((p) => p.bot)
  bot.damage = 27
  const next = joinPlayer(m, human(2))
  assert.equal(next.slot, bot.slot)
  assert.equal(next.damage, 27)
  for (let i = 3; i <= 6; i++) joinPlayer(m, human(i))
  const queued = joinPlayer(m, human(7))
  assert.equal(queued.queued, true)
  assert.equal(queued.alive, false)
  joinPlayer(m, human(8))
  assert.equal(joinPlayer(m, human(9)), null)
  assert.equal(new Set(m.players.map((p) => p.slot)).size, CAPACITY)
  for (const p of m.players) if (p.id !== first.id) p.y = -10
  stepMatch(m)
  assert.equal(m.phase, 'result')
  assert.equal(m.winner.id, first.id)
  assert.equal(first.wins, 1)
  assert.equal(snapshot(m).alive, 1)
  run(m, 6 / DT)
  assert.equal(m.round, 2)
  assert.equal(m.phase, 'countdown')
  assert.equal(snapshot(m).alive, CAPACITY)
  assert.equal(queued.queued, false)
  assert.equal(first.wins, 1)
  assert.equal(first.kos, 0)
})

test('storm shrinks, damages exposed fighters and resolves a final tie at time', () => {
  const m = createMatch()
  for (let i = 1; i <= 6; i++) joinPlayer(m, human(i))
  run(m, 4 / DT)
  assert.equal(m.radius, RADIUS)
  m.remaining = 36
  m.players[0].damage = 164
  run(m, 55)
  assert.ok(m.radius < 8)
  assert.equal(m.players[0].alive, false)
  assert.equal(m.players[1].damage, 4)
  assert.ok(snapshot(m).events.some((e) => e.type === 'storm'))
  m.remaining = DT
  m.players[1].kos = 1
  stepMatch(m)
  assert.equal(m.phase, 'result')
  assert.equal(m.winner.id, 2)
})

// Use an OS-selected loopback port for tests, even if a game is already running.
async function launch(t) {
  const server = createArenaServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const peers = []
  t.after(async () => {
    for (const ws of peers) ws.terminate()
    await new Promise((resolve) => server.close(resolve))
  })
  function connect() {
    const ws = new WebSocket('ws://' + host + '/ws', { origin: 'http://' + host })
    peers.push(ws)
    const messages = []
    ws.on('message', (bytes) => messages.push(JSON.parse(bytes.toString())))
    async function waitFor(type, filter = () => true) {
      for (let i = 0; i < 200; i++) {
        const at = messages.findIndex((m) => m.t === type && filter(m))
        if (at !== -1) return messages.splice(at, 1)[0]
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      assert.fail('Expected ' + type)
    }
    return { waitFor, send: (msg) => ws.send(JSON.stringify(msg)) }
  }
  return { connect, host, base: 'http://' + host }
}

test('static files are scoped, joins use same-origin sockets and health exposes only counts', async (t) => {
  const { base, host } = await launch(t)
  for (const path of ['/sim.js', '/vendor/three.core.js', '/vendor/three.module.js']) {
    const response = await fetch(base + path, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /javascript/)
  }
  for (const path of ['/server.js', '/package.json', '/..%2fserver.js', '/..%5cserver.js', '/%00']) {
    assert.equal((await fetch(base + path, { method: 'HEAD' })).status, 404)
  }
  assert.equal((await fetch(base + '/health', { method: 'POST' })).status, 405)
  assert.deepEqual(await (await fetch(base + '/health')).json(), {
    ok: true,
    online: 0,
    players: 0,
    capacity: 8,
    worldCapacity: 32,
    counts: Object.fromEntries(
      ['castle', 'bob', 'arena', 'lobby', 'whomp'].map((k) => [k, { royale: 0, brawl: 0 }]),
    ),
    modes: { royale: 0, brawl: 0 },
  })
  const foreign = new WebSocket('ws://' + host + '/ws', { origin: 'http://example.org' })
  const [err] = await once(foreign, 'error')
  assert.match(err.message, /403/)
})

test('network peers share motion, reject invalid inputs, and respect mode and room boundaries', async (t) => {
  const { base, connect } = await launch(t)
  const a = connect(),
    b = connect(),
    c = connect(),
    d = connect()
  for (const peer of [a, b, c, d]) assert.equal((await peer.waitFor('lobby')).capacity, 8)
  a.send({ t: 'ping', at: 42 })
  assert.equal((await a.waitFor('pong')).at, 42)
  a.send({ t: 'join', room: 'bad' })
  assert.ok((await a.waitFor('error')).message)
  a.send({ t: 'join', mode: 'brawl', name: 'Alpha', fighter: 'Fx' })
  b.send({ t: 'join', mode: 'brawl', name: 'Beta', fighter: 'Mr' })
  c.send({ t: 'join', mode: 'brawl', room: 'abc123' })
  d.send({ t: 'join' })
  const { id } = await a.waitFor('joined')
  await b.waitFor('joined')
  assert.equal((await c.waitFor('joined')).room, 'ABC123')
  assert.equal((await d.waitFor('joined')).mode, 'royale')
  const humanCount = (m) => m.players.filter((p) => !p.bot).length
  assert.equal(humanCount(await c.waitFor('state')), 1)
  assert.equal(humanCount(await d.waitFor('state')), 1)
  const hp = await (await fetch(base + '/health')).json()
  assert.equal(hp.online, 4)
  assert.deepEqual(hp.modes, { royale: 1, brawl: 2 })
  a.send({ t: 'input', seq: 7, x: 0, z: 1, jump: true })
  a.send({ t: 'input', seq: 8, x: 'bad', z: 0 })
  a.send({ t: 'input', seq: 6, x: 0, z: 0 })
  const state = await b.waitFor('state', (s) =>
    s.players.some((p) => p.id === id && p.seq === 7 && p.y > 0),
  )
  assert.equal(humanCount(state), 2)
  a.send({ t: 'leave' })
  assert.equal((await a.waitFor('lobby', (m) => m.online === 3)).modes.brawl, 1)
  await b.waitFor(
    'state',
    (s) => humanCount(s) === 1 && s.players.some((p) => p.bot) && s.tick > state.tick,
  )
})

test('a timed shield interrupts a strike and cannot immediately retrigger', () => {
  const { m, a, b } = duel()
  const input = new Map([
    [a.id, { attack: true }],
    [b.id, { shield: true }],
  ])
  run(m, 5, input)
  assert.equal(b.damage, 0)
  assert.ok(a.stun > 0)
  assert.equal(snapshot(m).events.find((e) => e.type === 'block').perfect, true)
  run(m, 24, new Map([[b.id, { shield: true }]]))
  assert.equal(b.pose, 'idle')
  assert.ok(b.guardCd > 0)
})
