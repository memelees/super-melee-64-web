// One Chrome host running the production worker and renderer. The other
// 31 sockets send controller input and compare the public snapshots.
// Requires a build with dist/engine/battle.{js,wasm}, SM64_ROM and
// MELEE_ISO. Set AKANEIA_ISO for the expanded roster using a clean disc.
// Run node tools/native-world.mjs [--all-maps].
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { WebSocket } from 'ws'
import { createArenaServer } from '../server.js'
import { FIGHTERS, EXTRA, WORLD_CAPACITY } from '../public/sim.js'
import { unpack } from '../public/wire.js'

const { SM64_ROM, MELEE_ISO, AKANEIA_ISO } = process.env
assert(SM64_ROM && MELEE_ISO, 'Set SM64_ROM and MELEE_ISO to local files')
const server = createArenaServer(null, true)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/'
const errors = []
function guard(f) {
  return (...args) => {
    try {
      f(...args)
    } catch (error) {
      errors.push(error)
    }
  }
}

async function until(condition, describe, ms = 30000) {
  const deadline = Date.now() + ms
  while (!condition()) {
    if (errors.length) throw errors[0]
    if (Date.now() > deadline) throw Error('Timed out waiting for ' + describe())
    await wait(35)
  }
  if (errors.length) throw errors[0]
}

const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z)
function pad(state, p) {
  let target,
    gap = Infinity
  for (const q of state.players) {
    if (p === q || !q.alive) continue
    const d = distance(p, q) + Math.abs(p.y - q.y)
    if (d < gap) {
      gap = d
      target = q
    }
  }
  if (!target) return
  const d = distance(p, target)
  const moving = d > 0.85
  const phase = (state.tick + p.slot * 3) % 54
  return {
    t: 'input',
    seq: state.tick,
    x: moving ? (target.x - p.x) / d : 0,
    z: moving ? (target.z - p.z) / d : 0,
    cameraYaw: 0,
    jump: target.y > p.y + 1.5 && phase < 9,
    attack: phase >= 9 && phase < 18,
    special: phase >= 36 && phase < 45,
  }
}

