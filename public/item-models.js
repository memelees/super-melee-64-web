// The simulation sends a kind, animation and root transform. Each client
// resolves those through its own local disc, including the Akaneia overlay.
import * as THREE from 'three'
import { archive, drawGroups, readJoints, readCurve, sample } from './fighter.js'

// Per-fighter ftData.x48 article slots in registration order. An empty
// slot is shared with another fighter or provided only by an effect.
const articles = new Map()
for (const [id, kinds] of Object.entries({
  Mr: [48, , 83],
  Dr: [, 49, , 84],
  Kb: [50, 51, 52, 53],
  Fx: [54, 74, 56],
  Fc: [55, 75, , 57],
  Lk: [58, 60, 62, 64, 76],
  Cl: [59, 61, 63, 65, 77, 123],
  Ns: [66, 67, 68, 69, 70, 71, 72, 73, 78, 101, 102],
  Sk: [79, 80, 85, 97],
  Pk: [81, 89, 90],
  Pc: [82, 91, 92],
  Ys: [86, 88, 87],
  Ss: [93, 94, 95, 96],
  Pe: [98, 99, 103, 104, 111],
  Kp: [100],
  Lg: [105],
  Pp: [106, 107, 113],
  Zd: [108, 109],
  Mt: [110, 112],
  Gw: [114, 115, 116, 117, 118, 119, 120, 121, 122, 124],
  Wf: [253, 254],
  Dd: [257, 258, 259],
  Lz: [262, 263, 264],
  Lc: [266, 267, 268, 269, 270, 271, 272, 273, 274, 275],
  Sn: [277],
  De: [278, 279, 280, 281],
  Ts: [284],
}))
  kinds.forEach((kind, index) => articles.set(kind, ['Pl' + id + '.dat', index]))
// Kirby's copies use smaller, independently authored article banks
// following the hat's visibility descriptor.
for (const [id, kinds] of Object.entries({
  Mr: [130],
  Dr: [131],
  Lg: [132],
  Pp: [133],
  Pe: [134, 135],
  Fx: [136, 138],
  Fc: [, , , 137, 139],
  Lk: [140, 142],
  Cl: [141, 143],
  Mt: [, , , 144],
  Ns: [145, 146],
  Pk: [147, 148],
  Pc: [149, 150],
  Ss: [151],
  Sk: [152, 153],
  Kp: [154],
  Gw: [, , , , , 155, 156],
  Ys: [, , , , , 157],
}))
  kinds.forEach((kind, index) => articles.set(kind, ['PlKbCp' + id + '.dat', index]))

function descriptor(cache, kind, variant) {
  const entry = articles.get(kind)
  const common = kind >= 0 && kind < 43
  const summon = kind >= 161 && kind < 208
  if (!entry && !common && !summon) return null
  const bytes = cache?.get(entry?.[0] || 'ItCo.usd')
  if (!bytes) return null
  const dat = archive(bytes)
  const { u, f, root } = dat
  const list = kind >= 130 && kind <= 157 ? root + 12 : u(root + (common ? 4 : summon ? 12 : 0x48))
  if (!list) return null
  const article = u(list + 4 * (common ? kind : summon ? kind - 161 : entry[1]))
  if (!article) return null
  const model = u(article + 16)
  if (!model) return null
  const states = u(article + 12)
  const size = common ? f(u(article) + 0x60) : 1
  const dropScale = size > 0 && size <= 10 ? size : 1
  let joint = u(model)
  if (kind === 18) {
    const foods = u(article + 4)
    if (!foods || variant >= u(foods)) return null
    joint = u(foods + 4 + 16 * variant)
  }
  return joint
    ? { ...dat, item: true, root: joint, states, attach: u(model + 8), kind, variant, dropScale }
    : null
}

// The turnip's face comes from an animated texture table. The game
// supplies the chosen face as the frame, including rare expressions.
function turnipImages({ u, h, states, variant }, joints) {
  const images = new Map()
  if (!states) return images
  let joint = 0,
    limit = 128
  function branch(at) {
    while (at && joint < joints.length) {
      let d = joints[joint++].display
      for (let m = u(at + 8); d && m && limit-- > 0; m = u(m), d = u(d + 4)) {
        const texture = u(u(d + 8) + 8)
        for (let t = u(m + 8); t && limit-- > 0; t = u(t)) {
          const table = u(t + 12)
          if (!table || variant >= h(t + 20)) continue
          for (let z = texture; z && limit-- > 0; z = u(z + 4)) {
            if (u(z + 8) === u(t + 4)) images.set(z, u(table + variant * 4))
          }
        }
      }
      branch(u(at))
      at = u(at + 4)
    }
  }
  branch(u(states + 4))
  return images
}

