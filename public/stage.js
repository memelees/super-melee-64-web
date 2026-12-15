// Reads Castle Grounds directly from the player's US cartridge image.
// Addresses below identify compressed segments and display lists in that revision.
// All geometry, vertex lighting, textures and object locations come from local bytes.
import * as THREE from 'three'

export function decompress(rom, base, size) {
  const src = new DataView(rom.buffer, rom.byteOffset + base, rom.byteLength - base)
  const check = (ok) => {
    if (!ok) throw new Error('Damaged or incompatible stage data')
  }
  check(src.getUint32(0) === 0x4d494f30 && src.getUint32(4) === size)
  let bits = 16,
    copies = src.getUint32(8),
    raw = src.getUint32(12)
  check(copies >= bits && raw >= copies && raw < src.byteLength)
  const out = new Uint8Array(size)
  let end = 0
  while (end < size) {
    const flags = src.getUint8(bits++)
    for (let mask = 128; mask && end < size; mask >>= 1) {
      if (mask & flags) out[end++] = src.getUint8(raw++)
      else {
        const code = src.getUint16(copies)
        copies += 2
        const length = (code >>> 12) + 3
        let from = end - (code & 4095) - 1
        check(from >= 0 && end + length <= size)
        for (let k = 0; k < length; ++k) out[end++] = out[from++]
      }
    }
  }
  return new DataView(out.buffer)
}

export function texture(view, offset, width, height, { wrapS = 0, wrapT = 0, intensity = false, tiled = 0 } = {}) {
  const pixels = new Uint8Array(width * height * 4)
  const expand = (n) => ((n & 31) << 3) | ((n & 31) >>> 2)
  let dst = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // The skybox uses overlapping 32px tiles. Each tree is split down the middle.
      const index =
        tiled === 1
          ? (Math.floor(y / 31) * 8 + Math.floor(x / 31)) * 1024 + (y % 31) * 32 + (x % 31)
          : tiled === 2
            ? (x >> 5) * 2048 + y * 32 + (x % 32)
            : y * width + x
      const texel = view.getUint16(offset + index * 2)
      if (intensity) {
        pixels[dst++] = texel >> 8
        pixels[dst++] = texel >> 8
        pixels[dst++] = texel >> 8
        pixels[dst++] = texel & 255
      } else {
        pixels[dst++] = expand(texel >> 11)
        pixels[dst++] = expand(texel >> 6)
        pixels[dst++] = expand(texel >> 1)
        pixels[dst++] = (texel & 1) * 255
      }
    }
  const map = new THREE.DataTexture(pixels, width, height)
  const wrapping = [
    THREE.RepeatWrapping,
    THREE.MirroredRepeatWrapping,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping,
  ]
  map.wrapS = wrapping[wrapS]
  map.wrapT = wrapping[wrapT]
  map.colorSpace = THREE.SRGBColorSpace
  map.generateMipmaps = true
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// Decode the Fast3D commands used on this map. Flatten the vertex cache and
// capture material state as triangles are emitted, then batch by texture.
export function displayLists(segments, skippedTrees = []) {
  const view = (address) => segments[address >>> 24]
  const offset = (address) => address & 0xffffff
  const batches = new Map()
  const unit = new THREE.Vector3()
  const light = new THREE.Vector3()
  const shade = new THREE.Color()
  let budget = 30000
  function draw(start, origin = [0, 0, 0], scale = 1, yaw = 0, decal = false) {
    let textured = false,
      lighting = true,
      backfaceCull = true,
      image = 0
    let width = 32,
      height = 32,
      wrapS = 0,
      wrapT = 0,
      intensity = false
    let direct, ambient
    const cache = []
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    function vertex(addr) {
      const src = view(addr),
        i = offset(addr)
      const x = src.getInt16(i) * scale,
        y = src.getInt16(i + 2) * scale,
        z = src.getInt16(i + 4) * scale
      const color = []
      if (lighting && direct && ambient) {
        unit.set(src.getInt8(i + 12), src.getInt8(i + 13), src.getInt8(i + 14)).normalize()
        const ld = view(direct),
          la = view(ambient),
          d = offset(direct),
          a = offset(ambient)
        light.set(ld.getInt8(d + 8), ld.getInt8(d + 9), ld.getInt8(d + 10)).normalize()
        const dot = Math.max(0, unit.dot(light))
        for (let n = 0; n < 3; n++) {
          color.push(Math.min(1, (la.getUint8(a + n) + dot * ld.getUint8(d + n)) / 255))
        }
      } else {
        for (let n = 0; n < 3; n++) color.push(src.getUint8(i + 12 + n) / 255)
      }
      shade.setRGB(...color, THREE.SRGBColorSpace)
      return {
        xyz: [
          (origin[0] + x * cos + z * sin) / 100,
          (origin[1] + y) / 100,
          (origin[2] + z * cos - x * sin) / 100,
        ],
        uv: [(src.getInt16(i + 8) / 32 + 0.5) / width, (src.getInt16(i + 10) / 32 + 0.5) / height],
        rgb: shade.toArray(),
      }
    }
    function triangle(word) {
      const key = [textured ? image : 0, width, height, wrapS, wrapT, backfaceCull, decal].join('/')
      let batch = batches.get(key)
      if (!batch) {
        if (batches.size > 128 || width * height > 4096) throw new Error('Incompatible stage texture')
        const map = textured
          ? texture(view(image), offset(image), width, height, { wrapS, wrapT, intensity })
          : null
        const material = new THREE.MeshBasicMaterial({
          map,
          vertexColors: true,
          side: backfaceCull ? THREE.FrontSide : THREE.DoubleSide,
          alphaTest: intensity ? 0 : 0.36,
          transparent: intensity,
          depthWrite: !intensity,
          polygonOffset: decal,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
          toneMapped: false,
        })
        batch = { xyz: [], uv: [], rgb: [], material }
        batches.set(key, batch)
      }
      const vertices = [16, 8, 0].map((shift) => cache[((word >>> shift) & 255) / 10])
      if (vertices.some((v) => !v)) throw new Error('Invalid stage vertex index')
      if (intensity && decal) {
        // The shadow polygons are static and independent of the tree objects.
        const center = (axis) => vertices.reduce((total, v) => total + v.xyz[axis], 0) / 3
        if (skippedTrees.some(([x, z]) => Math.hypot(center(0) - x, center(2) - z) < 2.2)) return
      }
      for (const v of vertices) {
        batch.xyz.push(...v.xyz)
        batch.uv.push(...v.uv)
        batch.rgb.push(...v.rgb)
      }
    }
    function execute(addr, depth) {
      if (depth > 8) throw new Error('Invalid stage display list')
      const src = view(addr)
      for (let p = offset(addr); --budget > 0; p += 8) {
        const a = src.getUint32(p),
          b = src.getUint32(p + 4),
          op = a >>> 24
        switch (op) {
          case 0x03:
            if (((a >> 16) & 255) === 0x86) direct = b
            if (((a >> 16) & 255) === 0x88) ambient = b
            break
          case 0x04:
            for (let j = 0; j <= ((a >> 20) & 15); ++j) cache[((a >> 16) & 15) + j] = vertex(b + 16 * j)
            break
          case 0x06:
            execute(b, depth + 1)
            if (a & 0x10000) return // G_DL without pushing the return address
            break
          case 0xb6:
          case 0xb7:
            if (b & 0x20000) lighting = op === 0xb7
            if (b & 0x2000) backfaceCull = op === 0xb7
            break
          case 0xb8:
            return
          case 0xbb:
            textured = Boolean(a & 1)
            break
          case 0xbf:
            triangle(b)
            break
          case 0xf2:
            width = ((b >> 14) & 1023) + 1
            height = ((b >> 2) & 1023) + 1
            break
          case 0xf5:
            if (!(b >>> 24)) {
              wrapS = (b >> 8) & 3
              wrapT = (b >> 18) & 3
            }
            break
          case 0xfd:
            image = b
            intensity = ((a >>> 21) & 7) === 3
            break
        }
      }
      throw new Error('Stage decoding limit reached')
    }
    execute(start, 0)
  }
  function finish(parent) {
    for (const [key, batch] of batches) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.xyz, 3))
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uv, 2))
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(batch.rgb, 3))
      const mesh = new THREE.Mesh(geometry, batch.material)
      mesh.name = 'Grounds ' + key
      parent.add(mesh)
    }
  }
  return { draw, finish }
}

