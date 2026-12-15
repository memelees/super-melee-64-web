// All coordinates stay in level space. One game unit = 100 cartridge units.
// Nothing here requires WebGL, so the browser and the server resolve the same
// solid surfaces against their own local copies of the US cartridge.
const LEVELS = {
  castle: { rom: 0x44abc0, size: 0x11878, collision: 0xf3a0, trees: 0x114b0, count: 26 },
  lobby: { rom: 0x396340, size: 0x79118, collision: 0x68b88, count: 0 },
  whomp: { rom: 0x496090, size: 0x11e18, collision: 0x102d8, trees: 0x11c1e, count: 1 },
  bob: { rom: 0x3fc2b0, size: 0x117c2, collision: 0xe958, trees: 0x10fc4, count: 17 },
}
const R = 0.38,
  HEIGHT = 1.59,
  STEP = 0.42,
  CELL = 5,
  EPS = 1e-5

function check(ok) {
  if (!ok) throw new Error('Incompatible terrain data. Choose a US Mario 64 cartridge image.')
}

function levelData(bytes, level) {
  check(bytes instanceof Uint8Array && bytes.length === 0x800000)
  const view = new DataView(bytes.buffer, bytes.byteOffset + level.rom, bytes.length - level.rom)
  check(view.getUint32(0) === 0x4d494f30 && view.getUint32(4) === level.size)
  const out = new Uint8Array(level.size)
  let flags = 16,
    refs = view.getUint32(8),
    data = view.getUint32(12),
    end = 0
  check(flags < refs && refs < data && data < view.byteLength)
  while (end < out.length) {
    const mask = view.getUint8(flags++)
    for (let bit = 128; bit && end < out.length; bit >>= 1) {
      if (bit & mask) out[end++] = view.getUint8(data++)
      else {
        const code = view.getUint16(refs)
        refs += 2
        const count = (code >>> 12) + 3
        let from = end - (code & 4095) - 1
        check(from >= 0 && end + count <= out.length)
        for (let i = 0; i < count; i++) out[end++] = out[from++]
      }
    }
  }
  return new DataView(out.buffer)
}

function decode(data, offset, add, ox = 0, oy = 0, oz = 0, yaw = 0) {
  const next = () => {
    const n = data.getInt16(offset)
    offset += 2
    return n
  }
  check(next() === 0x40)
  const count = next(),
    verts = []
  check(count > 0 && count < 2048)
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  for (let i = 0; i < count; i++) {
    const x = next() / 100,
      y = next() / 100,
      z = next() / 100
    verts.push({ x: ox + x * c + z * s, y: oy + y, z: oz + z * c - x * s })
  }
  let total = 0
  for (;;) {
    const type = next()
    if (type === 0x41) break
    const n = next()
    total += n
    check(type >= 0 && type <= 255 && n > 0 && total < 3072)
    for (let i = 0; i < n; i++) {
      const a = verts[next()],
        b = verts[next()],
        c = verts[next()]
      if (type === 0x0e) next() // Direction and force of moving water.
      check(a && b && c)
      add(a, b, c, type)
    }
  }
}