// Item animations are a tree in the same preorder as the skeleton, rather
// than the packed animation bank used for fighter clips.
const fields = [null, 0, 1, 2, null, 6, 7, 8, 3, 4, 5]
function tracks(dat, index, count) {
  const { u, b, f, states } = dat
  const curves = []
  if (!states || !Number.isInteger(index) || index < 0 || index >= 32) return curves
  let joint = 0
  function branch(at) {
    while (at) {
      if (joint >= count) throw Error('Item animation exceeds skeleton')
      const id = joint++
      const anim = u(at + 8)
      if (anim && id) {
        const duration = f(anim + 4)
        let limit = 24
        for (let t = u(anim + 8); t; t = u(t)) {
          if (!limit--) throw Error('Invalid item track count')
          const field = fields[b[t + 12]]
          if (field != null) curves.push({ id, field, duration, keys: readCurve(dat, t, true) })
        }
      }
      branch(u(at))
      at = u(at + 4)
    }
  }
  branch(u(states + 16 * index))
  return curves
}

function createModel(dat, hide) {
  const tree = readJoints(dat)
  const { joints, lookup } = tree
  const visible = new Set(),
    billboard = new Map(),
    clips = new Map()
  let index = 0
  for (const [offset, id] of lookup) {
    const facing = dat.u(offset + 4) & 0xe00
    if (facing) billboard.set(id, facing)
    if (!joints[id].initial.every((v) => Number.isFinite(v) && Math.abs(v) < 10000))
      throw Error('Invalid item transform')
    for (let d = joints[id].display; d; d = dat.u(d + 4)) {
      if (index >= 128) throw Error('Invalid item display list')
      if (index >= 32 || !(hide & (1 << index))) visible.add(index)
      index++
    }
  }
  if (!visible.size) return index ? { hidden: true } : null
  if (dat.kind === 99) dat.images = turnipImages(dat, joints)
  const { geometry, materials } = drawGroups(dat, visible, tree)
  for (const m of materials) {
    if (m.transparent) {
      m.alphaTest = 0.01
      m.depthWrite = false
    }
  }
  let ground
  function create() {
    const mesh = new THREE.SkinnedMesh(geometry, materials)
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    const bones = joints.map(() => new THREE.Bone())
    const values = joints.map((j) => j.initial.slice())
    for (let i = 0; i < joints.length; i++) {
      const parent = joints[i].parent
      const node = parent < 0 ? mesh : bones[parent]
      node.add(bones[i])
    }
    const rig = new THREE.Skeleton(
      bones,
      joints.map((j) => j.inverse),
    )
    mesh.bind(rig, new THREE.Matrix4())
    const q = new THREE.Quaternion(),
      axis = new THREE.Vector3()
    function pose(index, frame, held, drop, roll, camera) {
      if (!Number.isInteger(index) || index < 0 || index >= 32) index = -1
      if (!clips.has(index)) {
        try {
          clips.set(index, tracks(dat, index, bones.length))
        } catch {
          clips.set(index, [])
        }
      }
      // The authoritative root is supplied by Melee, including its
      // attachment and launch orientation. Only animate the child joints.
      for (let i = 1; i < joints.length; i++) for (let j = 0; j < 9; j++) values[i][j] = joints[i].initial[j]
      for (const { id, field, keys, duration } of clips.get(index)) {
        const v = sample(keys, duration > 0 ? Math.min(duration, frame) : frame)
        if (Number.isFinite(v) && Math.abs(v) < 10000) values[id][field] = v
      }
      for (let i = 0; i < bones.length; i++) {
        const v = values[i],
          bone = bones[i]
        // The held transform already describes the constrained grip
        // joint. Preserve the authored offset again on release.
        if (!i || (held && i <= dat.attach)) {
          bone.position.set(0, 0, 0)
          bone.rotation.set(0, 0, 0)
          bone.scale.setScalar(1)
        } else {
          bone.position.fromArray(v, 6)
          bone.rotation.set(v[0], v[1], v[2], 'ZYX')
          bone.scale.fromArray(v, 3)
        }
        const mode = billboard.get(i)
        if (mode) {
          // A cylindrical billboard retains one animated axis. Solve
          // the camera-facing twist in bone space to keep that axis.
          if (mode === 0x400 || mode === 0x600) {
            bone.getWorldQuaternion(q).invert()
            if (!Number.isFinite(q.lengthSq())) continue
            // Adventure's bones are already in camera space. On a map,
            // take the lens axes into world space before the bone inverse.
            if (camera) q.multiply(camera.quaternion)
            if (mode === 0x400) {
              axis.set(0, 0, 1).applyQuaternion(q)
              bone.rotateY(Math.atan2(axis.x, axis.z))
            } else {
              axis.set(0, 1, 0).applyQuaternion(q)
              bone.rotateX(Math.atan2(axis.z, axis.y))
            }
          } else {
            bone.parent.getWorldQuaternion(q)
            if (!Number.isFinite(q.lengthSq())) continue
            bone.quaternion.copy(q.invert())
            if (camera) bone.quaternion.multiply(camera.quaternion)
            if (mode === 0x800) bone.rotateZ(i ? v[2] : roll)
          }
        }
      }
      // Drops are positioned by their floor. Flight and held poses are
      // positioned by their native pivots. Measure the former only once.
      if (drop && ground === undefined) {
        mesh.updateMatrixWorld(true)
        mesh.computeBoundingBox()
        ground = -mesh.boundingBox.min.y
        if (!Number.isFinite(ground)) ground = 0
      }
      return drop ? ground : 0
    }
    return { mesh, pose, dispose: () => rig.dispose() }
  }
  return {
    create,
    dropScale: dat.dropScale,
    dispose() {
      geometry.dispose()
      materials[0].map.dispose()
      for (const m of materials) m.dispose()
    },
  }
}

