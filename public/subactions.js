// Commands in the local fighter archive. Timing is in 60 Hz simulation ticks.
// Interpret only scalar combat data. Never execute disc code or follow a
// branch outside this archive. Loops, call depth and total work are bounded.
const sizes = [
  5, 5, 1, 1, 1, 1, 1, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 1, 1, 1, 7, 4, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 3, 3, 2, 1, 4,
]
const limit = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export function fightingData(bytes) {
  const h = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const n = h.getUint32(4)
  if (n + 40 > bytes.length) throw Error('Incomplete fighter archive')
  const v = new DataView(bytes.buffer, bytes.byteOffset + 32, n)
  const u = (p) => v.getUint32(p)
  const root = h.getUint32(32 + n + 4 * h.getUint32(8)),
    table = u(root + 12),
    at = u(root),
    ext = u(root + 4)
  const stat = (offset, lo = 0, hi = 20) => {
    const f = v.getFloat32(at + offset)
    if (!Number.isFinite(f)) throw Error('Invalid Melee movement attribute')
    return limit(f, lo, hi)
  }
  const attributes = {
    walkAccel: stat(0),
    walkBase: stat(4),
    walk: stat(8),
    friction: stat(24),
    dash: stat(28),
    dashAccel: stat(32),
    dashBase: stat(36),
    run: stat(40),
    squat: stat(56, 1, 15),
    jumpH: stat(60),
    jump: stat(64),
    carry: stat(68),
    jumpMax: stat(72),
    hop: stat(76),
    double: stat(80),
    doubleH: stat(84),
    jumps: limit(u(at + 88), 1, 8),
    gravity: stat(92, 0.01, 1),
    terminal: stat(96),
    drift: stat(100),
    driftBase: stat(104),
    air: stat(108),
    drag: stat(112),
    fast: stat(116),
    weight: stat(136, 20, 300),
    scale: stat(140, 0.2, 4),
    shield: stat(144),
    land: stat(228, 0, 80),
    landing: [232, 236, 240, 244, 248].map((p) => stat(p, 0, 80)),
    wallX: stat(260),
    wallY: stat(264),
  }
  const cache = new Map()
  function script(index) {
    if (!Number.isInteger(index) || index < 0 || index > 1024 || table + 24 * index + 16 > n) return null
    if (cache.has(index)) return cache.get(index)
    const commands = u(table + 24 * index + 12)
    const events = [],
      vars = [],
      releases = [],
      thrown = []
    let cancel,
      combo,
      charge,
      throwFrame,
      turnFrame,
      start = Infinity,
      last = 0,
      generation = 0
    const live = new Map(),
      stack = []
    function retire(key, time) {
      const old = live.get(key)
      if (old) {
        old.end = time
        live.delete(key)
      }
    }
    let pc = commands,
      t = 0
    for (let step = 0; step < 1500 && pc > 0 && pc + 4 <= n && !(pc & 3) && t <= 600; step++) {
      const word = u(pc),
        op = word >>> 26,
        arg = word & 0x3ffffff
      if (!op || op === 8) break
      if (op === 1) t += arg
      if (op === 2) t = Math.max(t, arg)
      if (op === 3 && arg > 0) stack.push({ repeat: arg, at: pc + 4 })
      if (op === 4) {
        const loop = stack.at(-1)
        if (!loop?.repeat) break
        if (--loop.repeat) {
          pc = loop.at
          continue
        }
        stack.pop()
      }
      if (op === 5 || op === 7) {
        if (pc + 8 > n || stack.length >= 12) break
        if (op === 5) stack.push({ at: pc + 8 })
        pc = u(pc + 4)
        continue
      }
      if (op === 6) {
        if (!stack.length) break
        pc = stack.pop().at
        continue
      }
      if (op < 10) {
        pc += 4
        continue
      }
      const size = sizes[op - 10] * 4
      if (!size || pc + size > n || stack.length > 12) break
      const slot = arg >>> 23
      if (op === 11 && slot < 4) {
        const kb = u(pc + 12),
          hit = u(pc + 16),
          group = (word >>> 20) & 7
        // Replacing a capsule in the same group changes its damage or
        // reach without granting another hit. Clearing the group rearms it.
        let phase
        for (const event of live.values()) if (event.group === group) phase = event.phase
        retire(slot, t)
        const event = {
          start: t,
          end: 601,
          slot,
          group,
          phase: phase ?? ++generation,
          bone: (word >>> 11) & 255,
          common: !!(word & 1024),
          damage: word & 1023,
          radius: v.getUint16(pc + 4) / 256,
          x: v.getInt16(pc + 6) / 256,
          y: v.getInt16(pc + 8) / 256,
          z: v.getInt16(pc + 10) / 256,
          angle: kb >>> 23,
          growth: (kb >>> 14) & 511,
          fixed: (kb >>> 5) & 511,
          base: hit >>> 23,
          element: (hit >>> 18) & 31,
          ground: !!(hit & 2),
          air: !!(hit & 1),
          grabbed: !!(word & 0x80000),
          ignoreScale: !!(kb & 4),
        }
        live.set(slot, event)
        events.push(event)
        start = Math.min(start, t)
      }
      if ((op === 12 || op === 13) && live.has(slot)) {
        const event = { ...live.get(slot), start: t }
        retire(slot, t)
        if (op === 12) event.damage = arg & 0x7fffff
        else event.radius = (arg & 0x7fffff) / 256
        live.set(slot, event)
        events.push(event)
      }
      if (op === 15) retire(arg, t)
      if (op === 16) {
        for (const k of live.keys()) retire(k, t)
      }
      if (op === 19) vars.push({ frame: t, slot: arg >>> 24, value: arg & 0xffffff })
      if (op === 20) {
        if (arg === 0) throwFrame ??= t
        if (arg === 1) turnFrame ??= t
      }
      if (op === 23) cancel ??= t
      if (op === 24 || op === 21 || op === 22) releases.push(t)
      if (op === 29) combo ??= t
      if (op === 34 && slot < 4) {
        const kb = u(pc + 4),
          hit = u(pc + 8)
        thrown[slot] = {
          damage: arg & 0x7fffff,
          angle: kb >>> 23,
          growth: (kb >>> 14) & 511,
          fixed: (kb >>> 5) & 511,
          base: hit >>> 23,
          element: (hit >>> 19) & 15,
        }
      }
      if (op === 56) charge = { frame: t, frames: arg >>> 16, rate: (word & 65535) / 256 }
      pc += size
    }
    for (const e of events) last = Math.max(last, e.end)
    const out = { events, vars, releases, thrown, throwFrame, turnFrame, cancel, charge, combo, start, last }
    cache.set(index, out)
    return out
  }
  return {
    attributes,
    script,
    extra: (offset, defaultValue) => {
      if (!ext || offset < 0 || ext + offset + 4 > n) return defaultValue
      const value = v.getFloat32(ext + offset)
      return Number.isFinite(value) && Math.abs(value) < 1e4 ? value : defaultValue
    },
  }
}
