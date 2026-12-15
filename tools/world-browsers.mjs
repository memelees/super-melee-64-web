// Two actual browser profiles. The server has no cartridge. Each game loads its own files.
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { strict as assert } from 'node:assert'
import { createArenaServer } from '../server.js'
import { unpack } from '../public/wire.js'
const { SM64_ROM, MELEE_ISO, AKANEIA_ISO, SHOT_DIR } = process.env
assert(SM64_ROM && MELEE_ISO, 'Set SM64_ROM and MELEE_ISO to local files')
const server = createArenaServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/'
const chrome = await chromium.launch({
  channel: 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})
const errors = []
async function until(test, ms = 16000) {
  const start = Date.now()
  while (!test()) {
    if (errors.length) throw Error(errors.join(', '))
    if (Date.now() - start > ms) throw Error('Timed out ' + test)
    await wait(45)
  }
}
async function load(name, primary) {
  const page = await chrome.newPage({
    viewport: primary ? { width: 1380, height: 810 } : { width: 860, height: 590 },
  })
  const obj = { name, page, frames: new Map(), leads: 0, sent: new Set() }
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('request', (r) => {
    if (r.method() !== 'GET' || !r.url().startsWith(base))
      errors.push(r.method() + ' ' + r.url().slice(0, 80))
  })
  page.on('websocket', (s) => {
    s.on('framesent', ({ payload }) => {
      const msg = JSON.parse(payload)
      obj.sent.add(msg.t)
      assert(payload.length < 24576)
      if (msg.t === 'frame')
        assert.deepEqual(Object.keys(msg).sort(), [
          'coins',
          'events',
          'phase',
          'players',
          'radius',
          'remaining',
          'round',
          't',
          'tick',
          'winner',
        ])
    })
    s.on('framereceived', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.t === 'error') errors.push(m.message)
      if (m.t === 'joined') {
        obj.id = m.id
        obj.map = m.map
        obj.mode = m.mode
      }
      if (m.t === 'lead') obj.leads++
      if (m.t === 'frame') {
        obj.state = unpack(m, obj.map, obj.mode)
        obj.me = obj.state.players.find((p) => p.id === obj.id)
        obj.frames.set(m.tick, payload)
      }
    })
  })
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('#files').setInputFiles([SM64_ROM, primary ? MELEE_ISO : AKANEIA_ISO || MELEE_ISO])
  await page.locator('#selection').waitFor()
  const extra = await page.locator('[data-fighter="Sn"]').count()
  if (AKANEIA_ISO) assert(extra, 'Expected Akaneia on both clients')
  await page.fill('#nickname', name)
  await page.click('[data-fighter="' + (extra ? (primary ? 'Sn' : 'Ts') : primary ? 'Mr' : 'Fx') + '"]')
  console.log(name, 'loaded', await page.textContent('#rosterInfo'))
  return obj
}
try {
  const [a, b] = await Promise.all([load('FINN', true), load('PIP', false)])
  if (SHOT_DIR) await a.page.screenshot({ path: SHOT_DIR + '/select.png' })
  await a.page.click('#play')
  await until(() => a.me && a.state.players.length === 32)
  await b.page.click('#play')
  await until(() => a.state.players.filter((p) => !p.bot).length === 2 && b.me)
  await until(() => a.frames.size > 25 && b.frames.size > 25)
  assert.equal(a.map, 'castle')
  assert.equal(a.mode, 'brawl')
  assert.equal(a.leads, 1)
  const common = [...a.frames].filter(([tick]) => b.frames.has(tick))
  assert(common.length >= 20)
  for (const [tick, v] of common) assert.equal(v, b.frames.get(tick))
  assert.equal(a.state.players.filter((p) => p.bot).length, 30)
  console.log(common.length, 'identical snapshots with two guests and 30 CPUs.')
  if (SHOT_DIR) await a.page.screenshot({ path: SHOT_DIR + '/meet.png' })
  await a.page.keyboard.down('w')
  await a.page.keyboard.down('Space')
  await until(() => b.state.players.some((p) => p.id === a.id && p.jumps > 0))
  await a.page.keyboard.up('Space')
  await a.page.keyboard.up('w')
  if (SHOT_DIR) await a.page.screenshot({ path: SHOT_DIR + '/leap.png' })
  await a.page.keyboard.press('F6')
  await a.page.click('[data-fighter="Ca"]')
  await a.page.keyboard.press('v')
  await a.page.click('#play')
  await until(() => b.state.players.some((p) => p.id === a.id && p.fighter === 'Ca' && p.costume === 1))
  await a.page.keyboard.down('j')
  await until(() => b.state.players.some((p) => p.id === a.id && p.pose === 'attack'))
  await a.page.keyboard.up('j')
  console.log('Remote player observed jump, F6 switch and strike.')
  const last = b.state.tick
  await a.page.close()
  await until(
    () => b.leads === 1 && b.state.tick > last + 60 && b.state.players.filter((p) => !p.bot).length === 1,
  )
  assert.equal(b.me.name, 'PIP')
  assert(b.sent.has('frame'))
  console.log('New leader advanced from', last, 'to', b.state.tick)
  await b.page.mouse.move(21, 21)
  await b.page.click('#exit')
  await b.page.click('#summary')
  await b.page.selectOption('#mapChoice', 'bob')
  await b.page.click('#play')
  await until(() => b.map === 'bob' && b.state.map === 'bob')
  await b.page.locator('#travel').waitFor()
  await b.page.keyboard.press('f')
  await until(() => b.map === 'lobby' && b.state.map === 'lobby')
  console.log('Travel from Bob-omb Battlefield into castle lobby succeeded.')
  await b.page.mouse.move(21, 21)
  await b.page.click('#exit')
  await b.page.selectOption('#mapChoice', 'whomp')
  await b.page.click('#play')
  await until(() => b.map === 'whomp' && b.state.map === 'whomp')
  await b.page.locator('#travel').waitFor()
  if (SHOT_DIR) await b.page.screenshot({ path: SHOT_DIR + '/fort.png' })
  await b.page.keyboard.press('f')
  await until(() => b.map === 'lobby' && b.state.map === 'lobby')
  console.log('Whomp and return through the castle link succeeded.')
  assert.deepEqual(errors, [])
} finally {
  await chrome.close()
  server.close()
}
