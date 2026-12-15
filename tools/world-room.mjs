// SM64_ROM=/path/to/your/us.z64 node tools/world-room.mjs
// The local host reads the ROM for collision. The clients only exchange inputs and game state.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import { createArenaServer } from '../server.js'
import { FIGHTERS, EXTRA } from '../public/sim.js'
import { unpack } from '../public/wire.js'

const roster = [...FIGHTERS, ...EXTRA]
const count = 32
const mode = 'brawl'
const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)

// Run toward the nearest opponent on a similar elevation. Jump together at
// the start, then engage once the initial spawn protection has expired.
function input(me, state, age) {
  let target,
    best = Infinity
  for (const p of state.players) {
    if (!p.alive || p.id === me.id) continue
    const cost = distance(me, p) + Math.abs(me.y - p.y) * 3
    if (cost < best) {
      best = cost
      target = p
    }
  }
  const d = target && distance(me, target)
  const x = d ? (target.x - me.x) / d : 0
  const z = d ? (target.z - me.z) / d : 0
  // Everyone takes one swing, even on distant ledges, then attacks at close range.
  return { t: 'input', seq: state.tick, x, z, jump: age < 9, attack: age >= 54 && (age < 65 || d < 2.7) }
}

async function exercise(map, origin, sockets) {
  const players = new Map()
  const frames = new Map()
  const moved = new Set(),
    jumped = new Set(),
    attacked = new Set()
  let hits = 0,
    shared = 0,
    failure
  function onFrame(client, packet, msg) {
    const state = unpack(msg, map, mode)
    if (players.size !== count || state.players.some((p) => p.bot)) return
    assert.equal(state.players.length, count)
    assert.equal(state.phase, 'live')
    assert.ok(state.tick > client.lastTick, 'Frames must arrive in order')
    client.lastTick = state.tick
    client.start ??= state.tick
    let frame = frames.get(state.tick)
    if (!frame) {
      frame = { bytes: packet, seen: 0 }
      frames.set(state.tick, frame)
    }
    assert.ok(packet.equals(frame.bytes), map + ' clients diverged at tick ' + state.tick)
    if (++frame.seen === count) {
      shared++
      frames.delete(state.tick)
      for (const e of state.events) {
        if (e.type === 'attack' && players.has(e.id)) attacked.add(e.id)
        if (
          e.type === 'hit' &&
          players.has(e.id) &&
          players.has(e.target) &&
          e.damage > 0 &&
          e.id !== e.target
        )
          hits++
      }
    }
    const me = state.players.find((p) => p.id === client.id)
    assert.ok(me, 'Missing local player')
    assert.equal(me.fighter, client.fighter)
    assert.equal(me.name, client.name)
    client.first ??= me
    if (me.seq > 0 && distance(me, client.first) > 0.35) moved.add(me.id)
    if (me.jumps > 0 && !me.grounded && me.vy > 0 && me.y > client.first.y + 0.25) jumped.add(me.id)
    client.ws.send(JSON.stringify(input(me, state, state.tick - client.start)))
  }

  function connect(index) {
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { origin })
    sockets.push(ws)
    const client = {
      ws,
      name: 'T' + String(index).padStart(3, '0'),
      fighter: roster[index % roster.length],
      lastTick: -1,
    }
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          t: 'join',
          map,
          mode,
          expanded: true,
          name: client.name,
          fighter: client.fighter,
        }),
      ),
    )
    ws.on('error', (error) => {
      failure ??= error
    })
    ws.on('message', (packet) => {
      if (failure) return
      try {
        const msg = JSON.parse(packet)
        if (msg.t === 'joined') {
          assert.ok(index < count, 'A full room accepted a 33rd player')
          assert.equal(msg.map, map)
          assert.equal(msg.mode, mode)
          assert.ok(msg.id && !players.has(msg.id), 'Duplicate player ID')
          client.id = msg.id
          players.set(msg.id, client)
        } else if (msg.t === 'error') {
          assert.equal(index, count, msg.message)
          client.error = msg.message
        } else if (msg.t === 'frame') onFrame(client, packet, msg)
      } catch (error) {
        failure = error
      }
    })
    return client
  }

  const deadline = Date.now() + 15000
  async function until(test) {
    while (!test() && !failure && Date.now() < deadline) await sleep(20)
    if (failure) throw failure
    assert.ok(
      test(),
      map +
        ' timed out ' +
        JSON.stringify({
          joined: players.size,
          moved: moved.size,
          jumped: jumped.size,
          attacked: attacked.size,
          shared,
          hits,
        }),
    )
  }
  for (let i = 0; i < count; i++) connect(i)
  await until(() => players.size === count)
  const extra = connect(count)
  await until(() => extra.error)
  assert.match(extra.error, /32|thirty.two|full/i)
  await until(
    () =>
      shared >= 100 && moved.size === count && jumped.size === count && hits > 0 && attacked.size === count,
  )
  console.log(
    `${map} — 32 clients moved, jumped and attacked, ${hits} hits, ${shared} identical snapshots. 33rd join refused.`,
  )
}

assert.ok(process.env.SM64_ROM, 'Set SM64_ROM to your local US .z64 file')
const server = createArenaServer(new Uint8Array(await readFile(process.env.SM64_ROM)))
const sockets = []
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  // Fill the four public maps on the same host to detect accidental room sharing.
  await Promise.all(['castle', 'bob', 'lobby', 'whomp'].map((map) => exercise(map, origin, sockets)))
} finally {
  for (const ws of sockets) ws.terminate()
  server.close()
}