export function xyz(view, offset) {
  return [0, 2, 4].map((delta) => view.getInt16(offset + delta))
}

export function addSky(parent, sky) {
  const map = texture(sky, 0, 248, 248, { wrapT: 2, tiled: 1 })
  const geometry = new THREE.SphereGeometry(145, 64, 32)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; ++i) {
    uv.setXY(i, 2 * uv.getX(i), (1 - uv.getY(i)) * 1.35 - 0.23)
  }
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  mesh.name = 'Ocean sky'
  // Remove translation while keeping camera rotation, even at the map edges.
  mesh.frustumCulled = false
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.matrixWorld.copyPosition(camera.matrixWorld)
  }
  mesh.renderOrder = -100
  parent.add(mesh)
}

export function addTrees(parent, level, actors, first = 0x114b0, count = 26, clearArena = true) {
  const skipped = []
  const map = texture(actors, 0x2de28, 64, 64, { tiled: 2, wrapS: 2, wrapT: 2 })
  // Keep the trunk anchored to the ground when facing the camera.
  const material = new THREE.SpriteMaterial({ map, alphaTest: 0.42, transparent: false, toneMapped: false })
  material.map.repeat.y = -1
  material.map.offset.y = 1
  for (let i = first; i < first + count * 8; i += 8) {
    const [x, y, z] = xyz(level, i)
    // Omit the few trees that would stick up through the arena or obscure the camera.
    if (clearArena && (Math.hypot(x, z - 1200) < 1580 || (Math.abs(x) < 500 && z > 2400))) {
      skipped.push([x / 100, z / 100])
      continue
    }
    const tree = new THREE.Sprite(material)
    tree.name = 'Tree'
    tree.center.set(0.5, 0)
    tree.position.set(x / 100, y / 100 - 0.12, z / 100)
    tree.scale.set(4.15, 6.03, 1)
    parent.add(tree)
  }
  return skipped
}