function objects(data, level, add, rom) {
  function quad(a, b, c, d) {
    add(a, b, c, 0)
    add(a, c, d, 0)
  }
  function prism(x, y, z, rx, h, rz = rx) {
    const low = [
      { x: x - rx, y, z: z - rz },
      { x: x - rx, y, z: z + rz },
      { x: x + rx, y, z: z + rz },
      { x: x + rx, y, z: z - rz },
    ]
    const high = low.map((p) => ({ ...p, y: y + h }))
    quad(...high)
    quad(...[...low].reverse())
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      quad(low[i], low[j], high[j], high[i])
    }
  }
  // Tree entries are XYZ triples preceded by the special-object identifier.
  for (let i = 0; i < level.count; i++) {
    const pos = level.trees + i * 8
    const [x, y, z] = [0, 2, 4].map((d) => data.getInt16(pos + d) / 100)
    prism(x, y - 0.15, z, 0.2, 3.15)
  }
  if (level === LEVELS.bob) {
    // The seesaw and checkerboard lifts are frozen in the same poses as the art.
    const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
    const xyz = (view, i) => [0, 2, 4].map((n) => view.getInt16(i + n) / 100)
    decode(data, 0x113f0, add, ...xyz(script, 0x405a7c), (script.getInt16(0x405a84) * Math.PI) / 180)
    const [lx, ly, lz] = xyz(script, 0x405ac4)
    prism(lx, ly, lz - 1.45, 1.79, 0.39, 1.0745)
    prism(lx, ly + 4, lz + 1.45, 1.79, 0.39, 1.0745)
    const lid = (x, y, z) => prism(x, y - 0.1, z, 1.12, 0.1)
    lid(...xyz(script, 0x405be8))
    for (let i = 0x1104c; i < 0x113bc; i += 10) {
      const [x, y, z] = xyz(data, i + 2)
      switch (data.getUint16(i) & 511) {
        case 53:
          lid(x, y, z)
          break
        case 100:
        case 101:
          prism(x, y, z, 1, 2)
          break
        case 103:
          prism(x, y, z, 0.5, 1)
          break
        case 137:
          prism(x, y, z, 0.445, 2.05)
          break
      }
    }
  } else if (level === LEVELS.whomp) {
    const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
    const xyz = (view, i) => [0, 2, 4].map((n) => view.getInt16(i + n) / 100)
    // Match the stationary poses of the blocks, bridge, boards and islands.
    for (const [offset, positions, yaw = 0] of [
      [0xf868, [0x49db30, 0x49db48]],
      [0xf934, [0x49db60]],
      [0xfa00, [0x49db78]],
      [0xfaa4, [0x49db90, 0x49dba8, 0x49dbc0], Math.PI / 2],
      [0xfc0c, [0x49dbf0]],
      [0xfc44, [0x49dc08]],
      [0xfd30, [0x49dc50, 0x49dc68, 0x49dc80]],
    ])
      for (const addr of positions) decode(data, offset, add, ...xyz(script, addr), yaw)
    const [bx, by, bz] = xyz(script, 0x49dbd8)
    for (let i = -4; i <= 4; i++) decode(data, 0xfaec, add, bx, by, bz + 1.28 * i)
    for (let i = 0x11c38; i < 0x11de4; i += 10) {
      const [x, y, z] = xyz(data, i + 2)
      const type = data.getUint16(i) & 511
      if (type === 53) prism(x, y - 0.1, z, 1.12, 0.1)
      if (type === 103) prism(x, y, z, 0.5, 1)
    }
    // Checkerboard lifts can be jumped through from below.
    const [cx, cy, cz] = xyz(script, 0x49de64)
    for (const [offset, h] of [
      [1.025, 0],
      [-1.025, 3.35],
    ]) {
      const corners = [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ].map(([u, v]) => ({
        x: cx + offset + (u * 1.79 + v * 1.0745) * Math.SQRT1_2,
        y: cy + h + 0.39,
        z: cz + offset + (v * 1.0745 - u * 1.79) * Math.SQRT1_2,
      }))
      quad(...corners)
    }
  } else if (level === LEVELS.lobby) {
    // The exterior, locked key doors and rear courtyard are different areas.
    // Leave the connecting doors between all rooms in Area 1 unobstructed.
    prism(-10.23, 0, 22.02, 1.55, 3.5, 0.1)
    prism(-10.23, 5.12, -10.74, 1.55, 3.5, 0.1)
    prism(-10.23, -10.74, 9.22, 1.55, 3.5, 0.1)
    prism(-10.23, -1.01, -51.7, 0.86, 3.5, 0.1)
    // The original warp surfaces lead behind the artwork. Cap the recesses
    // at the canvas so players remain in the room until choosing to travel.
    prism(-52.22, 3.07, -4.6, 0.05, 7.2, 3.08)
    prism(43.01, 3.07, -2.3, 0.05, 7.2, 3.08)
    prism(-23.03, -4.09, -43.51, 3.08, 7.2, 0.05)
    prism(2.56, -3.06, -45.05, 3.08, 7.2, 0.05)
  } else {
    // Travel at the exterior doors is explicit, so the prompt stays visible.
    prism(0, 8.02, -31.55, 1.55, 3.5, 0.1)
  }
}

