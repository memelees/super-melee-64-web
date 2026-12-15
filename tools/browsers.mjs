import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createArenaServer } from '../server.js'
const { SM64_ROM: pathA, MELEE_ISO: pathB } = process.env
assert(pathA && pathB, 'Set SM64_ROM and MELEE_ISO to local game files for this test.')
const server = createArenaServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
server.unref()
const base = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})
const errs = []
async function load(name, url, width, height) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(16000)
  const player = { page, frames: [], sent: new Set(), max: 0 }
  page.on('pageerror', (e) => errs.push(name + ' ' + e))
  page.on('request', (r) => {
    if (r.method() !== 'GET' || (!r.url().startsWith(base) && !r.url().startsWith('data:')))
      errs.push(r.method() + ' ' + r.url().slice(0, 100))
  })
  page.on('websocket', (s) => {
    s.on('framesent', ({ payload }) => {
      const m = JSON.parse(payload)
      player.max = Math.max(player.max, payload.length)
      player.sent.add(m.t)
      if (m.t === 'join') console.log(name, 'joining', m)
    })
    s.on('framereceived', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.t === 'state') {
        player.frames.push(m)
        player.data = m
      }
      if (m.t === 'joined') player.me = m.id
    })
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  if (name === 'Red') {
    await page
      .locator('#files')
      .setInputFiles({ name: 'bad.z64', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1024) })
    await page.locator('#error').waitFor({ state: 'visible' })
    await page.locator('#files').setInputFiles([pathA])
    await page.locator('#cartridge.ready').waitFor()
    await page.waitForFunction(() => !document.getElementById('browse').disabled)
    await page.locator('#files').setInputFiles([pathB])
  } else {
    await page.locator('#files').setInputFiles([pathB, pathA])
  }
  await page.locator('#selection').waitFor()
  await page.fill('#nickname', name)
  await page.locator('[data-fighter="' + (name === 'Red' ? 'Mr' : 'Fc') + '"]').click()
  return player
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (test, limit = 12000) => {
  let t = Date.now()
  while (!test()) {
    await wait(40)
    if (Date.now() > t + limit) throw Error('condition timed out ' + test)
  }
}
try {
  const a = await load('Red', base + '?map=arena', 960, 620)
  await a.page.locator('#remember').check()
  await a.page.waitForFunction(() => !document.getElementById('remember').disabled)
  await a.page.reload({ waitUntil: 'networkidle' })
  await a.page.locator('#selection').waitFor()
  assert(await a.page.locator('#remember').isChecked())
  await a.page.fill('#nickname', 'Red')
  await a.page.click('[data-fighter="Mr"]')
  await a.page.click('#summary')
  await a.page.click('[data-mode="brawl"]')
  await a.page.selectOption('#roomType', 'new')
  await a.page.click('#play')
  await a.page.click('#invite')
  const shared = await a.page.inputValue('#address')
  console.log('URL', shared)
  await a.page.click('#share form button')
  const b = await load('Blue', shared, 393, 852)
  await b.page.setViewportSize({ width: 900, height: 575 })
  await b.page.click('#play')
  await until(() => a.data?.players.length === 2 && a.data.players.every((p) => !p.bot) && b.data)
  // Restart the duel with fresh, opposing spawns after both imports.
  await Promise.all(
    [a, b].map(async ({ page }) => {
      await page.mouse.move(103, 114, { steps: 3 })
      await page.click('#exit')
    }),
  )
  await a.page.selectOption('#roomType', 'code')
  await a.page.fill('#code', new URL(shared).searchParams.get('room'))
  a.frames.length = 0
  b.frames.length = 0
  for (const x of [a, b]) x.data = null
  await Promise.all([a, b].map(({ page }) => page.click('#play')))
  await until(() => a.data?.players.length === 2 && a.data.players.every((p) => !p.bot) && b.data)
  await wait(1000)
  const pos = (client, id) => client.data.players.find((p) => p.id === id)
  const myX = pos(a, a.me).x
  const dir = pos(a, b.me).x > myX ? 'd' : 'a'
  await a.page.keyboard.down(dir)
  await a.page.keyboard.down('j')
  await until(
    () =>
      a.frames.some((s) => s.events.some((e) => e.type === 'hit' && e.id === a.me && e.target === b.me)),
    6000,
  )
  await a.page.keyboard.up('j')
  await a.page.keyboard.up(dir)
  await a.page.keyboard.down('Space')
  await wait(200)
  await a.page.keyboard.up('Space')
  const hit = a.frames.find((s) =>
    s.events.some((e) => e.type === 'hit' && e.id === a.me && e.target === b.me),
  )
  await until(() => b.frames.find((s) => s.tick === hit.tick))
  assert.deepEqual(
    hit,
    b.frames.find((s) => s.tick === hit.tick),
  )
  const blue = pos(b, b.me)
  await b.page.keyboard.down(blue.x < 0 ? 'a' : 'd')
  await until(() => a.frames.some((s) => s.events.some((e) => e.type === 'ko' && e.target === b.me)))
  await b.page.keyboard.up(blue.x < 0 ? 'a' : 'd')
  const ko = a.frames.find((s) => s.events.some((e) => e.type === 'ko' && e.target === b.me))
  await until(() => b.frames.find((s) => s.tick === ko.tick))
  assert.deepEqual(
    ko,
    b.frames.find((s) => s.tick === ko.tick),
  )
  console.log('Shared hit & KO:', hit.tick, ko.tick, ko.events)
  await until(() => pos(a, b.me).alive)
  for (const { page } of [a, b]) {
    await page.mouse.move(103, 114, { steps: 3 })
    await page.click('#exit')
  }
  for (const { page } of [a, b]) {
    if (!(await page.locator('#options').evaluate((el) => el.open))) await page.click('#summary')
    await page.click('[data-mode="royale"]')
    await page.selectOption('#roomType', 'public')
    await page.click('#play')
  }
  await until(() => b.data.players.filter((p) => !p.bot).length === 2 && b.data.mode === 'royale')
  await wait(1500)
  await wait(3150)
  await a.page.keyboard.down('ShiftRight')
  await until(() => b.frames.some((s) => s.players.some((p) => p.id === a.me && p.pose === 'shield')))
  await a.page.keyboard.up('ShiftRight')
  await wait(11300)
  console.log(
    'royale',
    a.data.radius,
    b.data.radius,
    a.data.alive,
    b.data.players.map((p) => p.name),
  )
  assert(a.data.radius < 12 && b.data.radius < 12)
  assert.deepEqual(errs, [])
  for (const client of [a, b]) {
    assert.ok(client.max < 256)
    assert.deepEqual(client.sent, new Set(['ping', 'input', 'join', 'leave']))
  }
  await a.page.mouse.move(41, 62, { steps: 3 })
  await a.page.click('#exit')
  await a.page.click('#change')
  await a.page.locator('#setup').waitFor()
  await a.page.waitForTimeout(500)
  assert(await a.page.locator('#setup').isVisible())
  console.log('PASSED')
} finally {
  console.log(errs)
  await browser.close()
  server.close()
}