function addWater(parent, level, common) {
  const map = texture(common, 0x14ab8, 32, 32)
  const surfaces = []
  for (let i = 0; i < 2; i++) {
    const p = 0x115a6 + i * 12
    const x0 = level.getInt16(p + 2),
      z0 = level.getInt16(p + 4)
    const x1 = level.getInt16(p + 6),
      z1 = level.getInt16(p + 8)
    const tile = map.clone()
    tile.center.set(0.5, 0.5)
    const extent = level.getInt16(0x116fe + i * 32)
    tile.repeat.set(extent * 1.41, extent)
    const rect = new THREE.PlaneGeometry((x1 - x0) / 100, (z1 - z0) / 100)
    const surface = new THREE.Mesh(
      rect,
      new THREE.MeshBasicMaterial({
        map: tile,
        transparent: true,
        opacity: level.getInt16(0x11712 + i * 32) / 255,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    surface.name = i ? 'Lake' : 'Moat'
    surface.position.set((x0 + x1) / 200, level.getInt16(p + 10) / 100, (z0 + z1) / 200)
    surface.rotation.x = -Math.PI / 2
    parent.add(surface)
    surfaces.push(tile)
  }
  const position = [],
    uv = [],
    indices = []
  for (let i = 0x11752; i < 0x117e8; i += 10) {
    position.push(...xyz(level, i).map((x) => x / 100))
    uv.push(level.getInt16(i + 6), level.getInt16(i + 8))
  }
  for (let i = 0x117e8; i < 0x11870; i += 8) {
    for (let j = 5; j < 8; ++j) indices.push(level.getUint8(i + j) / 10)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const falls = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      toneMapped: false,
    }),
  )
  falls.name = 'Waterfall'
  parent.add(falls)
  return (time) => {
    surfaces[0].rotation = time * 0.03
    surfaces[1].rotation = -time * 0.022
    map.offset.x = time * 1.6
  }
}

function addFlags(parent, rom, segments) {
  const flags = [],
    cloth = new THREE.Group()
  const parts = displayLists(segments)
  let x = 0
  for (const [address, dx] of [
    [0xc768, 459],
    [0xc728, 460],
    [0xc6e8, 345],
    [0xc6a8, 287],
    [0xc670, 0],
  ]) {
    parts.draw(0x07000000 + address, [x, 0, 0], 0.375)
    x += dx * 0.375
  }
  parts.finish(cloth)
  const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
  for (let i = 0; i < 4; i++) {
    const flag = cloth.clone()
    flag.name = 'Tower flag'
    const [x, y, z] = xyz(script, 0x45494c + i * 24)
    flag.position.set(x / 100, y / 100, z / 100)
    flag.rotation.x = -Math.PI / 2
    parent.add(flag)
    flags.push(flag)
  }
  const arrays = cloth.children.map((mesh) => mesh.geometry.attributes.position)
  return (time) => {
    flags.forEach((flag, i) => {
      flag.rotation.z = 0.28 + 0.15 * Math.sin(2.2 * time + i)
    })
    for (const pos of arrays) {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        pos.setY(i, (0.12 + 0.06 * x) * Math.sin(x * 1.4 - time * 5.5))
      }
      pos.needsUpdate = true
    }
  }
}

export function loadStage(rom, { clearArena = true } = {}) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x800000) {
    throw new Error('Choose a US Super Mario 64 cartridge image')
  }
  const level = decompress(rom, 0x44abc0, 0x11878)
  const actors = decompress(rom, 0x201410, 0x33308)
  const segments = { 3: actors, 7: level, 9: decompress(rom, 0x35ed10, 0xc400) }
  const object = new THREE.Group()
  object.name = 'Castle Grounds'
  const skippedTrees = addTrees(object, level, actors, 0x114b0, 26, clearArena)
  const { draw, finish } = displayLists(segments, skippedTrees)
  for (const dl of [0x6d70, 0x95f0, 0xa860, 0xb1d0, 0xba20, 0xc430, 0xc210, 0xbb80, 0xbc68]) {
    draw(0x07000000 + dl, [0, 0, 0], 1, 0, dl === 0xb1d0 || dl === 0xc430)
  }
  draw(0x0700a290, xyz(level, 0x114a6))
  for (const p of [0x1158c, 0x11598]) {
    // The map locates each panel by center, while its model rotates about the hinge.
    const hinge = xyz(level, p)
    const yaw = (level.getInt16(p + 6) * Math.PI) / 128
    hinge[0] -= Math.cos(yaw) * 75
    draw(0x03013e28, hinge, 0.25, yaw)
  }
  finish(object)
  addSky(object, decompress(rom, 0x2ac6b0, 0x20140))
  const water = addWater(object, level, decompress(rom, 0x108a40, 0x18a0e))
  const flags = addFlags(object, rom, segments)
  return {
    object,
    update: (elapsedSeconds) => {
      water(elapsedSeconds)
      flags(elapsedSeconds)
    },
  }
}