function triangle(a, b, c, type) {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    uz = b.z - a.z,
    vx = c.x - a.x,
    vy = c.y - a.y,
    vz = c.z - a.z
  let nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx
  const length = Math.hypot(nx, ny, nz)
  if (length < EPS) return null
  nx /= length
  ny /= length
  nz /= length
  const d = -(nx * a.x + ny * a.y + nz * a.z)
  // Precompute the dual basis to test point containment without projections.
  return {
    a,
    b,
    c,
    nx,
    ny,
    nz,
    d,
    type,
    low: Math.min(a.y, b.y, c.y),
    high: Math.max(a.y, b.y, c.y),
    ux: (vy * nz - vz * ny) / length,
    uy: (vz * nx - vx * nz) / length,
    uz: (vx * ny - vy * nx) / length,
    vx: (ny * uz - nz * uy) / length,
    vy: (nz * ux - nx * uz) / length,
    vz: (nx * uy - ny * ux) / length,
  }
}

function contains(t, x, y, z) {
  x -= t.a.x
  y -= t.a.y
  z -= t.a.z
  const u = t.ux * x + t.uy * y + t.uz * z
  const v = t.vx * x + t.vy * y + t.vz * z
  return u >= -EPS && v >= -EPS && u + v <= 1 + EPS
}

function steep(t) {
  // Keep the path up to the castle traversable. Slippery banks slide sooner.
  return t.ny < (t.type === 0x13 ? 0.72 : t.type === 0x15 ? 0.48 : 0.55)
}

// A horizontal slice through a wall is a line segment. Push the fighter off
// its closest point, keeping the tangential velocity for smooth wall sliding.
function pushWall(p, tx, tz, t, y) {
  if (y < t.low || y >= t.high) return
  let a = t.a,
    b = t.b,
    c = t.c
  if (a.y > y === b.y > y) [a, c] = [c, a]
  else if (a.y > y === c.y > y) [a, b] = [b, a]
  const ab = (y - a.y) / (b.y - a.y),
    ac = (y - a.y) / (c.y - a.y)
  const x = a.x + ab * (b.x - a.x),
    z = a.z + ab * (b.z - a.z)
  const dx = a.x + ac * (c.x - a.x) - x,
    dz = a.z + ac * (c.z - a.z) - z
  const u = Math.max(0, Math.min(1, ((p.x - x) * dx + (p.z - z) * dz) / (dx * dx + dz * dz || 1)))
  const qx = x + u * dx,
    qz = z + u * dz
  let nx = p.x - qx,
    nz = p.z - qz
  const length = Math.hypot(nx, nz)
  if (length >= R) return
  if (length < EPS) {
    nx = tx - qx
    nz = tz - qz
  }
  const scale = Math.hypot(nx, nz) || 1
  nx /= scale
  nz /= scale
  if ((tx - qx) * nx + (tz - qz) * nz < 0) {
    nx = -nx
    nz = -nz
  }
  p.x = qx + R * nx
  p.z = qz + R * nz
  const v = p.vx * nx + p.vz * nz
  if (v < 0) {
    p.vx -= v * nx
    p.vz -= v * nz
  }
}

