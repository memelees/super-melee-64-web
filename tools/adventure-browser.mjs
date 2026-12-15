// Optional integration test. Build dist with Adventure first. Only room
// discovery is stubbed. Two actual CoopDX instances talk over BroadcastChannel.
import { POSE } from '../public/moves.js'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { chromium } from 'playwright-core'

const { SM64_ROM, MELEE_ISO, AKANEIA_ISO, SHOT_DIR } = process.env
assert(SM64_ROM && MELEE_ISO, 'Set SM64_ROM and MELEE_ISO to local files')
const dist = new URL('../dist/', import.meta.url)
const mount = '/adventure-test/'
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}
const errors = []
const server = createServer(async (req, res) => {
  const path = new URL(req.url, base).pathname
  const file = path.slice(mount.length) || 'index.html'
  if (
    req.method !== 'GET' ||
    !path.startsWith(mount) ||
    !/^[\w./-]+$/.test(file) ||
    file.startsWith('/') ||
    file.includes('..')
  )
    return res.writeHead(404).end()
  try {
    const data = await readFile(new URL(file, dist))
    res
      .writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Content-Length': data.length,
      })
      .end(data)
  } catch {
    res.writeHead(404).end()
  }
})

// The first tab claims the room. The second sees a duplicate name, which
// is when the shipped transport looks for a local tab with that room.
const discovery = `
window.Peer = class {
  constructor(id) {
    this.id = id
    this.handlers = {}
    const key = 'test-room-' + id
    const host = !localStorage.getItem(key)
    if (host) localStorage.setItem(key, 'claimed')
    queueMicrotask(() => host ? this.handlers.open() : this.handlers.error({type:'unavailable-id'}))
  }
  on(event, handler) { this.handlers[event] = handler }
  destroy() {}
  connect() { throw Error('Room did not use the local tab transport') }
}`

const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + mount
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 800, height: 544 } })
await context.route('**/*', (route) => {
  const r = route.request()
  if (r.method() !== 'GET' || r.postDataBuffer() !== null || !r.url().startsWith(base)) {
    errors.push('Unexpected request ' + r.method() + ' ' + r.url().slice(0, 100))
    return route.abort()
  }
  if (r.url() === base + 'vendor/peerjs.min.js')
    return route.fulfill({ contentType: 'text/javascript', body: discovery })
  return route.continue()
})
await context.routeWebSocket('**/*', (ws) => {
  errors.push('Unexpected WebSocket')
  return ws.close()
})

async function pick(page, id, costume) {
  await page.click('[data-fighter="' + id + '"]')
  await page.click('#costumes [data-costume="' + costume + '"]')
  await page.click('#play')
}

