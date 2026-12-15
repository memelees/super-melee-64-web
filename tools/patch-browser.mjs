// Run after npm run build. The local server deliberately has no game files.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'

const { SM64_ROM, MELEE_ISO, AKANEIA_ISO } = process.env
assert(SM64_ROM && MELEE_ISO, 'Set SM64_ROM and MELEE_ISO to local files')
const dist = new URL('../dist/', import.meta.url)
const mount = '/test-site/'
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}
let scenario, downloads
const server = createServer(async (req, res) => {
  const path = new URL(req.url, base).pathname
  const file = path.slice(mount.length) || 'index.html'
  if (!path.startsWith(mount) || !/^[\w./-]+$/.test(file) || file.startsWith('/') || file.includes('..')) {
    return res.writeHead(404).end()
  }
  const patch = file.endsWith('.vcdiff')
  if (patch) {
    downloads++
    if (scenario === 'missing') return res.writeHead(404).end()
  }
  try {
    const body = await readFile(new URL(file, dist))
    if (patch && scenario === 'tampered') body[body.length - 1] ^= 1
    res
      .writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
      })
      .end(body)
  } catch {
    res.writeHead(404).end()
  }
})
const chrome = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + mount

async function check(name, iso, count, expected) {
  scenario = name
  downloads = 0
  const errors = []
  const context = await chrome.newContext({ serviceWorkers: 'block', viewport: { width: 1380, height: 810 } })
  await context.route('**/*', (route) => {
    const r = route.request()
    if (r.method() === 'GET' && r.url().startsWith(base) && r.postDataBuffer() === null)
      return route.continue()
    errors.push(r.method() + ' ' + r.url().slice(0, 100))
    return route.abort()
  })
  await context.routeWebSocket('**/*', (ws) => {
    errors.push('Unexpected socket on the import screen')
    return ws.close()
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(90000)
  async function roster() {
    await page.locator('#selection:visible, #error:visible').first().waitFor()
    assert.deepEqual(errors, [], name)
    assert(await page.locator('#selection').isVisible(), await page.textContent('#error'))
    assert.equal(await page.locator('#roster [data-fighter]').count(), count, name)
    await page.locator('[data-fighter="Gw"]').click()
    assert.equal(await page.locator('#costumes button').count(), 4)
    await page.locator('#costumes [data-costume="2"]').click()
    assert.match(await page.textContent('#fighterName'), /Game & Watch/)
    assert.equal(await page.textContent('#costumeName'), 'Blue')
    const warning = page.locator('#patchWarning')
    assert.equal(await warning.isVisible(), count === 25, name)
    if (count === 25) {
      assert((await warning.innerText()).trim(), 'Empty patch warning')
      assert.equal(await page.locator('[data-fighter="Sn"]').count(), 0)
    } else {
      const sonic = page.locator('[data-fighter="Sn"]')
      await sonic.click()
      assert.equal(await sonic.getAttribute('aria-pressed'), 'true')
      assert.match(await page.textContent('#fighterName'), /Sonic/i)
      const costume = page.locator('#costumes [data-costume="1"]')
      await costume.click()
      assert.equal(await costume.getAttribute('aria-pressed'), 'true')
      assert.equal(await page.textContent('#costumeName'), await costume.getAttribute('title'))
    }
    assert.equal(downloads, expected, name + ' patch requests')
  }
  try {
    await page.goto(base)
    assert.equal(await page.locator('html').getAttribute('data-host'), 'pages')
    await page.locator('#browse:enabled').waitFor()
    await page.locator('#files').setInputFiles([SM64_ROM, iso])
    await roster()
    if (name === 'retail') {
      await page.check('#remember')
      await page.locator('#remember:enabled').waitFor()
      assert(await page.isChecked('#remember'), 'Save failed. ' + (await page.textContent('#toast')))
      await page.reload()
      await roster()
      assert(await page.isChecked('#remember'), 'Saved files were not restored')
    }
  } finally {
    await context.close()
  }
  assert.deepEqual(errors, [], name)
  assert.equal(downloads, expected, name + ' total patch requests')
  console.log(name, count, 'fighters,', downloads, 'patch requests')
}
try {
  await check('retail', MELEE_ISO, 32, 1)
  await check('missing', MELEE_ISO, 25, 1)
  await check('tampered', MELEE_ISO, 25, 1)
  if (AKANEIA_ISO) await check('prepatched', AKANEIA_ISO, 32, 0)
} finally {
  await chrome.close()
  server.close()
}
