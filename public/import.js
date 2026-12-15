// Local file reads only. Never materialise the 1.36 GiB disc in memory.
import { costumes } from './costumes.js'
const dec = new TextDecoder()
const check = (ok, message) => {
  if (!ok) throw Error(message)
}
export async function readCartridge(file) {
  const bad = 'Choose an 8 MB Super Mario 64 US cartridge image (.z64, .n64 or .v64).'
  check(file.size === 0x800000, bad)
  const a = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(a.buffer)
  const swap = { 0x80371240: 0, 0x37804012: 1, 0x40123780: 3 }[view.getUint32(0)]
  check(swap !== undefined, bad)
  if (swap)
    for (let i = 0; i < a.length; i++)
      if ((i ^ swap) > i) {
        const b = a[i]
        a[i] = a[i ^ swap]
        a[i ^ swap] = b
      }
  check(
    dec.decode(a.subarray(0x3b, 0x3f)) === 'NSME' &&
      a[63] === 0 &&
      view.getUint32(16) === 0x635a2bff &&
      view.getUint32(20) === 0x8b022326,
    bad,
  )
  if (globalThis.crypto?.subtle) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    check(hash === '17ce077343c6133f8c9f2d6d6d9a4ab62c8cd2aa57c40aea1f490b4c8bb21d91', bad)
  }
  return a
}
export async function readDisc(file) {
  const bad = 'Choose a raw US Melee Rev 2 disc (.iso or .gcm). Unzip or convert compressed images first.'
  check(file.size >= 0x440, bad)
  const h = new DataView(await file.slice(0, 0x440).arrayBuffer())
  check(
    dec.decode(new Uint8Array(h.buffer, 0, 6)) === 'GALE01' &&
      h.getUint8(7) === 2 &&
      h.getUint32(28) === 0xc2339f3d,
    bad,
  )
  const at = h.getUint32(0x424),
    size = h.getUint32(0x428)
  check(size >= 12 && size <= 1024 * 1024 && at + size <= file.size, bad)
  const fst = new DataView(await file.slice(at, at + size).arrayBuffer())
  const names = new Uint8Array(fst.buffer),
    n = fst.getUint32(8),
    entries = new Map(),
    cache = new Map()
  check(n > 0 && n * 12 < size, bad)
  for (let i = 1; i < n; i++) {
    const p = i * 12
    if (fst.getUint8(p)) continue
    const start = n * 12 + fst.getUint32(p)
    check(start < size, bad)
    let end = start
    while (end < size && end < start + 160 && names[end]) end++
    const name = dec.decode(names.subarray(start, end))
    const offset = fst.getUint32(p + 4),
      bytes = fst.getUint32(p + 8)
    // Melee has separate /audio and /audio/us banks with identical basenames.
    if (!entries.has(name)) entries.set(name, { offset, bytes })
    else if (/\.(ssm|sem)$/.test(name)) entries.set('@us/' + name, { offset, bytes })
  }
  check(entries.has('PlFxNr.dat') && entries.has('MnSlChr.usd'), bad)
  const read = async (name, cacheResult = true) => {
    if (cache.has(name)) return cache.get(name)
    const entry = entries.get(name)
    check(
      entry && entry.bytes <= 6000000 && entry.offset + entry.bytes <= file.size,
      'Missing or incomplete ' + name + '. Check your disc image.',
    )
    const data = new Uint8Array(await file.slice(entry.offset, entry.offset + entry.bytes).arrayBuffer())
    if (cacheResult) cache.set(name, data)
    return data
  }
  return {
    read,
    cache,
    directory: { header: new Uint8Array(h.buffer), table: names, entries, size: file.size },
  }
}