async function enter(url, host, id, costume) {
  const p = await context.newPage()
  p.setDefaultTimeout(75000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (
      /Native fighter unavailable|Native Melee could not load|Native combat stopped|Using browser fighter controls/.test(
        m.text(),
      )
    )
      errors.push(m.text())
  })
  if (host) {
    // A bookmark or an older map invite must never drop into a standalone fight.
    for (const query of ['', '?map=bob', '?mode=royale&map=arena&room=ACE123']) {
      await p.goto(base + query)
      assert.match(await p.textContent('#summary'), /Free Roam/)
      assert.equal(await p.locator('#modes, #mapChoice').count(), 0)
      assert.equal(await p.inputValue('#code'), query.includes('room=') ? 'ACE123' : '')
    }
  }
  await p.goto(url)
  assert(await p.locator('html[data-adventure]').count(), 'Build dist with ADVENTURE_BUILD set')
  await p.locator('#browse:enabled').waitFor()
  await p.locator('#files').setInputFiles([SM64_ROM, host ? MELEE_ISO : AKANEIA_ISO || MELEE_ISO])
  await p.locator('#selection:visible, #error:visible').first().waitFor()
  assert(await p.locator('#selection').isVisible(), await p.textContent('#error'))
  assert.equal(await p.locator('#modes, #mapChoice').count(), 0)
  assert.match(await p.textContent('#summary'), /Free Roam/)
  await p.fill('#nickname', host ? 'JAX' : 'KIT')
  await pick(p, id, costume)
  await p.waitForFunction(() => !!window.__sm64FighterFrame || !document.querySelector('#joinError').hidden)
  assert(await p.locator('#joinError').isHidden(), await p.textContent('#joinError'))
  await p.evaluate(() => {
    const gl = document.querySelector('#view').getContext('webgl2')
    const drawArrays = gl.drawArrays
    // This script exercises a particular exchange between two humans.
    // Place the crowd behind the starting camera so a CPU can't grab
    // either player while the second browser is loading the disc.
    const step = window.__sm64Fight
    window.__sm64Fight = (...args) => {
      step(...args)
      const me = window.__sm64Pose(0)
      const crowd = window.__sm64Crowd?.()
      if (!me || !crowd?.leader) return
      for (const p of crowd.players) {
        if (p.z >= 5900) continue
        const x = -1300 + ((p.slot % 8) - 3) * 220,
          z = 6220 + Math.floor(p.slot / 8) * 230
        const y = me.floorAt(x, 2000, z)
        Object.assign(p, { x, y: y > -10000 ? y : 700, z, reset: true })
      }
    }
    const draw = window.__sm64FighterFrame
    let depthVertices = 0,
      drewDepth = false
    gl.drawArrays = function (mode, first, count) {
      if (mode === gl.TRIANGLES && count === depthVertices && count > 0) drewDepth = true
      drawArrays.call(this, mode, first, count)
    }
    window.__sm64FighterFrame = (data, depth) => {
      depthVertices = (depth?.length || 0) / 4
      drewDepth = false
      draw(data, depth)
      const players = []
      // AdventureView starts with a projection matrix and four frame fields.
      for (let i = 0, p = 20; i < data[18]; i++, p += 24) {
        if (data[p + 6] > 0)
          players[data[p]] = {
            id: String.fromCharCode(data[p + 1], data[p + 2]),
            costume: data[p + 3],
            pose: data[p + 4],
            speed: data[p + 7],
            x: data[p + 20], // Camera-relative X translation in the root matrix.
          }
      }
      window.probe = { players, tick: data[16], drewDepth, triangles: depthVertices / 3 }
    }
    window.stopProbe = () => {
      gl.drawArrays = drawArrays
      window.__sm64FighterFrame = draw
    }
  })
  await p.waitForFunction(
    () =>
      !document.querySelector('#joinError').hidden ||
      (document.querySelector('#loading').hidden && !!window.probe?.players[0]),
  )
  assert(await p.locator('#joinError').isHidden(), await p.textContent('#joinError'))
  assert.equal(
    await p.evaluate(() => document.querySelector('#adventure').contentWindow.PeerNetwork.isHost),
    host,
  )
  const frame = await p.evaluate(() => window.probe)
  assert(
    frame.drewDepth && Number.isInteger(frame.triangles),
    'No depth pass. Rebuild the Adventure engine and dist.',
  )
  assert.deepEqual(errors, [])
  await expectPlayer(p, 0, id, costume)
  return p
}

async function expectPlayer(p, slot, id, costume) {
  await p.waitForFunction(
    ([slot, id, costume]) => {
      const model = window.probe.players[slot]
      return model?.id === id && model.costume === costume && window.probe.drewDepth
    },
    [slot, id, costume],
    { timeout: 55000 },
  )
}

async function quit(p) {
  await p.bringToFront()
  await p.evaluate(() => window.stopProbe())
  await p.mouse.move(45, 45)
  await p.click('#exit')
  await p.locator('#selection').waitFor()
  assert(await p.evaluate(() => !document.querySelector('#adventure') && !window.__sm64FighterFrame))
}