// Landmarks are horizontal coordinates only. Floor heights come from the
// decoded triangles, including overlapping surfaces such as the moat bridge.
const ANCHORS = {
  castle: [
    [0, 32],
    [0, 8],
    [-17, 16],
    [-26, 38],
    [-48, 9],
    [16, 11],
    [0, -10],
    [-58, -19],
    [58, -22],
    [-56, 26],
    [-22, -0.4],
    [-15, 49],
    [-66, 7],
    [9, 21],
    [-40, 43],
    [50, -50],
    [-49, -24],
    [-55, -36],
    [25, 2],
    [-30, 10],
    [-64, 36],
    [-38, 23],
    [0, -24, 12],
    [11, 5],
    [-60, -6],
    [-35, 52],
    [-14, 31],
    [-66, -31],
    [57, 0],
    [-48, -4],
    [63, -47],
    [49, -65],
    [-5, 17],
    [-29, 25],
    [7, 43],
    [-7, 42],
  ],
  lobby: [
    [-10.23, 11.52],
    [-42, -4.6],
    [-15, 5],
    [-27.5, -4],
    [-4, 7],
    [-10.23, -7, 7],
    [-45, -11],
    [-28.5, -8],
    [-20, 2],
    [-19.5, 7],
    [-10.23, 5],
    [-1, 1],
    [-3, -6, 2],
    [-40, 1],
    [-36, -11.5],
    [-20, -6, 2],
    [-16, 10.5],
    [-48, -4.6],
    [-6, 10],
    [7, -5],
    [2, -8],
    [-5, -8, 6],
    [-10.23, 16.6, 1],
    [-6, 2],
    [-21, -14, 5.8],
    [-37, -4],
    [18, 0],
    [24, -6],
    [32, 4],
    [35, -6],
    [27, 8],
    [15, -7],
    [-10.23, -27, 0],
    [-29, -19, 6],
    [-11, -41, 0],
    [23, 0],
  ],
  whomp: [
    [25.6, 51.2],
    [34, 48],
    [40, 52],
    [45, 43],
    [39, 33],
    [39, 19],
    [38, 5],
    [40, -34],
    [29, -36],
    [26, -25],
    [31, -15],
    [27, -5],
    [17, -2],
    [9, -13],
    [0, 0],
    [-6, 8],
    [-18, -8],
    [-25, -3],
    [-12, -22],
    [-4, -16],
    [-15, 7],
    [8, 9],
    [6, -4],
    [39, -14],
    [-16, 35],
    [38, 25],
    [47, 35],
    [46, 15],
    [46, 5],
    [35, 55],
    [-22, 33],
    [-26, -7, 6],
    [6, -18],
    [0, -21],
    [33, -33],
    [13, 4],
  ],
  bob: [
    [-65.58, 64.64],
    [-50, 59],
    [-31, 44],
    [-10, 17],
    [-41, 20],
    [7, 15],
    [41, 38],
    [24, -49],
    [-60, 24],
    [-30, -37],
    [63, -6],
    [65, 55],
    [-4, 48],
    [-65, -31],
    [9, -53],
    [50, -71],
    [-4, -11],
    [60, -45],
    [36, -13],
    [-36, 61],
    [25, 64],
    [-65, -57],
    [26, 23],
    [-10, -43],
    [-45, -23],
    [68, 25],
    [36, 56],
    [-44, 3],
    [53, 14, 18],
    [-21, 61],
    [23, -15],
    [-8, 31],
    [16, -62],
    [-60, 8],
    [15, 33],
    [0, -69],
  ],
}