// CI8 portraits from the character-select texture animation.
// Adapted from Super Melee 64's build_selection_art.py, GPL-3.0-or-later.
export function portrait(bytes, id, costumeIndex = 0) {
  const d = new DataView(bytes.buffer, bytes.byteOffset + 32, bytes.byteLength - 32)
  const u = (p) => d.getUint32(p),
    h = (p) => d.getUint16(p)
  const slot = {
    Ca: 0,
    Dk: 1,
    Fx: 2,
    Gw: 3,
    Kb: 4,
    Kp: 5,
    Lk: 6,
    Lg: 7,
    Mr: 8,
    Ms: 9,
    Mt: 10,
    Ns: 11,
    Pe: 12,
    Pk: 13,
    Pp: 14,
    Pr: 15,
    Ss: 16,
    Ys: 17,
    Zd: 18,
    Sk: 19,
    Fc: 20,
    Cl: 21,
    Dr: 22,
    Fe: 23,
    Pc: 24,
    Gn: 25,
    Wf: 26,
    Dd: 27,
    Lz: 28,
    Lc: 29,
    Sn: 30,
    De: 31,
    Ts: 32,
  }[id]
  const akaneia = bytes.length === 2312578
  check(Number.isInteger(slot) && (akaneia || (slot !== 19 && slot < 26)), 'Missing portrait.')
  if (!Number.isInteger(costumeIndex) || !costumes(id, akaneia)[costumeIndex]) costumeIndex = 0
  // Retail omits the transformation slot. Akaneia 1.0.1 groups costumes
  // per fighter, with the per-slot image index in the animation curve.
  let images = 0x3627fc,
    palettes = 0x3629d4,
    index = slot > 19 ? slot - 1 : slot
  if (akaneia) {
    const anim = u(u(0x21ece4 + 12) + 8)
    const curve = u(u(u(anim + 8) + 8) + 16)
    check(h(curve) === 0x811d, 'Unexpected character-select animation.')
    index = d.getUint8(curve + 2 + slot * 2) + costumeIndex
    images = u(anim + 12)
    palettes = u(anim + 16)
  } else if (costumeIndex < 4) {
    index += 25 * costumeIndex
  } else {
    // The last two retail colors are stored in a sparse tail, in disc order.
    const fifth = ['Ca', 'Dk', 'Kb', 'Lk', 'Mr', 'Ss', 'Ys', 'Zd', 'Cl', 'Dr']
    const sixth = ['Ca', 'Kb', 'Ys']
    const late = ['Pe', 'Ms', 'Pr', 'Gn', 'Fe']
    index =
      costumeIndex === 5
        ? 110 + sixth.indexOf(id)
        : late.includes(id)
          ? 113 + late.indexOf(id)
          : 100 + fifth.indexOf(id)
  }
  const im = u(images + index * 4),
    pal = u(palettes + index * 4)
  const w = h(im + 4),
    height = h(im + 6)
  check(w === 136 && height === 188 && u(im + 8) === 9 && u(pal + 4) === 2, 'Unexpected portrait format.')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = height
  const ctx = canvas.getContext('2d'),
    image = ctx.createImageData(w, height)
  const colors = Array.from({ length: 256 }, (_, i) => {
    const c = h(u(pal) + i * 2)
    return c & 32768
      ? [(((c >> 10) & 31) * 255) / 31, (((c >> 5) & 31) * 255) / 31, ((c & 31) * 255) / 31, 255]
      : [((c >> 8) & 15) * 17, ((c >> 4) & 15) * 17, (c & 15) * 17, (((c >> 12) & 7) * 255) / 7]
  })
  let data = u(im)
  for (let by = 0; by < height; by += 4)
    for (let bx = 0; bx < w; bx += 8)
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 8; x++) image.data.set(colors[d.getUint8(data++)], ((by + y) * w + bx + x) * 4)
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

// Optional user-selected offline cache includes just the cartridge and used DATs.
export async function localFiles(action, value) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('arena-files-v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', action === 'get' ? 'readonly' : 'readwrite')
      const store = tx.objectStore('files')
      // A complete roster exceeds Chrome's per-value limit. Keep all writes
      // atomic but store the individual archives as separate, small values.
      let result
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error || Error('Game data was not saved.'))
      if (action === 'get') {
        const index = store.get('local')
        index.onsuccess = () => {
          result = index.result
          if (!result || result.cache) return // includes earlier one-record saves
          const cache = new Map()
          for (const name of result.names) {
            const record = store.get(name)
            record.onsuccess = () => {
              if (!record.result) return tx.abort()
              cache.set(name, record.result)
            }
          }
          result = { rom: result.rom, cache }
        }
      } else if (action === 'delete') store.clear()
      else if (action === 'put') {
        try {
          store.clear()
          store.put({ rom: value.rom, names: [...value.cache.keys()] }, 'local')
          for (const [name, bytes] of value.cache) store.put(bytes, name)
        } catch (error) {
          tx.abort()
          reject(error)
        }
      } else reject(Error('Unknown cache operation.'))
    })
  } finally {
    db.close()
  }
}