try {
  const host = await enter(base + '?mode=adventure&room=ACE123', true, 'Pk', 1)
  await host.mouse.move(45, 45)
  await host.click('#invite')
  const invite = await host.inputValue('#address')
  assert.equal(invite, base + '?mode=brawl&room=ACE123')
  await host.click('#share form button')
  const guest = await enter(invite, false, 'Fx', 2)
  await Promise.all([expectPlayer(host, 1, 'Fx', 2), expectPlayer(guest, 1, 'Pk', 1)])
  console.log('Both tabs entered the castle grounds with two fighters and a working depth pass.')
  const crowded = await host.evaluate(() => !!window.__sm64Crowd?.())
  if (crowded) {
    for (const p of [host, guest]) {
      await p.waitForFunction(() => window.__sm64Crowd()?.players.length === 30)
      const c = await p.evaluate(() => {
        const { humans, players, leader } = window.__sm64Crowd()
        return [humans, leader, new Set(players.map((row) => row.name)).size]
      })
      assert.deepEqual(c, [2, p === host, 30])
    }
    console.log('Both browsers see 30 CPU seats in addition to the two players.')
  }
  // Both spawn in reach. Test a real grab and throw before moving apart.
  await Promise.all(
    [guest, host].map((p) =>
      p.waitForFunction(
        (idle) => window.__sm64Pose(0)?.pose === idle && window.__sm64Pose(1)?.pose === idle,
        POSE.idle,
      ),
    ),
  )
  if (await host.locator('html[data-native]').count()) {
    for (const page of [guest, host]) {
      const state = await (
        await page.waitForFunction(() => {
          const a = window.__sm64Pose(0),
            b = window.__sm64Pose(1)
          return a?.motion === 14 && b && [a.motion, b.animation]
        })
      ).jsonValue()
      assert.equal(state[0], 14, 'Expected native wait state')
      assert.ok(Number.isInteger(state[1]), 'Missing peer animation index')
    }
    console.log('Both native Melee engines are running and exchanging animation indices.')
  }
  await guest.keyboard.down('ShiftLeft')
  await guest.waitForFunction((hold) => window.__sm64Pose(0)?.pose === hold, POSE.hold)
  await guest.keyboard.up('ShiftLeft')
  const native = await guest.locator('html[data-native]').count()
  if (native) await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 216)
  await guest.keyboard.down('j')
  if (native) await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 217)
  else await host.waitForFunction(() => window.__sm64Pose(0)?.percent === 3)
  await guest.keyboard.up('j')
  if (native) await host.waitForFunction(() => window.__sm64Pose(0)?.percent === 3)
  if (native) await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 216)
  const baseline = await host.evaluate(() => window.__sm64Pose(0)?.percent)
  await guest.keyboard.down('q')
  if (native) await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 221)
  await host.waitForFunction(() => window.__sm64Pose(0)?.y > 300)
  await guest.keyboard.up('q')
  // Finishing the victim's landing does not guarantee the attacker is
  // actionable yet. Send a fresh B press once both peers see the recovery.
  await Promise.all(
    [host, guest].map((p) =>
      p.waitForFunction(
        (idle) => window.__sm64Pose(0)?.pose === idle && window.__sm64Pose(1)?.pose === idle,
        POSE.idle,
      ),
    ),
  )
  const beforeShot = await host.evaluate(() => window.__sm64Pose(0).percent)
  assert(beforeShot > baseline)
  await guest.keyboard.down('k')
  await host.waitForFunction((before) => window.__sm64Pose(0)?.percent > before, beforeShot)
  await guest.keyboard.up('k')
  await guest.waitForFunction(
    ([idle, before]) => window.__sm64Pose(0)?.pose === idle && window.__sm64Pose(1)?.percent > before,
    [POSE.idle, beforeShot],
  )
  console.log('Fox caught, pummeled, threw and shot the other player. Both clients registered the damage.')
  // A dash can take the guest outside the host camera. Check both
  // rendered costumes and both transformations while still in view.
  await guest.keyboard.press('F6')
  await guest.locator('#selection').waitFor()
  await pick(guest, 'Pk', 2)
  await Promise.all([
    expectPlayer(host, 1, 'Pk', 2),
    expectPlayer(guest, 0, 'Pk', 2),
    expectPlayer(host, 0, 'Pk', 1),
  ])
  if (SHOT_DIR) await guest.screenshot({ path: SHOT_DIR + '/adventure-party.png' })
  if (await guest.locator('html[data-native]').count()) {
    await guest.keyboard.press('F6')
    await guest.locator('#selection').waitFor()
    await pick(guest, 'Zd', 0)
    await expectPlayer(guest, 0, 'Zd', 0)
    await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 14)
    for (const id of ['Sk', 'Zd']) {
      await guest.keyboard.down('e')
      await guest.keyboard.down('k')
      await expectPlayer(guest, 0, id, 0)
      // Keep the original down special held through the form change.
      await guest.waitForFunction(
        (tick) => window.probe.tick >= tick + 35,
        await guest.evaluate(() => window.probe.tick),
      )
      await guest.keyboard.up('k')
      await guest.keyboard.up('e')
      await guest.waitForFunction(() => window.__sm64Pose(0)?.motion === 14)
      assert.equal(await guest.evaluate(() => window.__sm64Pose(0).id), id)
      await expectPlayer(host, 1, id, 0)
    }
    console.log('Both clients saw one transformation per held down special, in both directions.')
  }
  const start = await host.evaluate(() => window.__sm64Pose(1).x)
  await Promise.all(
    [host, guest].map((p) =>
      p.waitForFunction(
        (idle) => window.__sm64Pose(0)?.pose === idle && window.__sm64Pose(1)?.pose === idle,
        POSE.idle,
      ),
    ),
  )
  await guest.keyboard.down('d')
  await guest.waitForFunction(
    (poses) => poses.includes(window.probe.players[0]?.pose) && Math.abs(window.__sm64Pose(0)?.vx) > 5,
    [POSE.walk, POSE.dash, POSE.run],
  )
  await guest.waitForFunction(
    (tick) => window.probe.tick >= tick + 7,
    await guest.evaluate(() => window.probe.tick),
  )
  await guest.keyboard.up('d')
  await host.waitForFunction((start) => Math.abs(window.__sm64Pose(1)?.x - start) > 50, start)
  await quit(guest)
  if (crowded) await host.waitForFunction(() => window.__sm64Crowd()?.players.length === 31)
  await quit(host)
  assert.deepEqual(errors, [])
  console.log('Movement, F6 swap, synchronized hats, exit and local-only requests passed.')
} finally {
  await browser.close()
  server.close()
}