export function makeTerrain(rom, mapId = 'castle') {
  // Interior stairs use 25–26 cm treads, narrower than a fighter’s foot.
  // Allow the capsule to overlap two adjacent risers while moving up them.
  const step = mapId === 'lobby' ? 0.58 : STEP
  const level = LEVELS[mapId]
  check(level && level.size)
  const data = levelData(rom, level)
  const faces = [],
    grid = new Map(),
    regions = []
  const key = (x, z) => Math.floor(x / CELL) + 128 * Math.floor(z / CELL)
  const bucket = (x, z) => grid.get(key(x, z))
  const bounds = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  }
  function add(a, b, c, type) {
    // Native death planes are ring-outs, never solid ground.
    if (type === 0x0a) return
    const t = triangle(a, b, c, type)
    if (!t) return
    faces.push(t)
    const xmin = Math.min(a.x, b.x, c.x),
      xmax = Math.max(a.x, b.x, c.x)
    const zmin = Math.min(a.z, b.z, c.z),
      zmax = Math.max(a.z, b.z, c.z)
    bounds.minX = Math.min(bounds.minX, xmin)
    bounds.maxX = Math.max(bounds.maxX, xmax)
    bounds.minZ = Math.min(bounds.minZ, zmin)
    bounds.maxZ = Math.max(bounds.maxZ, zmax)
    bounds.minY = Math.min(bounds.minY, t.low)
    bounds.maxY = Math.max(bounds.maxY, t.high)
    const kind = t.ny > 0.18 ? 'floors' : t.ny < -0.18 ? 'ceilings' : 'walls'
    for (let x = Math.floor((xmin - R) / CELL); x <= Math.floor((xmax + R) / CELL); x++) {
      for (let z = Math.floor((zmin - R) / CELL); z <= Math.floor((zmax + R) / CELL); z++) {
        const index = x + 128 * z
        if (!grid.has(index)) grid.set(index, { floors: [], walls: [], ceilings: [] })
        grid.get(index)[kind].push(t)
      }
    }
  }
  decode(data, level.collision, add)
  objects(data, level, add, rom)
  if (mapId === 'castle' || mapId === 'whomp') {
    const offset = mapId === 'whomp' ? 0x11c24 : 0x115a2
    const count = mapId === 'whomp' ? 1 : 2
    check(data.getUint16(offset) === 0x44 && data.getUint16(offset + 2) === count)
    for (let i = 0; i < count; i++) {
      const [x0, z0, x1, z1, y] = [0, 2, 4, 6, 8].map((j) => data.getInt16(offset + 6 + i * 12 + j) / 100)
      regions.push({ x0, z0, x1, z1, y })
    }
  }
  function water(x, z) {
    for (const b of regions) if (x > b.x0 && z > b.z0 && x < b.x1 && z < b.z1) return b.y
    return -Infinity
  }
  function search(x, y, z, above = false) {
    const cell = bucket(x, z)
    if (!cell) return null
    let result = null,
      value = above ? Infinity : -Infinity
    for (const f of above ? cell.ceilings : cell.floors) {
      const h = -(f.nx * x + f.nz * z + f.d) / f.ny
      if (above ? h < y - EPS || h >= value : h > y + EPS || h <= value) continue
      if (contains(f, x, h, z)) {
        value = h
        result = f
      }
    }
    return result && { triangle: result, y: value }
  }
  function floor(x, y, z) {
    return search(x, y, z)?.y ?? -Infinity
  }
  function safe(x, y, z) {
    const hit = search(x, y + step, z)
    return !!hit && !steep(hit.triangle) && hit.y >= y - 1.4 && hit.y >= water(x, z) - 0.35
  }
  function out(p) {
    return (
      !Number.isFinite(p.x + p.y + p.z) ||
      p.y < (mapId === 'whomp' ? -7 : bounds.minY - 6) ||
      p.x < bounds.minX - 1 ||
      p.x > bounds.maxX + 1 ||
      p.z < bounds.minZ - 1 ||
      p.z > bounds.maxZ + 1
    )
  }
  function move(p, previous, diving = false) {
    const dx = p.x - previous.x,
      dy = p.y - previous.y,
      dz = p.z - previous.z
    // Sweep fast launch trajectories in short sections to avoid tunnelling.
    const steps = Math.min(64, Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.22)))
    p.x = previous.x
    p.y = previous.y
    p.z = previous.z
    let onGround = (previous.grounded ?? p.grounded) && p.vy <= 0
    let stopRise = false
    for (let i = 0; i < steps; i++) {
      const oldX = p.x,
        oldY = p.y,
        oldZ = p.z
      p.x += dx / steps
      p.z += dz / steps
      if (!stopRise) p.y += dy / steps
      const cell = bucket(p.x, p.z)
      if (cell)
        for (const t of cell.walls) {
          if (t.high <= p.y + step || t.low >= p.y + HEIGHT) continue
          pushWall(p, oldX, oldZ, t, Math.max(t.low + EPS, p.y + step))
          pushWall(p, oldX, oldZ, t, p.y + 1.01)
          pushWall(p, oldX, oldZ, t, Math.min(t.high - EPS, p.y + HEIGHT - 0.04))
        }
      if (p.y > oldY) {
        const roof = search(p.x, oldY + HEIGHT - 0.04, p.z, true)
        if (roof && roof.y < p.y + HEIGHT) {
          p.y = roof.y - HEIGHT
          p.vy = 0
          stopRise = true
        }
      }
      // Probe a little above the old feet. A jump carrying a fighter into
      // rising ground must stay above that slope while retaining momentum.
      // The wall slices above already exclude vertical steps higher than STEP.
      let ground = search(p.x, oldY + (onGround ? 0.68 : 0.56), p.z)
      if (!ground) {
        // A collision with another fighter can push us across a crest in a
        // single tick. Recover a nearby exposed slope, never an overpass.
        const lip = search(p.x, oldY + 1.55, p.z)
        if (lip && lip.triangle.ny < 0.98 && !search(p.x, oldY, p.z, true)) ground = lip
      }
      // Tunnel ends can be encoded as the edge of the lower layer beneath
      // an intact upper layer. Keep the fighter in the tunnel instead of
      // letting a sideways step enter the solid land beyond the edge.
      // The interior is enclosed, even above its low decorative wall trim.
      if (!ground && (mapId === 'lobby' || search(p.x, Infinity, p.z))) {
        const support = (x, z) => search(x, oldY + 0.68, z)
        if ((ground = support(oldX, p.z))) {
          p.x = oldX
          p.vx = 0
        } else if ((ground = support(p.x, oldZ))) {
          p.z = oldZ
          p.vz = 0
        } else if ((ground = support(oldX, oldZ))) {
          p.x = oldX
          p.z = oldZ
          p.vx = 0
          p.vz = 0
        } else {
          // A contact between players may have moved both centers past the
          // seam after the previous physics step. Find the nearest clear side.
          for (let i = 0; i < 8; i++) {
            const x = oldX + Math.cos((i * Math.PI) / 4) * 0.66,
              z = oldZ + Math.sin((i * Math.PI) / 4) * 0.66
            ground = support(x, z)
            if (ground) {
              p.x = x
              p.z = z
              break
            }
          }
        }
      }
      if (ground && p.vy > 0 && ground.y > p.y) p.y = ground.y
      const contact = ground && p.vy <= 0 && p.y <= ground.y + (onGround ? 0.32 : EPS)
      if (contact) {
        p.y = ground.y
        p.vy = 0
        p.jumps = 0
        if (steep(ground.triangle)) {
          const { nx, nz } = ground.triangle
          const speed = Math.max(0, 2.65 - (p.vx * nx + p.vz * nz))
          p.vx += nx * speed
          p.vz += nz * speed
        }
      } else if (onGround) p.jumps = Math.max(1, p.jumps)
      onGround = !!contact
      const floating = water(p.x, p.z) - 0.84
      p.swimming = p.y <= floating + EPS && p.vy <= 0
      if (p.swimming && !diving) {
        p.y = floating
        p.vy = 0
        p.jumps = 0
        onGround = false
      }
    }
    p.grounded = onGround
    return p
  }

  function camera(origin, desired) {
    const dx = desired.x - origin.x,
      dy = desired.y - origin.y,
      dz = desired.z - origin.z
    const len = Math.hypot(dx, dy, dz)
    let nearest = 1
    for (const f of faces) {
      if (f.high < Math.min(origin.y, desired.y) || f.low > Math.max(origin.y, desired.y)) continue
      const dir = f.nx * dx + f.ny * dy + f.nz * dz
      if (Math.abs(dir) < EPS) continue
      const t = -(f.nx * origin.x + f.ny * origin.y + f.nz * origin.z + f.d) / dir
      if (t <= EPS || t >= nearest) continue
      if (contains(f, origin.x + dx * t, origin.y + dy * t, origin.z + dz * t)) nearest = t
    }
    if (nearest < 1) nearest = Math.max(0.02, nearest - 0.32 / len)
    const x = origin.x + dx * nearest,
      z = origin.z + dz * nearest
    const surface = water(x, z)
    return { x, y: origin.y<surface?origin.y+dy*nearest:Math.max(origin.y + dy * nearest, surface + 0.2), z }
  }

  const spawns = ANCHORS[mapId].map(([x, z, cap = Infinity]) => ({ x, y: floor(x, cap, z), z }))
  return { mapId, move, floor, safe, out, water, camera, spawns, bounds }
}
