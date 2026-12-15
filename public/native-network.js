import { writeItems, receiveItems } from './items.js'
import { writeCompanion, receiveCompanion } from './companion.js'
// Online play follows Super Melee 64's owner model. Each recipient checks
// incoming attacks on its own native hurt volumes. A confirmed capture lets
// the catcher run a real pair of fighters until the release or escape frame.
import { POSE as P } from './moves.js'

export const packetSize = 1280
const first = 384,
  stride = 52,
  capacity = 16
const REQUEST = 1,
  MASH = 2,
  PAIR = 3
const coords = ['ax', 'ay', 'az', 'bx', 'by', 'bz', 'radius', 'damage']
const words = ['source', 'angle', 'growth', 'fixed', 'base']
const fields = ['element', 'flags', 'owner', 'index', 'rehit', 'severity', 'sound']
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const bounded = (n, limit) => Number.isFinite(n) && Math.abs(n) <= limit
const active = (a) => a?.character !== undefined

export function extend(bytes, m, hits, previous, pair) {
  if (!m.nativeScene || !m.active) return
  const v = new DataView(bytes.buffer, bytes.byteOffset, packetSize)
  const put = (i, n) => v.setFloat32(i, n, true)
  writeCompanion(v, 1216, m)
  bytes[256] = 3
  bytes[257] = m.nativeCharacter
  bytes[258] = m.nativeKind
  bytes[259] = +m.grounded
  v.setUint16(260, m.motion, true)
  v.setUint16(262, m.nativePad, true)
  put(264, m.nativeX)
  put(268, m.nativeY)
  bytes[279] = m.capFlags || 0
  put(280, m.percent)
  put(284, m.frame)
  // Reserve the first 256 bytes for the existing pose, cosmetics, effects
  // and receipts. No model, executable or native memory is transmitted.
  if (pair) {
    bytes[274] = pair.role
    bytes[275] = pair.peer.id
    v.setUint16(276, pair.source, true)
    bytes[278] = pair.sub
    if (pair.state) for (let i = 0; i < 24; i++) put(288 + i * 4, pair.state[i])
  }
  const current = hits.slice(0, capacity)
  const extra = previous
    .filter((h) => h.flags & 16 || hits.some((s) => s.source === h.source && s.flags & 1))
    .slice(0, capacity - current.length)
  bytes[273] = extra.length
  for (const h of current.concat(extra)) {
    let pos = first + stride * bytes[272]++
    for (const key of coords) {
      put(pos, h[key])
      pos += 4
    }
    for (const key of words) {
      v.setUint16(pos, h[key], true)
      pos += 2
    }
    for (const key of fields) bytes[pos++] = h[key] || 0
  }
  writeItems(v, m, bytes[272])
}

export function readExtension(b, a, prior) {
  if (b.length !== packetSize || b[256] !== 3) return false
  const v = new DataView(b.buffer, b.byteOffset, packetSize)
  const f = (i) => v.getFloat32(i, true),
    u = (i) => v.getUint16(i, true)
  if (
    (b[257] > 25 && (b[257] < 34 || b[257] > 40)) ||
    b[258] >= 40 ||
    b[259] > 1 ||
    u(260) > 1023 ||
    !bounded(f(264), 1.01) ||
    !bounded(f(268), 1.01) ||
    b[272] > capacity ||
    b[273] > b[272] ||
    b[274] > PAIR ||
    b[275] >= 16 ||
    b[278] > 1 ||
    !bounded(f(280), 999) ||
    f(280) < 0 ||
    !bounded(f(284), 16000) ||
    f(284) < 0
  )
    return false
  const recover = prior !== undefined && ((a.seq - prior) & 65535) > 1
  const hits = []
  for (let i = 0; i < b[272] - (recover ? 0 : b[273]); i++) {
    let pos = first + stride * i
    const h = {}
    for (const key of coords) {
      h[key] = f(pos)
      pos += 4
    }
    for (const key of words) {
      h[key] = u(pos)
      pos += 2
    }
    for (const key of fields) h[key] = b[pos++]
    const range = h.flags & 1 ? 6000 : 550
    if (
      !coords.every((k) => bounded(h[k], 32768)) ||
      h.radius <= 0 ||
      h.radius > 360 ||
      h.damage < 0 ||
      h.damage > 127 ||
      h.flags > 63 ||
      h.owner > 1 ||
      h.index > 3 ||
      h.angle > 367 ||
      h.growth > 1000 ||
      h.fixed > 1000 ||
      h.base > 1000 ||
      !h.source ||
      h.element > 31 ||
      h.severity > 2 ||
      h.sound > 13 ||
      Math.hypot(h.ax - a.x, h.ay - a.y, h.az - a.z) > range ||
      Math.hypot(h.bx - a.x, h.by - a.y, h.bz - a.z) > range ||
      Math.hypot(h.ax - h.bx, h.ay - h.by, h.az - h.bz) > 700
    )
      continue
    hits.push(h)
  }
  const state = b[274] === PAIR ? Array.from({ length: 24 }, (_, i) => f(288 + i * 4)) : null
  if (
    state &&
    (!state.every((x) => bounded(x, 20000)) || !Number.isInteger(state[0]) || state[0] < 1 || state[0] > 4)
  )
    return false
  Object.assign(a, {
    character: b[257],
    kind: b[258],
    grounded: b[259],
    motion: u(260),
    buttons: u(262),
    sx: f(264),
    sy: f(268),
    percent: f(280),
    frame: f(284),
    hits,
    capFlags: b[279] & 15,
    link: b[274],
    target: b[275],
    serial: u(276),
    sub: b[278],
    state,
  })
  receiveCompanion(v, 1216, a)
  receiveItems(v, a, b[272])
  return true
}

