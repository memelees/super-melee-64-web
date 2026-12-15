// Both import paths build the same in-memory overlay. Only the patch
// instructions ever leave the static site, and disc bytes stay local.
import { costumeFiles } from './costumes.js'
const fighters = ['Wf', 'Dd', 'Lz', 'Lc', 'Sn', 'De', 'Ts']
const replacement = ['MnSlChr.usd', 'IfAll.usd', 'PlCo.dat']
const stockColors = new Set(costumeFiles(false))
export const overlayNames = [
  ...replacement,
  'MxDt.dat',
  ...fighters.map((id) => 'Ef' + id + 'Data.dat'),
  ...fighters.flatMap((id) => ['', 'Nr', 'AJ'].map((suffix) => 'Pl' + id + suffix + '.dat')),
  ...costumeFiles(true).filter((name) => !stockColors.has(name)),
  // The same release windows contain the partners, transformations
  // and copied bodies paired with Akaneia's additional colors.
  'PlNnGr.dat',
  'PlNnBu.dat',
  'PlSkBk.dat',
  'PlSkYe.dat',
  ...['La', 'Br'].flatMap((c) => ['Dk', 'Fc', 'Gw', 'Mt', 'Pr'].map((f) => 'PlKb' + c + 'Cp' + f + '.dat')),
]
export const overlayLength = 62863780
export const overlaySHA256 = 'd5dc22a8731140ecdf4eb078a4e797694b03e59a76fb4b8a29bab2088fc69e85'
const retailTableSHA256 = 'ef099ee0edf64189544d36fe8e4be2293282d595eef27715df8aacb95fc6d4d7'

export async function checksum(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
}

// Repoint a copy of the retail file table. Keep the body of the original
// file as a Blob slice, so we only allocate the new local data and index.
function overlay(file, header, table, data) {
  const oldCount = table.getUint32(8)
  const extra = overlayNames.slice(replacement.length)
  const strings = new TextEncoder().encode(extra.join('\0') + '\0')
  const oldStrings = table.byteLength - 12 * oldCount
  const count = oldCount + extra.length
  const next = new Uint8Array(12 * count + oldStrings + strings.length)
  const view = new DataView(next.buffer)
  next.set(new Uint8Array(table.buffer, 0, 12 * oldCount))
  next.set(new Uint8Array(table.buffer, 12 * oldCount), 12 * count)
  next.set(strings, 12 * count + oldStrings)
  view.setUint32(8, count)

  const sizes = new DataView(data)
  let offset = file.size + next.length + overlayNames.length * 4
  const point = (entry, i) => {
    const size = sizes.getUint32(i * 4)
    view.setUint32(entry + 4, offset)
    view.setUint32(entry + 8, size)
    offset += size
  }

  const decoder = new TextDecoder()
  const entries = new Map()
  for (let p = 12; p < 12 * oldCount; p += 12) {
    if (next[p]) continue
    const start = 12 * count + view.getUint32(p)
    const name = decoder.decode(next.subarray(start, next.indexOf(0, start)))
    if (replacement.includes(name)) entries.set(name, p)
  }
  if (entries.size !== replacement.length) return file
  replacement.forEach((name, i) => point(entries.get(name), i))
  let name = oldStrings
  for (const [i, path] of extra.entries()) {
    const p = 12 * (oldCount + i)
    view.setUint32(p, name)
    point(p, i + replacement.length)
    name += path.length + 1
  }
  if (offset !== file.size + next.length + data.byteLength) return file
  header.setUint32(0x424, file.size)
  header.setUint32(0x428, next.length)
  return new Blob([header, file.slice(header.byteLength), next, data])
}

// Emit a table of big-endian lengths followed by the corresponding archives.
export async function packOverlay(read) {
  const data = new Uint8Array(overlayLength)
  const sizes = new DataView(data.buffer)
  let offset = overlayNames.length * 4
  for (const [i, name] of overlayNames.entries()) {
    const bytes = await read(name, false)
    sizes.setUint32(i * 4, bytes.length)
    data.set(bytes, offset)
    offset += bytes.length
  }
  if (offset !== data.length) throw Error('Incomplete Akaneia roster.')
  return data.buffer
}

async function fromLauncher() {
  const response = await fetch('/local-akaneia', {
    mode: 'same-origin',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'X-Arena-Local': '1' },
    signal: AbortSignal.timeout(8000),
  })
  if (response.status !== 200 || Number(response.headers.get('Content-Length')) !== overlayLength) return null
  return response.arrayBuffer()
}

function inBrowser(file, report) {
  const worker = new Worker(new URL('./patch-worker.js', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    worker.onerror = worker.onmessageerror = () => reject(Error('Unable to start the patcher.'))
    worker.onmessage = ({ data }) => {
      if (data.error) reject(Error(data.error))
      else if (data.bytes) resolve(data.bytes)
      else report(data.label)
    }
    worker.postMessage(file)
  }).finally(() => worker.terminate())
}

export async function autoAkaneia(file, report) {
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(globalThis.location?.hostname)
  if (!report && !loopback) return file
  if (!globalThis.crypto?.subtle || file.size !== 1459978240) return file
  const header = new DataView(await file.slice(0, 0x440).arrayBuffer())
  if (
    new TextDecoder().decode(new Uint8Array(header.buffer, 0, 6)) !== 'GALE01' ||
    header.getUint8(7) !== 2 ||
    header.getUint32(28) !== 0xc2339f3d ||
    header.getUint32(0x424) !== 4550144 ||
    header.getUint32(0x428) !== 29993
  )
    return file
  const at = header.getUint32(0x424)
  const table = new DataView(await file.slice(at, at + header.getUint32(0x428)).arrayBuffer())
  if ((await checksum(table)) !== retailTableSHA256) return file
  try {
    const bytes = report ? await inBrowser(file, report) : await fromLauncher()
    if (bytes?.byteLength !== overlayLength || (await checksum(bytes)) !== overlaySHA256) return file
    return overlay(file, header, table, bytes)
  } catch (error) {
    if (report) console.warn('Using retail fighters.', error.message)
    return file
  }
}