// One geometry and texture atlas per visible model, one pose per instance.
// Bound both pools independently of the number of remote players or frames.
export function itemModels(scene, cache, { camera, units = 10 } = {}) {
  const models = new Map()
  const p = new THREE.Vector3(),
    s = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    euler = new THREE.Euler()
  let frame = 0,
    count = 0
  function release(entry) {
    for (const obj of entry.instances) {
      scene.remove(obj.mesh)
      obj.dispose()
    }
    entry.model?.dispose?.()
  }
  function begin() {
    frame++
    count = 0
    for (const [key, entry] of models) {
      if (frame - entry.last > 180) {
        release(entry)
        models.delete(key)
        continue
      }
      while (entry.instances.length > entry.used && frame - entry.instances.at(-1).last > 30) {
        const instance = entry.instances.pop()
        scene.remove(instance.mesh)
        instance.dispose()
      }
      for (const obj of entry.instances) obj.mesh.visible = false
      entry.used = 0
    }
  }
  function draw(effect, view) {
    const { itemKind: kind, x, y, z, rotation, scale, animation, frame: time } = effect
    if (!cache || !Number.isInteger(kind) || !Number.isFinite(x + y + z)) return false
    p.set(x, y, z).applyMatrix4(camera ? camera.matrixWorldInverse : view)
    if (p.z > -4 * units || count >= 128) return true
    const hide = effect.hide | 0
    const variant = kind === 18 ? time & 63 : kind === 99 ? time & 7 : 0
    const key = kind + ':' + variant + ':' + hide
    let entry = models.get(key)
    if (!entry) {
      if (models.size >= 96) {
        let oldest
        for (const candidate of models.values()) {
          if (candidate.last < frame && (!oldest || candidate.last < oldest.last)) oldest = candidate
        }
        if (!oldest) return false
        release(oldest)
        models.delete(oldest.key)
      }
      let model = null
      try {
        const dat = descriptor(cache, kind, variant)
        if (dat) model = createModel(dat, hide)
      } catch {
        // Older imports may have incomplete local archives. Keep the
        // existing per-effect fallback, and never retry on every frame.
      }
      entry = { key, model, instances: [], used: 0 }
      models.set(key, entry)
    }
    entry.last = frame
    const { model, instances } = entry
    if (!model) return false
    if (model.hidden) return true
    if (entry.used === instances.length) {
      const instance = model.create()
      instances.push(instance)
      scene.add(instance.mesh)
    }
    const obj = instances[entry.used++]
    obj.last = frame
    count++
    if (rotation?.length >= 3 && Number.isFinite(rotation[0] + rotation[1] + rotation[2])) {
      q.setFromEuler(euler.set(rotation[0], rotation[1], rotation[2], 'ZYX'))
    } else q.setFromEuler(euler.set(0, Number.isFinite(effect.yaw) ? effect.yaw : 0, 0, 'ZYX'))
    if (
      scale?.length >= 3 &&
      Number.isFinite(scale[0] + scale[1] + scale[2]) &&
      (scale[0] || scale[1] || scale[2])
    )
      s.fromArray(scale)
    else s.setScalar(1)
    // A drop has no native instance until claimed. Read its original scale
    // from the article now so it doesn't abruptly resize on pickup.
    s.clampScalar(-100, 100).multiplyScalar(units * (effect.drop ? model.dropScale : 1))
    const mesh = obj.mesh
    mesh.matrix.compose(p.set(x, y, z), q, s).premultiply(view)
    mesh.matrixWorldNeedsUpdate = true
    mesh.visible = true
    const offset = obj.pose(
      animation,
      Number.isFinite(time) ? time : 0,
      effect.held,
      effect.drop,
      euler.z,
      camera,
    )
    if (offset) {
      mesh.matrix.compose(p.set(x, y + offset * s.y, z), q, s).premultiply(view)
      mesh.matrixWorldNeedsUpdate = true
    }
    return true
  }
  return {
    begin,
    draw,
    dispose() {
      for (const entry of models.values()) release(entry)
      models.clear()
    },
  }
}