export function nativeNetwork() {
  const live = new Map(),
    sent = new Map(),
    complete = new Map()
  let game,
    pair,
    last,
    tick = 0
  // Never retain a view across calls to the growing WebAssembly heap.
  const buffer = () => {
    const i = game._battleNet() >>> 2
    return game.HEAPF32.subarray(i, i + 320)
  }
  const call = (op, p, id = 0, n = 0) => game._battleSync(op, p.slot, id, n)
  function finish() {
    if (!pair) return
    if (!pair.ended) call(8, pair.peer, pair.id, +(pair.role === MASH))
    complete.set(pair.id, tick)
    pair = null
  }
  function drop(peer) {
    if (pair?.peer === peer) finish()
    call(2, peer)
    live.delete(peer.slot)
  }
  function step(m, peers, hits, local, now, receipts) {
    tick = now
    if (game !== m.nativeScene || last !== m || m.nativeReset) {
      if (game === m.nativeScene) {
        finish()
        for (const { peer } of live.values()) drop(peer)
      }
      pair = null
      sent.clear()
      complete.clear()
      live.clear()
      game = m.nativeScene
      last = m
    }
    m.nativeReset = false
    m.nativeHeld = false
    m.nativePair = 0
    for (const [slot, { peer, epoch }] of live)
      if (peers.get(slot) !== peer || epoch !== peer.epoch || !active(peer.state)) drop(peer)
    for (const [key, at] of complete) if (tick - at > 180) complete.delete(key)
    for (const [key, r] of sent) if (tick - r.at > 22) sent.delete(key)
    if (
      pair &&
      (tick - pair.at > (pair.ended ? 5 : pair.role === REQUEST ? 22 : 24) || !peers.has(pair.peer.slot))
    )
      finish()
    for (const peer of peers.values()) {
      const a = peer.state
      if (!active(a)) continue
      const dx = (a.x - m.x) * 0.1,
        dy = (a.y - m.y) * 0.1,
        dz = (a.z - m.z) * 0.1
      buffer().set([
        a.character,
        a.kind,
        a.motion,
        a.frame,
        a.percent,
        a.yaw,
        a.grounded,
        dx,
        dy,
        dz,
        a.capFlags,
        a.shield,
        +!!a.partner,
        a.partner?.dx || 0,
        a.partner?.dy || 0,
        a.partner?.dz || 0,
        a.partner?.yaw || 0,
        +!!a.partner?.grounded,
        a.partner?.percent || 0,
      ])
      if (call(1, peer) !== 0) {
        peer.pending.length = 0
        continue
      }
      live.set(peer.slot, { peer, epoch: peer.epoch })
      const grant = a.target === local && a.serial && a.link
      if (grant === REQUEST) {
        const id = (peer.id + 1) * 65536 + a.serial
        const record = sent.get(a.serial)
        if (pair?.role === REQUEST && pair.peer === peer && local < peer.id) finish()
        if (
          !pair &&
          !complete.has(id) &&
          record &&
          record.flags & 16 &&
          record.sub === a.sub &&
          tick - record.at <= 22 &&
          near(m, a) < 700 &&
          call(4, peer, id, a.sub) === 0
        )
          pair = { peer, source: a.serial, id, role: PAIR, sub: a.sub, at: tick }
      }
      if (pair?.peer === peer && a.serial === pair.source && !pair.ended) {
        if (grant === MASH && pair.role === PAIR) {
          buffer().set([a.sx, a.sy])
          call(5, peer, pair.id, a.buttons)
          pair.at = tick
        }
        if (
          grant === PAIR &&
          pair.role !== PAIR &&
          a.state &&
          a.state[1] === m.nativeKind &&
          near(m, a) < 1200
        ) {
          const s = [...a.state]
          s[6] += dx
          s[7] += dy
          s[8] += dz
          if (callPresent(peer, s, pair.id)) {
            pair.at = tick
            pair.role = MASH
            m.percent = s[4]
            m.x += 10 * s[6]
            m.y += 10 * s[7]
            m.z += 10 * s[8]
            m.vx = m.vy = m.vz = 0
            m.nativeHeld = true
            if (s[0] !== 1) finish()
          }
        }
      }
      for (const state of peer.pending) {
        for (const r of state.receipts) {
          const record = sent.get(r.source)
          if (r.peer !== local || !record || record.used || !record.path.some((o) => near(o, a) < 460))
            continue
          record.used = true
          m.connected = r.source
          if (record.flags & 1) m.consumed.push(r.source)
        }
        if (!state.hits.length || (m.nativeHeld && pair?.peer === peer)) continue
        const input = buffer()
        let n = 0
        for (const h of state.hits) {
          input.set(
            [
              (h.ax - m.x) * 0.1,
              (h.ay - m.y) * 0.1,
              (h.az - m.z) * 0.1,
              (h.bx - m.x) * 0.1,
              (h.by - m.y) * 0.1,
              (h.bz - m.z) * 0.1,
              h.radius * 0.1,
              h.damage,
              h.angle,
              h.growth,
              h.fixed,
              h.base,
              h.element,
              h.flags,
              h.owner,
              h.index,
              h.source,
              h.rehit,
              h.severity,
              h.sound,
            ],
            20 * n++,
          )
        }
        if (call(3, peer, 0, n) < 0) continue
        const [hit, grab, sub, percent, shield] = buffer()
        if (hit) {
          m.percent = percent
          m.sparks.push({
            x: m.x,
            y: m.y + 85,
            z: m.z,
            radius: 55,
            kind: shield ? 'reflect' : 'spark',
            life: 5,
          })
          receipts.unshift({ peer: peer.id, kind: shield ? 2 : 1, source: hit, tick })
          receipts.length = Math.min(receipts.length, 2)
        }
        if (grab && !pair && near(m, a) < 700) {
          const id = (local + 1) * 65536 + grab
          if (!complete.has(id)) pair = { peer, source: grab, id, role: REQUEST, sub, at: tick }
        }
      }
      peer.pending.length = 0
    }
    if (pair?.role === PAIR && !pair.ended) {
      const phase = call(6, pair.peer, pair.id)
      if (phase < 1) finish()
      else {
        pair.state = buffer().slice(0, 24)
        if (phase !== 1) {
          call(8, pair.peer, pair.id, 0)
          pair.ended = true
          pair.at = tick
        }
      }
    }
    if (pair) {
      m.nativePair = pair.role
      if (pair.role === MASH) m.pose = P.held
      if (pair.role === PAIR && !pair.ended) {
        if (m.motion === 217) m.pose = P.pummel
        else if (m.motion >= 219 && m.motion <= 222) m.pose = P.throw
        else if (m.motion <= 218) m.pose = P.hold
      }
    }
    for (const h of hits) {
      let record = sent.get(h.source)
      if (!record) sent.set(h.source, (record = { path: [], flags: h.flags, sub: h.owner }))
      record.at = tick
      record.path = record.path.filter((x) => tick - x.tick <= 18)
      record.path.push({ x: h.bx, y: h.by, z: h.bz, tick })
    }
    return pair
  }
  function callPresent(peer, state, id) {
    buffer().set(state)
    return call(7, peer, id) === 0
  }
  function stop() {
    if (game?.networkFailed) {
      pair = null
      live.clear()
    } else {
      finish()
      for (const { peer } of live.values()) drop(peer)
    }
    last = undefined
    game = undefined
  }
  return { step, stop }
}
