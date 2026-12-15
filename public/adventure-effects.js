import * as THREE from 'three'
import { shortTag } from './protocol.js'
import { itemModels } from './item-models.js'

// Network players occupy slots 0–15 and their partners 16–31. Reserve
// another 32 slots each for the crowd and its partners.
export const crowdBase = 32

// Procedural depth-tested overlays. All projectiles in the same family use
// the same geometry. Each primitive is baked into a single colored mesh.
const light = new THREE.Vector3(-0.5, 0.8, -0.6).normalize()
const axis = new THREE.Vector3(0, 0, 1)
const colors = {
  laser: 0xff3564,
  fire: 0xff722a,
  electric: 0xffef51,
  ice: 0x6adfff,
  shadow: 0xcd55ff,
  star: 0xffd549,
  charge: 0x42eaff,
  wind: 0x7defff,
  spark: 0xffed89,
  reflect: 0x55acff,
  sword: 0x87cbff,
}
const shieldColors = [0xff415e, 0x4286ff, 0xffcf39, 0x3cdb8f]
const kinds = new Set([...Object.keys(colors), 'bomb', 'arrow', 'boomerang', 'turnip', 'needle', 'missile'])
const white = 0xfffbe3,
  grey = 0x444467,
  gold = 0xffcf39

function shape(kind) {
  const points = [],
    rgb = []
  function piece(geometry, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    geometry.scale(sx, sy, sz).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)
    const base = new THREE.Color(color)
    const normal = new THREE.Vector3()
    const { position, normal: n } = geometry.attributes
    const index = geometry.index
    for (let v = 0; v < (index?.count ?? position.count); v++) {
      const i = index ? index.getX(v) : v
      points.push(position.getX(i), position.getY(i), position.getZ(i))
      const k = 0.8 + normal.fromBufferAttribute(n, i).dot(light) * 0.4
      rgb.push(base.r * k, base.g * k, base.b * k)
    }
    geometry.dispose()
  }
  const ball = (...a) => piece(new THREE.SphereGeometry(1, 12, 8), ...a)
  const box = (...a) => piece(new THREE.BoxGeometry(2, 2, 2), ...a)
  const ring = (...a) => piece(new THREE.TorusGeometry(1, 0.065, 5, 24), ...a)
  const spike = (...a) => piece(new THREE.ConeGeometry(1, 2, 7), ...a)
  const gem = (...a) => piece(new THREE.OctahedronGeometry(), ...a)
  const color = colors[kind]
  switch (kind) {
    case 'turnip':
      ball(white, 0, 0, 0, 1, 0.94, 1)
      for (const side of [-1, 1]) {
        ball(0x211b35, side * 0.3, 0.08, 0.92, 0.095, 0.19, 0.055)
        ball(0x54d85d, side * 0.31, 1.14, 0, 0.22, 0.54, 0.16, 0, 0, -side * 0.85)
      }
      ball(0x38a74a, 0, 1.14, 0, 0.17, 0.6, 0.15)
      ball(0x602935, 0, -0.23, 0.93, 0.15, 0.06, 0.06)
      break
    case 'bomb':
      ball(0x363552, 0, 0, 0, 1, 1, 1)
      box(gold, 0, 1, 0, 0.25, 0.18, 0.25)
      box(0x9d634c, 0.11, 1.32, 0, 0.055, 0.24, 0.055, 0, 0, -0.5)
      gem(0xff833a, 0.24, 1.5, 0, 0.28, 0.36, 0.28)
      break
    case 'missile':
      ball(0xe8e7db, 0, 0, 0, 0.54, 0.54, 1.7)
      spike(0xff3242, 0, 0, 1.23, 0.52, 0.69, 0.52, Math.PI / 2)
      spike(0xff9836, 0, 0, -1.8, 0.39, 0.76, 0.39, -Math.PI / 2)
      for (let i = 0; i < 3; i++) box(0xfc4a4c, 0, 0, -1, 0.91, 0.055, 0.25, 0, 0, (i * Math.PI) / 3)
      break
    case 'boomerang':
      for (const side of [-1, 1]) {
        box(0xc68a46, side * 0.58, 0, 0, 0.82, 0.11, 0.24, 0, side * 0.65)
        box(gold, side * 0.95, 0, -0.28, 0.22, 0.125, 0.255, 0, side * 0.65)
      }
      break
    case 'arrow':
      box(0xbb6731, 0, 0, 0, 0.09, 0.09, 2)
      spike(0xd9e6fb, 0, 0, 1.94, 0.32, 0.58, 0.32, Math.PI / 2)
      box(white, 0, 0, -1.6, 0.3, 0.04, 0.51)
      box(0xea353b, 0, 0, -1.6, 0.04, 0.3, 0.51)
      break
    case 'needle':
      gem(0xe9efff, 0, 0, 0, 0.15, 0.15, 2.15)
      break
    case 'laser':
      ball(color, 0, 0, 0, 0.27, 0.27, 2.5)
      ball(white, 0, 0, 0.3, 0.29, 0.29, 1.57)
      break
    case 'sword':
      gem(0xbdeaff, 0, 0, 0, 0.33, 0.11, 2.3)
      box(gold, 0, 0, -1.4, 0.49, 0.17, 0.105)
      box(grey, 0, 0, -1.8, 0.13, 0.13, 0.44)
      break
    case 'reflect':
    case 'wind':
      for (let i = -1; i <= 1; i++) ring(i ? color : white, 0, 0, i * 0.3, 1, 1, 1, i * 0.4, 0)
      break
    case 'star':
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5
        spike(color, -0.5 * Math.sin(a), 0.5 * Math.cos(a), 0, 0.49, 0.68, 0.3, 0, 0, a)
      }
      ball(gold, 0, 0, 0, 0.65, 0.65, 0.33)
      break
    case 'ice':
      gem(0x7cddff, 0, 0, 0, 0.9, 1.4, 0.9)
      ring(white, 0, 0, 0, 0.86, 0.94, 1, 1)
      break
    case 'spark':
      // Leave the middle open so the pose remains visible on contact.
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        const r = i % 2 ? 0.54 : 0.73
        gem(i % 2 ? white : gold, -r * Math.sin(a), r * Math.cos(a), 0, 0.085, r * 0.66, 0.08, 0, 0, a)
      }
      ring(color, 0, 0, 0, 0.39, 0.39, 0.39)
      break
    case 'electric':
      for (let i = 0; i < 4; i++) gem(i % 2 ? white : color, 0, 0, 0, 0.17, 1.35, 0.17, i * 0.3, 0, i * 0.785)
      ball(white, 0, 0, 0, 0.61, 0.61, 0.61)
      break
    default:
      ball(kind === 'shadow' ? 0x382063 : color, 0, 0, 0, 0.96, 0.96, 0.96)
      for (const i of [-1, 1]) ring(kind === 'shadow' ? color : white, 0, 0, 0, 0.99, 0.99, 1, i * 0.92, 0)
      if (kind === 'fire') spike(gold, 0, 0, -1, 0.7, 1.2, 0.7, -Math.PI / 2)
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
  return mesh
}

