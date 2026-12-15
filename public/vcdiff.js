// The pinned release uses the RFC 3284 default table, independent source
// windows and xdelta's Adler-32 extension. Reject all other encodings.
function check(ok) {
  if (!ok) throw Error('Invalid Akaneia delta or incompatible Melee disc.')
}

class Cursor {
  constructor(bytes) {
    this.bytes = bytes
    this.pos = 0
  }
  get done() {
    return this.pos === this.bytes.length
  }
  byte() {
    check(!this.done)
    return this.bytes[this.pos++]
  }
  integer() {
    let n = 0,
      b
    do {
      b = this.byte()
      n = n * 128 + (b & 127)
      check(Number.isSafeInteger(n))
    } while (b & 128)
    return n
  }
  take(length) {
    const start = this.pos
    this.pos += length
    check(this.pos <= this.bytes.length)
    return this.bytes.subarray(start, this.pos)
  }
}

export function* windows(bytes) {
  const input = new Cursor(bytes)
  for (const expected of [0xd6, 0xc3, 0xc4, 0]) check(input.byte() === expected)
  const flags = input.byte()
  check(flags === 0 || flags === 4)
  if (flags === 4) input.take(input.integer()) // discard application-specific paths
  while (!input.done) {
    const start = input.pos
    const mode = input.byte()
    check(mode === 5 || mode === 4)
    const size = mode & 1 ? input.integer() : 0
    const base = mode & 1 ? input.integer() : 0
    const body = new Cursor(input.take(input.integer()))
    const length = body.integer()
    check(length > 0 && length <= 8388608 && body.byte() === 0)
    const sizes = [body.integer(), body.integer(), body.integer()]
    const adler = body.byte() * 16777216 + body.byte() * 65536 + body.byte() * 256 + body.byte()
    const sections = sizes.map((n) => body.take(n))
    check(body.done)
    yield { raw: bytes.subarray(start, input.pos), size, base, length, adler, sections }
  }
}

// RFC 3284 §5.6. Single and paired instructions, indexed by opcode.
const codes = [['run', 0]]
for (let n = 0; n <= 17; n++) codes.push(['add', n])
for (let mode = 0; mode <= 8; mode++) {
  codes.push(['copy', 0, mode])
  for (let n = 4; n <= 18; n++) codes.push(['copy', n, mode])
}
for (let mode = 0; mode <= 8; mode++)
  for (let a = 1; a <= 4; a++) for (let n = 4; n <= (mode < 6 ? 6 : 4); n++) codes.push(['both', n, mode, a])
for (let mode = 0; mode <= 8; mode++) codes.push(['last', 4, mode])

function walk(win, out, offset, sourceCopy) {
  const [data, instructions, addresses] = win.sections.map((bytes) => new Cursor(bytes))
  const near = new Uint32Array(4),
    same = new Uint32Array(768)
  let next = 0,
    pos = 0
  function add(n) {
    if (!sourceCopy) out.set(data.take(n), offset + pos)
    pos += n
  }
  function copy(n, mode) {
    let address
    if (mode >= 6) address = same[(mode - 6) * 256 + addresses.byte()]
    else {
      address = addresses.integer()
      if (mode === 1) address = win.size + pos - address
      if (mode >= 2) address += near[mode - 2]
    }
    check(address >= 0 && address < win.size + pos)
    near[next++ % 4] = address
    same[address % 768] = address
    if (address < win.size) {
      check(address + n <= win.size)
      if (sourceCopy) sourceCopy(win.base + address, offset + pos, n)
    } else if (!sourceCopy) {
      // A target COPY can overlap itself, as in repeated patterns.
      const from = offset + address - win.size
      for (let i = 0; i < n; i++) out[offset + pos + i] = out[from + i]
    }
    pos += n
  }
  while (!instructions.done) {
    const [op, fixed, mode, prefix] = codes[instructions.byte()]
    const n = fixed || instructions.integer()
    check(n > 0 && pos + n <= win.length)
    if (op === 'run') {
      if (!sourceCopy) out.fill(data.byte(), offset + pos, offset + pos + n)
      pos += n
    } else if (op === 'add') add(n)
    else {
      if (prefix) add(prefix)
      copy(n, mode)
      if (op === 'last') add(1)
    }
  }
  check(pos === win.length && addresses.done && (sourceCopy || data.done))
}

function adler32(bytes) {
  let a = 1,
    b = 0
  for (let i = 0; i < bytes.length;) {
    const end = Math.min(i + 5552, bytes.length)
    for (; i < end; i++) {
      a += bytes[i]
      b += a
    }
    a %= 65521
    b %= 65521
  }
  return b * 65536 + a
}

// The source spans can cover nearly the whole disc. First gather the actual
// COPY ranges into bounded read batches. Apply literals and target copies
// only once those positions are populated. No whole-ISO allocation.
export async function decodeDelta(file, delta, expectedLength, progress = () => {}) {
  const output = new Uint8Array(expectedLength)
  const parts = [...windows(delta)]
  const batches = new Map()
  const block = 128 * 1024
  function sourceCopy(from, to, count) {
    check(from + count <= file.size)
    while (count) {
      const key = Math.floor(from / block)
      const length = Math.min((key + 1) * block - from, count)
      if (!batches.has(key)) batches.set(key, { start: from, end: from, copies: [] })
      const batch = batches.get(key)
      batch.start = Math.min(batch.start, from)
      batch.end = Math.max(batch.end, from + length)
      batch.copies.push(from, to, length)
      from += length
      to += length
      count -= length
    }
  }
  let offset = 0
  for (const part of parts) {
    check(offset + part.length <= expectedLength)
    walk(part, output, offset, sourceCopy)
    offset += part.length
  }
  check(offset === expectedLength)
  const reads = [...batches.values()].sort((a, b) => a.start - b.start)
  async function load({ start, end, copies }) {
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer())
    check(bytes.length === end - start)
    for (let i = 0; i < copies.length; i += 3) {
      const src = copies[i] - start,
        dst = copies[i + 1],
        n = copies[i + 2]
      output.set(bytes.subarray(src, src + n), dst)
    }
    copies.length = 0
  }
  for (let i = 0; i < reads.length; i += 12) {
    await Promise.all(reads.slice(i, i + 12).map(load))
    progress(Math.min(1, (i + 12) / reads.length))
  }
  offset = 0
  for (const part of parts) {
    walk(part, output, offset)
    check(adler32(output.subarray(offset, offset + part.length)) === part.adler)
    offset += part.length
  }
  return output
}