async function exercise(page, socket, mode, map, expanded) {
  const roster = expanded ? [...FIGHTERS, ...EXTRA] : FIGHTERS
  const guests = [],
    frames = new Map(),
    inputs = new Set()
  const stats = { mode, map, shared: 0, hits: 0, attacks: 0, items: 0, held: 0, largest: 0 }
  let state,
    host,
    leads = 0,
    closing = false
  const describe = () =>
    JSON.stringify({
      ...stats,
      tick: state?.tick,
      phase: state?.phase,
      controls: inputs.size,
      bots: state?.players.filter((p) => p.bot).length,
    })
  function receive(id, msg, raw) {
    if (msg.t === 'error') throw Error(msg.message)
    if (msg.t !== 'frame') return
    assert(msg.native, 'Unexpected JavaScript simulation')
    const length = Buffer.byteLength(raw)
    assert(length < 16300, 'Frame exceeds the PeerJS JSON transport limit')
    stats.largest = Math.max(stats.largest, length)
    let frame = frames.get(msg.tick)
    if (!frame) {
      const current = unpack(msg, map, mode, expanded)
      assert.equal(current.players.length, WORLD_CAPACITY)
      frame = { raw, seen: new Set(), current }
      frames.set(msg.tick, frame)
      if (frames.size > 120) frames.delete(frames.keys().next().value)
      if (!state || state.tick < current.tick) {
        state = current
        for (const peer of guests) {
          if (!peer.id || peer.ws.readyState !== WebSocket.OPEN) continue
          const p = state.players.find((q) => q.id === peer.id)
          if (!p?.alive) continue
          const control = pad(state, p)
          if (control) peer.ws.send(JSON.stringify(control))
        }
      }
    }
    assert(raw === frame.raw, 'Clients saw different snapshots at tick ' + msg.tick)
    frame.seen.add(id)
    if (frame.seen.size !== WORLD_CAPACITY || closing) return
    const { players, events, items, phase } = frame.current
    if (players.some((p) => p.bot) || phase !== 'live') return
    stats.shared++
    const ids = new Set(players.map((p) => p.id))
    for (const peer of guests) {
      const p = players.find((q) => q.id === peer.id)
      assert.equal(p?.name, peer.name)
      assert(p.fighter === peer.fighter || (peer.fighter === 'Zd' && p.fighter === 'Sk'))
      assert(Number.isInteger(p.animation) && Number.isFinite(p.frame))
      if (p.seq > 0) inputs.add(peer.id)
    }
    for (const e of events) {
      if (ids.has(e.id) && e.id !== host && (e.type === 'attack' || e.type === 'special')) stats.attacks++
      if (e.type === 'hit' && e.damage > 0 && e.id !== e.target && ids.has(e.id) && ids.has(e.target))
        stats.hits++
    }
    const common = items.filter((e) => e.itemKind < 35)
    for (const e of common) {
      assert(e.serial > 0)
      assert([e.x, e.y, e.z].every(Number.isFinite))
    }
    stats.items = Math.max(stats.items, common.length)
    stats.held = Math.max(stats.held, common.filter((e) => e.held).length)
  }

  const onHost = guard(({ payload }) => {
    const msg = JSON.parse(payload)
    if (msg.t === 'joined') {
      assert.equal(msg.map, map)
      assert.equal(msg.mode, mode)
      host = msg.id
    }
    if (msg.t === 'lead') {
      assert(msg.native)
      assert.equal(msg.expanded, expanded)
      leads++
    }
    receive(host, msg, payload)
  })
  socket.on('framereceived', onHost)
  try {
    await page.click('[data-mode="' + mode + '"]')
    if (!(await page.locator('#mapChoice').isVisible())) await page.click('#summary')
    await page.selectOption('#mapChoice', map)
    await page.click('#play')
    await until(() => state?.players.filter((p) => p.bot).length === 31, describe)
    assert.equal(leads, 1)
    assert.equal(state.players.find((p) => p.id === host)?.name, 'HOST')
    console.log(mode, map, 'started with 31 CPUs')
    for (let i = 1; i < WORLD_CAPACITY; i++) {
      const ws = new WebSocket(base.replace('http:', 'ws:') + 'ws')
      const peer = { ws, name: 'P' + String(i).padStart(3, '0'), fighter: roster[i % roster.length] }
      guests.push(peer)
      ws.on('error', (e) => errors.push(e))
      ws.on('open', () =>
        ws.send(
          JSON.stringify({
            t: 'join',
            native: true,
            expanded,
            map,
            mode,
            fighter: peer.fighter,
            name: peer.name,
          }),
        ),
      )
      ws.on(
        'message',
        guard((raw) => {
          const text = raw.toString()
          const msg = JSON.parse(text)
          if (msg.t === 'joined') peer.id = msg.id
          assert.notEqual(msg.t, 'lead', 'A guest took over from Chrome')
          receive(peer.id, msg, text)
        }),
      )
    }
    await until(
      () => stats.shared >= 60 && stats.hits && stats.attacks && stats.items && inputs.size === 31,
      describe,
    )
    assert.equal(leads, 1)
    const slots = new Set(guests.slice(-4).map((peer) => state.players.find((p) => p.id === peer.id).slot))
    closing = true
    for (const peer of guests.slice(-4)) peer.ws.close()
    await until(() => state.players.filter((p) => p.bot).length === 4, describe)
    for (const p of state.players.filter((p) => p.bot)) assert(slots.has(p.slot))
    const last = state.tick
    for (const peer of guests) peer.ws.close()
    await until(() => state.tick > last + 12 && state.players.filter((p) => p.bot).length === 31, describe)
    console.log(describe(), 'verified 32 listeners and CPU backfill')
    await page.mouse.move(21, 21)
    await page.click('#exit')
    await page.locator('#selection').waitFor()
  } finally {
    socket.off('framereceived', onHost)
    for (const peer of guests) peer.ws.terminate()
  }
}

let browser
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
  const page = await browser.newPage({ viewport: { width: 1024, height: 720 } })
  page.on('pageerror', (e) => errors.push(e))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.text().includes('Native Melee could not load'))
      console.error(msg.text().slice(0, 400))
  })
  page.on(
    'request',
    guard((r) => assert(r.method() === 'GET' && r.url().startsWith(base), 'Unexpected network request')),
  )
  // Exercise the standalone map fallback while still serving the native fighter engine.
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') document.documentElement.removeAttribute('data-adventure')
    })
  })
  const connected = page.waitForEvent('websocket')
  await page.goto(base, { waitUntil: 'networkidle' })
  const socket = await connected
  assert(await page.locator('html[data-native]').count(), 'Build dist/engine/battle.js and battle.wasm first')
  await page.locator('#files').setInputFiles([SM64_ROM, MELEE_ISO])
  await page.locator('#selection').waitFor({ timeout: 60000 })
  const expanded = !!(await page.locator('[data-fighter="Sn"]').count())
  if (AKANEIA_ISO) assert(expanded, 'Local Akaneia overlay did not load')
  await page.fill('#nickname', 'HOST')
  await page.click('[data-fighter="Fx"]')
  console.log('Loaded', await page.textContent('#rosterInfo'))
  await exercise(page, socket, 'brawl', 'castle', expanded)
  await exercise(page, socket, 'royale', 'bob', expanded)
  if (process.argv.includes('--all-maps')) {
    await exercise(page, socket, 'brawl', 'lobby', expanded)
    await exercise(page, socket, 'royale', 'whomp', expanded)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.close()
}
