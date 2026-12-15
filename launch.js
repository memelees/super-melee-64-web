import { localServer } from './server.js'
import { networkInterfaces } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

let wifi = process.argv.includes('--lan')
const local = Object.entries(networkInterfaces())
  .filter(([name]) => /^en[0-9]+$/.test(name))
  .flatMap(([, addresses]) => addresses)
  .find(
    (a) =>
      a.family === 'IPv4' &&
      !a.internal &&
      /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.address),
  )
if (wifi && !local) {
  console.error('Connect to a private Wi-Fi or Ethernet network, then reopen this launcher.')
  process.exit(1)
}
let host = wifi ? local.address : '127.0.0.1'
let port = Number(process.env.PORT || (wifi ? 8641 : 8640))
let url = 'http://' + host + ':' + port + '/'
async function running() {
  try {
    const res = await fetch(url + 'health', { signal: AbortSignal.timeout(800) })
    const data = await res.json()
    return data.ok && data.modes?.royale != null && data.modes?.brawl != null
  } catch {
    return false
  }
}
let server
async function start() {
  if (await running()) return
  server = await localServer({ adventure: true })
  try {
    server.listen(port, host)
    await once(server, 'listening')
  } catch (e) {
    console.error('Could not start Super Melee 64 on ' + url + ' (' + e.code + ').')
    process.exit(1)
  }
}
await start()
if (wifi && !(await running())) {
  console.error(
    'This Mac could not reach the game through its network address.\nWi-Fi hosting is unavailable. Check local network policy or use a hosted server.\nOpening a local game instead.',
  )
  server?.close()
  server = null
  wifi = false
  host = '127.0.0.1'
  port = 8640
  url = 'http://' + host + ':' + port + '/'
  await start()
  url += '?localOnly=1'
}
console.log('\nSuper Melee 64 · Multiplayer\n')
console.log(
  wifi ? 'Share this address with friends on the same network.' : 'Open this address on this Mac.',
)
console.log(url + '\n')
if (server) console.log('Keep this window open while playing. Press Control+C to stop the server.')
if (!process.argv.includes('--no-open'))
  spawn('/usr/bin/open', [url], { stdio: 'ignore', detached: true }).unref()