function bubble(color) {
  return new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 n, v;
      void main() {
        vec4 p=modelViewMatrix*vec4(position,1.);
        n=normalMatrix*normal;
        v=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec3 n, v;
      uniform vec3 tint;
      void main() {
        vec3 normal=normalize(n);
        float rim=pow(1.-max(0.,dot(normal,normalize(v))),1.45);
        float shine=pow(max(0.,dot(normal,normalize(vec3(-.4,.63,.66)))),40.);
        float white=shine*.85+smoothstep(.61,.91,rim);
        gl_FragColor=vec4(mix(tint,vec3(1.),min(1.,white)),.19+.7*rim+.45*shine);
        #include <colorspace_fragment>
      }`,
  })
}

// A layered fan of tapered feathers. Both sides use the same geometry.
// Raised white ridges catch the light above a pale blue trailing edge.
function wingGeometry() {
  const points = [],
    colors = [],
    triangles = []
  const sections = [
    [0, 0.16],
    [0.26, 0.82],
    [0.58, 1],
    [0.83, 0.72],
    [0.96, 0.34],
    [1, 0],
  ]
  const ridge = new THREE.Color(0xfffef7),
    edge = new THREE.Color(0x6e8fc4)
  const color = new THREE.Color()
  function feather(length, rise, width, layer) {
    const first = points.length / 3
    for (const [i, [t, radius]] of sections.entries()) {
      const arch = 4 * t * (1 - t)
      for (let j = 0; j < 8; j++) {
        const a = (j * Math.PI) / 4,
          lateral = Math.cos(a),
          depth = Math.sin(a)
        const y = lateral * width * radius
        points.push(
          length * t - (rise * y) / length,
          rise * t + 0.63 * arch + y,
          layer * arch - 0.8 * t * t + 0.46 * radius * depth,
        )
        color.copy(edge).lerp(ridge, Math.min(1, 0.21 + 0.61 * Math.abs(depth) + 0.19 * lateral + 0.27 * t))
        colors.push(color.r, color.g, color.b)
        if (i === 0) continue
        const k = first + i * 8 + j,
          next = first + i * 8 + ((j + 1) % 8)
        triangles.push(k - 8, next - 8, k, next - 8, next, k)
      }
    }
  }
  feather(10.8, 2.15, 1.22, -0.16)
  feather(9, 0.25, 1.16, -0.34)
  feather(7.25, -1.32, 1.1, -0.52)
  feather(5.35, -2.45, 1, -0.7)
  feather(3.25, -2.85, 0.9, -0.86)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(triangles)
  return geometry
}

// Compact pixel letters and the red cap palette match the engine's
// outlined default network tags. Each row is five pixels wide.
const glyphs = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [15, 16, 16, 16, 16, 16, 15],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [15, 16, 16, 19, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [31, 4, 4, 4, 4, 4, 31],
  J: [31, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 25, 21, 19, 19, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 1, 14],
}

function tagTexture(name) {
  const width = 6 * name.length + 1
  const pixels = new Uint8Array(width * 9 * 4)
  const outline = [63, 31, 31, 255],
    text = [254, 127, 127, 255]
  for (let n = 0; n < name.length; n++) {
    const rows = glyphs[name[n]]
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 5; x++) {
        if (!(rows[y] & (16 >> x))) continue
        const i = (7 - y) * width + 6 * n + x + 1
        for (const j of [i - 1, i + 1, i - width, i + width])
          if (!pixels[j * 4 + 3]) pixels.set(outline, j * 4)
        pixels.set(text, i * 4)
      }
  }
  const texture = new THREE.DataTexture(pixels, width, 9)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function crowdMarkers(scene) {
  const slots = new Map()
  const candidates = [],
    shown = []
  const point = new THREE.Vector3(),
    size = new THREE.Vector3()
  const plane = new THREE.PlaneGeometry(1, 1)
  const gradient = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const distance = Math.hypot(x - 15.5, y - 15.5) / 16
      gradient[(x + 32 * y) * 4 + 3] = 255 * (1 - THREE.MathUtils.smoothstep(distance, 0.35, 1))
    }
  const shadowMap = new THREE.DataTexture(gradient, 32, 32)
  shadowMap.magFilter = shadowMap.minFilter = THREE.LinearFilter
  shadowMap.needsUpdate = true

  function hide() {
    candidates.length = shown.length = 0
    for (const { tag, shadow } of slots.values()) tag.visible = shadow.visible = false
  }
  function draw(crowd, players, view, camera) {
    const projection = camera.projectionMatrix
    for (const p of crowd.players) {
      const actor = players.get(crowdBase + p.slot)
      if (!actor?.root.visible) continue
      let entry = slots.get(p.slot)
      if (!entry) {
        const tag = new THREE.Sprite(
          new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }),
        )
        const shadow = new THREE.Mesh(
          plane,
          new THREE.MeshBasicMaterial({
            map: shadowMap,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
          }),
        )
        tag.visible = shadow.visible = false
        shadow.matrixAutoUpdate = false
        scene.add(shadow, tag)
        entry = { tag, shadow }
        slots.set(p.slot, entry)
      }
      const { tag, shadow } = entry
      const ratio = actor.ratio
      const height = p.y - p.floorY
      if (Number.isFinite(height) && height >= -20 && height < 1200) {
        const width = 132 * ratio * (1 - 0.4 * THREE.MathUtils.smoothstep(height, 0, 1200))
        size.set(width, width, 1)
        shadow.matrix
          .makeRotationX(-Math.PI / 2)
          .setPosition(p.x, p.floorY + 2, p.z)
          .premultiply(view)
          .scale(size)
        shadow.matrixWorldNeedsUpdate = true
        shadow.material.opacity = actor.opacity * 0.54 * (1 - THREE.MathUtils.smoothstep(height, 150, 1200))
        shadow.visible = true
      }
      // The same depth mask as the fighter hides the text behind walls.
      // Keep nearby tags readable when several fighters crowd together.
      tag.position.set(p.x, p.y + 100 + 135 * ratio, p.z).applyMatrix4(view)
      const depth = -tag.position.z
      if (depth < 140 || depth > 2400) continue
      if (entry.name !== p.name) {
        const name = shortTag(p.name)
        tag.material.map?.dispose()
        tag.material.map = tagTexture(name)
        tag.material.needsUpdate = true
        tag.scale.set((6 * name.length + 1) * 3.3, 34, 1)
        entry.name = p.name
      }
      point.copy(tag.position).applyMatrix4(projection)
      if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) continue
      tag.material.opacity = actor.opacity * (1 - THREE.MathUtils.smoothstep(depth, 1800, 2400))
      entry.x = point.x
      entry.y = point.y
      entry.w = (Math.abs(tag.scale.x * projection.elements[0]) / depth) * 0.54
      entry.h = (Math.abs(tag.scale.y * projection.elements[5]) / depth) * 0.6
      candidates.push(entry)
    }
    candidates.sort((a, b) => b.tag.position.z - a.tag.position.z)
    for (const item of candidates) {
      if (shown.some((q) => Math.abs(q.x - item.x) < q.w + item.w && Math.abs(q.y - item.y) < q.h + item.h))
        continue
      item.tag.visible = true
      shown.push(item)
    }
  }
  function dispose() {
    for (const { tag, shadow } of slots.values()) {
      tag.removeFromParent()
      tag.material.map?.dispose()
      tag.material.dispose()
      shadow.removeFromParent()
      shadow.material.dispose()
    }
    shadowMap.dispose()
    plane.dispose()
    slots.clear()
  }
  return { draw, hide, dispose }
}

export function makeAdventureEffects(scene, cache, world) {
  const models = itemModels(scene, cache, world)
  const units = world?.units ?? 10
  const sphere = new THREE.SphereGeometry(1, 32, 18)
  let feathers
  const shields = shieldColors.map(bubble)
  const surface = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const items = new Map(),
    pool = []
  const cameraSpace = new THREE.Matrix4(),
    matrix = new THREE.Matrix4(),
    direction = new THREE.Vector3()
  let count = 0
  function wings(parent) {
    feathers ??= wingGeometry()
    const root = new THREE.Group()
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true })
    const left = new THREE.Mesh(feathers, material)
    const right = new THREE.Mesh(feathers, material)
    root.add(left, right)
    parent.add(root)
    return { root, left, right, material }
  }
  function shield(slot, root, radius, center) {
    const mesh = new THREE.Mesh(sphere, shields[slot % shields.length])
    mesh.visible = false
    if (center?.every(Number.isFinite)) mesh.position.set(center[2], center[1], center[0])
    else mesh.position.y = Math.max(4, Math.min(radius * 0.65, 11))
    mesh.scale.setScalar(Math.max(6, Math.min(radius, 24)))
    root.add(mesh)
    return mesh
  }
  function begin() {
    for (let i = 0; i < count; i++) pool[i].visible = false
    count = 0
    models.begin()
  }
  // Map scenes render in world coordinates with an ordinary Three camera,
  // so matrix remains the identity. Adventure supplies its view below.
  const identity = new THREE.Quaternion()
  function add(effect, tick, facing) {
    if (count >= 128) return
    if (effect.itemKind != null && models.draw(effect, matrix)) return
    const { kind, x, y, z, radius, vx = 0, vy = 0, vz = 0 } = effect
    if (!kinds.has(kind) || !Number.isFinite(x + y + z + radius + vx + vy + vz) || radius <= 0) return
    if (!items.has(kind)) items.set(kind, shape(kind))
    const geometry = items.get(kind)
    if (count === pool.length) {
      const obj = new THREE.Mesh(geometry, surface)
      scene.add(obj)
      pool.push(obj)
    }
    const mesh = pool[count++]
    mesh.geometry = geometry
    mesh.visible = true
    mesh.position.set(x, y, z).applyMatrix4(matrix)
    if (!world && mesh.position.z > -85) {
      mesh.visible = false
      return
    }
    mesh.scale.setScalar(Math.min(radius, units * (kind === 'spark' ? 5.6 : 50)))
    direction.set(vx, vy, vz)
    if (direction.lengthSq() > 0) direction.transformDirection(matrix)
    else if (facing) direction.setFromMatrixColumn(facing, 2).normalize()
    else direction.copy(axis)
    if (kind === 'turnip' || kind === 'star' || kind === 'spark' || kind === 'bomb')
      mesh.quaternion.copy(world ? world.camera.quaternion : identity)
    else mesh.quaternion.setFromUnitVectors(axis, direction)
    if (kind === 'boomerang') mesh.rotateY(tick * 0.65)
    else if (colors[kind] && kind !== 'sword') mesh.rotateZ(tick * 0.19)
  }
  const bounds = new THREE.Sphere()
  let markers
  function draw(players, tick, crowd, camera, frustum) {
    begin()
    markers?.hide()
    const view = window.__sm64Camera
    if (!view || view.length !== 16) return
    matrix.fromArray(view)
    if (crowd) {
      markers ??= crowdMarkers(scene)
      markers.draw(crowd, players, matrix, camera)
    }
    for (let slot = 0; slot < 16; slot++) {
      const effects = window.__sm64Effects?.(slot)
      if (!effects) continue
      for (const effect of effects) {
        if (count >= 128) return
        add(effect, tick, players.get(slot)?.root.matrix)
      }
    }
    for (const effect of crowd?.items || []) {
      const actor = players.get(crowdBase + effect.owner)
      if (effect.held && !actor?.root.visible) continue
      bounds.center.copy(effect)
      bounds.radius = Math.max(effect.radius || 0, 250 * Math.max(1, ...(effect.scale || [])))
      if (frustum.intersectsSphere(bounds)) add(effect, tick, actor?.root.matrix)
    }
  }
  return {
    wings,
    shield,
    begin,
    add,
    draw,
    local: (effect) => models.draw(effect, cameraSpace),
    dispose() {
      markers?.dispose()
      models.dispose()
      for (const mesh of pool) mesh.removeFromParent()
      sphere.dispose()
      feathers?.dispose()
      for (const mat of shields) mat.dispose()
      for (const geometry of items.values()) geometry.dispose()
      surface.dispose()
    },
  }
}
