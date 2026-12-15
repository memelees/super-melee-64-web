// The native partner lives in the same match and network slot as Popo.
// Keep position in native units relative to the leader so course origin
// corrections, room transitions and camera motion apply to both together.
const kirby = 4,
  popo = 10,
  dedede = 38,
  watch = 24
const between = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi

function partner(flags, dx, dy, dz, yaw, animation, frame, motion, percent) {
  if (
    !(flags & 1) ||
    flags > 7 ||
    ![dx, dy, dz].every((x) => between(x, -5000, 5000)) ||
    !between(yaw, -3.142, 3.142) ||
    !between(animation, -1, 511) ||
    !between(frame, 0, 16000) ||
    !between(motion, 0, 1023) ||
    !between(percent, 0, 999)
  )
    return
  return {
    dx,
    dy,
    dz,
    yaw,
    animation,
    frame,
    motion,
    percent,
    grounded: !!(flags & 2),
    shield: !!(flags & 4),
  }
}

function spit(serial, age, y, yaw) {
  if (serial && between(age, 0, 17) && between(y, -100, 100) && between(yaw, -3.142, 3.142))
    return { serial, age, y, yaw }
}

export function readCompanion(game, m, slot = 0) {
  m.partner = m.hat = m.spit = m.hiddenParts = undefined
  const kind = m.nativeKind
  if (!game._battleCompanion || (kind !== popo && kind !== kirby && kind !== dedede && kind !== watch)) return
  const ptr = game._battleCompanion(slot)
  if (!ptr || ptr % 4) return
  const data = game.HEAPF32.subarray(ptr >>> 2, (ptr >>> 2) + 16)
  if (kind === watch && data[0] > 0 && data[0] <= 128) m.hiddenParts = Uint16Array.from(data.subarray(1, 9))
  if (kind === popo && data[1])
    m.partner = partner(
      data[1],
      data[2],
      data[3],
      data[4],
      data[5],
      data[6],
      Math.max(0, data[7]),
      data[8],
      data[9],
    )
  if (kind === kirby && data[0]) m.hat = data[0] - 1
  if (kind === dedede) m.spit = spit(data[11], data[12], data[13], data[14])
}

// Native forms are mutually exclusive. Use one fixed 24-byte segment,
// keeping the pose precise and compacting yaw and the damage readout.
export function writeCompanion(view, i, m) {
  for (let j = 0; j < 24; j += 4) view.setUint32(i + j, 0, true)
  const p = m.partner
  if (m.nativeKind === popo && p) {
    for (const n of [p.dx, p.dy, p.dz, p.frame]) {
      view.setFloat32(i, n, true)
      i += 4
    }
    view.setInt16(i, p.animation, true)
    view.setInt16(i + 2, Math.round((p.yaw * 32767) / Math.PI), true)
    view.setUint16(i + 4, Math.round(p.percent * 64), true)
    const flags = 1 + (p.grounded ? 2 : 0) + (p.shield ? 4 : 0)
    view.setUint16(i + 6, p.motion | (flags << 10), true)
  } else if (m.nativeKind === watch && m.hiddenParts?.length === 8) {
    view.setUint8(i, 1)
    for (let j = 0; j < 8; j++) view.setUint16(i + 2 + 2 * j, m.hiddenParts[j], true)
  } else if (m.nativeKind === kirby && Number.isInteger(m.hat)) {
    view.setUint8(i, m.hat + 1)
  } else if (m.nativeKind === dedede && m.spit) {
    view.setUint16(i, m.spit.serial, true)
    view.setUint8(i + 2, m.spit.age)
    view.setFloat32(i + 4, m.spit.y, true)
    view.setFloat32(i + 8, m.spit.yaw, true)
  }
}

export function receiveCompanion(view, i, a) {
  a.partner = a.hat = a.spit = a.hiddenParts = undefined
  if (a.kind === watch && view.getUint8(i) === 1) {
    a.hiddenParts = Uint16Array.from({ length: 8 }, (_, j) => view.getUint16(i + 2 + 2 * j, true))
  } else if (a.kind === popo) {
    const bits = view.getUint16(i + 22, true)
    a.partner = partner(
      bits >>> 10,
      view.getFloat32(i, true),
      view.getFloat32(i + 4, true),
      view.getFloat32(i + 8, true),
      (view.getInt16(i + 18, true) * Math.PI) / 32767,
      view.getInt16(i + 16, true),
      view.getFloat32(i + 12, true),
      bits & 1023,
      view.getUint16(i + 20, true) / 64,
    )
  } else if (a.kind === kirby) {
    const kind = view.getUint8(i) - 1
    if (kind >= 0 && kind < 27 && kind !== kirby) a.hat = kind
  } else if (a.kind === dedede) {
    a.spit = spit(
      view.getUint16(i, true),
      view.getUint8(i + 2),
      view.getFloat32(i + 4, true),
      view.getFloat32(i + 8, true),
    )
  }
}
