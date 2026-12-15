// Longer live check, opt in with npm run test:room. No game data is needed.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import { createArenaServer } from '../server.js'
import { FIGHTERS } from '../public/sim.js'

export async function testRoom() {
  const server = createArenaServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const clients = []
  function join(i) {
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { origin })
    const c = { ws, seen: new Map(), kos: [], id: null, win: null, next: false }
    clients.push(c)
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'join', mode: 'royale', name: 'Player ' + i, fighter: FIGHTERS[i % 8] })),
    )
    ws.on('message', (packet) => {
      const msg = JSON.parse(packet)
      if (msg.t === 'error') c.error = msg.message
      if (msg.t === 'joined') c.id = msg.id
      if (msg.t !== 'state') return
      c.seen.set(msg.tick, packet.toString())
      c.kos.push(...msg.events.filter((e) => e.type === 'ko').map((e) => e.target))
      if (msg.winner) c.win = msg.winner
      if (msg.round === 2) c.next = true
      if (msg.phase === 'live' && msg.round === 1 && c.id !== clients[0].id) {
        const me = msg.players.find((p) => p.id === c.id)
        if (me?.alive) {
          const d = Math.hypot(me.x, me.z) || 1
          ws.send(JSON.stringify({ t: 'input', x: me.x / d, z: me.z / d, seq: msg.tick }))
        }
      }
    })
    return c
  }
  try {
    const end = Date.now() + 20000
    const eight = FIGHTERS.slice(0, 8).map((_, i) => join(i))
    while (Date.now() < end && eight.some((c) => !c.id)) await sleep(20)
    assert.ok(eight.every((c) => c.id))
    const ninth = join(8)
    while (Date.now() < end && eight.some((c) => !c.next)) await sleep(30)
    assert.match(ninth.error, /eight places/)
    for (const c of eight) {
      assert.ok(c.next)
      assert.equal(c.kos.length, 7)
      assert.deepEqual(c.kos, eight[0].kos)
      assert.equal(c.win.id, eight[0].id)
    }
    const shared = [...eight[0].seen.keys()].filter((k) => eight.every((c) => c.seen.has(k)))
    assert.ok(shared.length > 275)
    for (const t of shared) for (const c of eight) assert.equal(c.seen.get(t), eight[0].seen.get(t))
    console.log(
      'Eight clients agreed on ' +
        shared.length +
        ' snapshots, all seven eliminations, the winner and the restart. Ninth join refused.',
    )
  } finally {
    for (const c of clients) c.ws.terminate()
    server.close()
  }
}
await testRoom()
