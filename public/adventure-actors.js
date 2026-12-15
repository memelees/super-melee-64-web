import * as THREE from 'three'
import { makeCopyModel } from './fighter.js'
import { POSE, renderPose } from './moves.js'
import { crowdBase, makeAdventureEffects } from './adventure-effects.js'

// Layout of AdventureView in engine/fighters.inc.c. The iframe calls us
// synchronously from its interpolation pass so the two canvases stay in step.
const header = 20,
  stride = 24
const clips = [
  'idle',
  'run',
  'jump',
  'fall',
  'hit',
  'attack',
  'special',
  'shield',
  'dodge',
  'grab',
  'held',
  'throw',
  'grab',
  'fall',
  'fall',
  'fall',
]
const fallback = { Sk: 'Zd', Wf: 'Fx', Sn: 'Fc', Ts: 'Pk', Dd: 'Dk', Lz: 'Kp', Lc: 'Ns', De: 'Kb' }
const scale = 10 // SM64 units per native Melee unit.
const nativePoses = { ...POSE, attack: POSE.jab }

// Head joint in the rendered skeleton and distance from its pivot to
// the back of the crown, in Melee units. Round fighters use their body.
const crown = {
  Mr: [22, 4.1],
  Fx: [40, 3.4],
  Ca: [38, 1.9],
  Dk: [43, 2.9],
  Kb: [5, 3.65],
  Kp: [47, 4.6],
  Lk: [39, 2.2],
  Sk: [35, 2.05],
  Ns: [23, 4.65],
  Pe: [86, 2.7],
  Pp: [18, 4.35],
  Pk: [14, 2.7],
  Ss: [41, 1.8],
  Ys: [39, 3.1],
  Pr: [5, 3.8],
  Mt: [42, 3.6],
  Lg: [22, 4.25],
  Ms: [59, 2.1],
  Zd: [88, 2.2],
  Cl: [41, 2.3],
  Dr: [22, 3.95],
  Fc: [38, 3.75],
  Pc: [15, 2.6],
  Gw: [19, 3.1],
  Gn: [19, 2.25],
  Fe: [61, 2.2],
  Wf: [40, 3.45],
  Dd: [37, 3.4],
  Lz: [23, 4.6],
  Lc: [23, 4.65],
  Sn: [9, 4.4],
  De: [26, 5.3],
  Ts: [23, 3.6],
}

// The two contexts cannot share a depth buffer. The engine already clips
// and transforms each opaque triangle on the CPU. Replay its positions in
// one depth-only draw, preserving occlusion by the level and moving props.
function depthMask() {
  const geometry = new THREE.BufferGeometry()
  const points = new THREE.BufferAttribute(new Float32Array(8192 * 12), 4)
  points.setUsage(THREE.StreamDrawUsage)
  geometry.setAttribute('position', points)
  const material = new THREE.RawShaderMaterial({
    vertexShader: 'attribute vec4 position; void main() { gl_Position = position; }',
    fragmentShader: 'precision mediump float; void main() { gl_FragColor = vec4(0.0); }',
    colorWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return {
    mesh,
    update(depth) {
      mesh.visible = !!depth?.length && depth.length <= points.array.length && depth.length % 12 === 0
      if (!mesh.visible) return
      points.array.set(depth)
      points.clearUpdateRanges()
      points.addUpdateRange(0, depth.length)
      points.needsUpdate = true
      geometry.setDrawRange(0, depth.length / 4)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

// Use camera-space normals to reflect sky and ground across the animated
// metal surface. Keep the costume alpha mask for hair, eyes and decals.
function chrome(shader) {
  shader.vertexShader =
    'varying vec3 capNormal;\n' +
    shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      '#include <defaultnormal_vertex>\n capNormal = transformedNormal;',
    )
  shader.fragmentShader =
    'varying vec3 capNormal;\n' +
    shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
    vec3 nCap = normalize(capNormal);
    vec3 rCap = reflect(vec3(0.,0.,-1.),nCap);
    float yCap = rCap.y + .13 * rCap.x;
    float edge = pow(1.-abs(nCap.z), 2.);
    vec3 ground = mix(vec3(.05,.08,.12),vec3(.65,.75,.85),smoothstep(.06,.54,-yCap));
    vec3 sky = mix(vec3(.98,1.,1.),vec3(.16,.26,.45),smoothstep(.02,.85,yCap));
    vec3 metal = mix(ground,sky,smoothstep(-.04,.04,yCap));
    float glint = pow(max(0.,dot(rCap,normalize(vec3(-.44,.5,.7)))),18.);
    diffuseColor.rgb = metal * (.8 + .15 * vFighterLight) + .2 * edge + glint;`,
    )
}

// The geometry and atlas stay shared, including between players with the
// same costume. Only an active power-up or fade needs separate materials.
function fade(actor, amount, metal, mesh = actor.model.object.children[0]) {
  if (actor.tinted && (actor.tinted !== mesh || actor.metal !== metal)) releaseTint(actor)
  if (amount >= 0.999 && !metal) {
    if (actor.tinted) actor.tinted.material = actor.original
    return
  }
  if (!actor.tinted) {
    actor.metal = metal
    actor.tinted = mesh
    actor.original = mesh.material
    actor.translucent = mesh.material.map((base) => {
      const copy = base.clone()
      copy.onBeforeCompile = metal
        ? (shader, renderer) => {
            base.onBeforeCompile(shader, renderer)
            chrome(shader)
          }
        : base.onBeforeCompile
      copy.transparent = true
      // Adventure composites two canvases. Maps share a depth buffer with
      // the stage, so there cloaking needs ordinary alpha blending.
      if (!actor.worldSpace) {
        copy.premultipliedAlpha = true
        copy.blending = THREE.NoBlending
      }
      return copy
    })
  }
  mesh.material = actor.translucent
  actor.translucent.forEach((material, index) => {
    material.opacity = actor.original[index].opacity * amount
    material.alphaTest = actor.original[index].alphaTest * amount
  })
}

function releaseTint(actor) {
  if (!actor.tinted) return
  actor.tinted.material = actor.original
  for (const material of actor.translucent) material.dispose()
  actor.tinted = actor.original = actor.translucent = null
}

function animate(actor, tick, pose, direction, speed, state) {
  const obj = actor.model.object
  actor.shield.visible = pose === POSE.shield
  if (pose >= POSE.idle) {
    // During Melee control the last field holds the engine's exact 60 Hz
    // animation frame, including hitlag, startup and recovery.
    actor.pose = pose
    const indexed = state && state.pose === pose && Number.isInteger(state.animation)
    actor.model.pose(indexed ? renderPose(state) : pose, indexed ? state.frame : speed, direction)
    // During wing flight the desktop engine rotates the DamageFlyTop
    // clip a quarter turn about the torso. That rotation is not in the DAT.
    const flying = !!(state?.capFlags & 4)
    obj.position.set(0, flying ? 7 : 0, flying ? -7 : 0)
    obj.rotation.x = flying ? Math.PI / 2 : 0
    return
  }
  if (actor.pose !== pose || actor.direction !== direction || tick < actor.start) {
    actor.pose = pose
    actor.direction = direction
    actor.start = actor.lastTick = tick
    actor.runTime = 0
  }
  let t = (tick - actor.start) / 30
  if (pose === 1) {
    actor.runTime += ((tick - actor.lastTick) / 30) * THREE.MathUtils.clamp(speed / 28, 0.45, 1.6)
    t = actor.runTime
  }
  actor.lastTick = tick
  if (pose === 5) t %= 0.32
  if (pose === 12) t += 0.4 // Holding uses the looping part of the catch motion.
  actor.model.pose(clips[pose] || 'idle', t, direction)
  if (pose >= 13) {
    // The game's water and flight actions orient the player by pitch and
    // yaw. Rotate our upright falling clip around the torso to lie prone.
    obj.position.y = pose === 15 ? 4.7 : 7
    obj.position.z = -6.6
    obj.rotation.x = pose === 13 ? 1.32 + Math.sin(t * 7) * 0.09 : 1.5
  } else {
    obj.position.set(0, 0, 0)
    obj.rotation.x = 0
  }
}

function releaseCopy(actor) {
  if (!actor.copy) return
  releaseTint(actor.copy)
  actor.copy.dispose()
  actor.copy = null
}

function copyPower(actor, cache, hat, opacity, metal) {
  const body = actor.model.object.children[0]
  if (actor.hat !== hat || body !== actor.body) {
    releaseCopy(actor)
    actor.body = body
    actor.hat = hat
    if (Number.isInteger(hat)) {
      try {
        actor.copy = makeCopyModel(cache, hat, actor.color, body)
        if (actor.copy) actor.copy.worldSpace = actor.worldSpace
      } catch {
        // Older saved imports can be missing the optional copy archives.
      }
    }
  }
  if (actor.copy) {
    actor.copy.pose()
    fade(actor.copy, opacity, metal, actor.copy.mesh)
  }
}

export function applyCostume(actor, state, cache, opacity, metal) {
  fade(actor, opacity, metal)
  if (actor.id === 'Gw') actor.model.parts?.(state?.hiddenParts)
  if (actor.id === 'Kb') copyPower(actor, cache, state?.hat, opacity, metal)
}

export function releaseCostume(actor) {
  releaseCopy(actor)
  releaseTint(actor)
}

function releaseStar() {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; ++i) {
    const angle = (i * Math.PI) / 5,
      radius = i % 2 ? 0.51 : 1
    shape[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * radius, Math.cos(angle) * radius)
  }
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelThickness: 0.04,
    bevelSize: 0.07,
    bevelSegments: 2,
  })
  const material = new THREE.MeshPhongMaterial({ color: 0xffc419, emissive: 0x8c4200 })
  return new THREE.Mesh(geometry, material)
}

export function makeAdventureActors(renderer, factories, selected, costume = 0, cache) {
  const scene = new THREE.Scene()
  const mask = depthMask()
  scene.add(mask.mesh)
  const effects = makeAdventureEffects(scene, cache)
  const camera = new THREE.Camera()
  const players = new Map()
  const key = new THREE.DirectionalLight(0xfff5da, 2.1)
  key.position.set(-4, 8, 4)
  scene.add(new THREE.HemisphereLight(0xfffdf5, 0xb2c9f8, 1.85), key)
  const priorColor = renderer.getClearColor(new THREE.Color())
  const priorAlpha = renderer.getClearAlpha()
  let announced = false,
    enabled = true,
    disposed = false
  const size = new THREE.Vector3()
  const orbit = new THREE.Matrix4()
  const cameraView = new THREE.Matrix4()
  const projection = new THREE.Matrix4()
  const frustum = new THREE.Frustum()
  const bounds = new THREE.Sphere()
  const offset = new THREE.Vector3()
  const origin = new THREE.Vector3()

  function remove(slot, actor) {
    scene.remove(actor.root)
    releaseCostume(actor)
    actor.wings?.material.dispose()
    if (actor.star) {
      scene.remove(actor.star)
      actor.star.geometry.dispose()
      actor.star.material.dispose()
    }
    actor.model.dispose()
    players.delete(slot)
  }

  function instance(slot, id, color) {
    if (id !== 'Nn' && !Object.hasOwn(factories, id)) {
      id = fallback[id] || 'Mr'
      color = 0
    }
    let actor = players.get(slot)
    if (actor && (actor.id !== id || actor.color !== color)) {
      remove(slot, actor)
      actor = null
    }
    if (!actor) {
      const factory = id === 'Nn' ? factories.Pp.partner : factories[id]
      const model = factory(color, true)
      const root = new THREE.Group()
      root.matrixAutoUpdate = false
      root.add(model.object)
      scene.add(root)
      const shield = effects.shield(slot, root, factory.shield, factory.shieldCenter?.())
      actor = { id, color, model, root, shield }
      players.set(slot, actor)
    }
    return actor
  }

  function wingCap(actor, state, tick, opacity) {
    if (!(state?.capFlags & 8) || state.active === false) {
      if (actor.wings) actor.wings.root.visible = false
      return
    }
    const w = (actor.wings ??= effects.wings(actor.root))
    const [joint, lift] = crown[actor.id] || [4, 4]
    const head = actor.model.object.children[0].skeleton?.bones[joint]
    const ratio = THREE.MathUtils.clamp(actor.shield.scale.x / 13, 0.85, 1.32)
    // The costume can finish loading mid-flight. Read the current bone
    // chain, inheriting the pose and model scale but never stretching a
    // feather with a cartoon squash or a blinking head mesh.
    const anchor = w.root.position
    if (head) {
      anchor.set(0, 0, 0)
      for (let node = head; node && node !== actor.root; node = node.parent) {
        if (node.matrixAutoUpdate) node.updateMatrix()
        anchor.applyMatrix4(node.matrix)
      }
    } else anchor.set(0, 9 * ratio, 0)
    anchor.y += lift
    anchor.z -= lift * 0.55
    w.root.scale.setScalar(ratio)
    // The course starts fading the music two seconds before the cap expires.
    // Pulse both feathers without interrupting the jump or resetting the flap.
    w.material.opacity = opacity * (state.capFlags & 16 ? 0.64 + 0.36 * Math.cos(tick * Math.PI / 6) : 1)
    const air = !state.grounded
    const fresh = !w.root.visible || w.tick === undefined || tick < w.tick || tick - w.tick > 5
    w.root.visible = true
    const elapsed = fresh ? 0 : tick - w.tick
    const jumping = state.pose === POSE.doublejump || state.motion === 27 || state.motion === 28
    // Peers supply position even when the fighter has its own multijump
    // motion. Trigger one downstroke per renewed ascent, not every render.
    const rise = !fresh && state.y > w.y + 0.25
    if (fresh || !air) w.stroke = -Infinity
    if (
      air &&
      ((jumping && (fresh || !w.jumping || state.frame < w.frame - 1)) || (rise && w.air && !w.rising))
    )
      w.stroke = tick
    if (fresh || !air || Math.abs(state.y - w.y) > 0.25) w.rising = rise
    w.air = air
    w.jumping = jumping
    w.frame = state.frame
    w.y = state.y
    w.tick = tick
    const target = air ? 1 : 0
    w.spread = fresh ? target : THREE.MathUtils.lerp(w.spread, target, 1 - Math.exp(-elapsed * 0.6))
    const t = Math.min(1, (tick - w.stroke) / 9)
    const flap = Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t)
    const angle = 0.87 - 0.72 * w.spread + 0.055 * Math.sin(tick * 0.31) + 0.93 * flap
    const sweep = 0.62 - 0.33 * w.spread
    const length = 0.61 + 0.39 * w.spread
    const gap = 0.42 + lift * 0.22
    for (const side of [-1, 1]) {
      const wing = side < 0 ? w.left : w.right
      wing.position.x = side * gap
      wing.rotation.set(0, side * sweep, side * angle, 'YXZ')
      wing.scale.set(side * length, 0.84 + 0.16 * w.spread, 1)
    }
  }

  // Only the leader occupies an SM64 player slot. Reuse its interpolated
  // origin but apply the partner's own facing and world-space displacement.
  function relative(actor, x, y, z) {
    origin.setFromMatrixPosition(actor.root.matrix)
    return offset
      .set(x * scale, y * scale, z * scale)
      .applyMatrix4(orbit)
      .add(origin)
  }

  function drawPartner(actor, partnerSlot, p, opacity, metal, tick) {
    const second = instance(partnerSlot, 'Nn', actor.color)
    second.lastSeen = tick
    const matrix = second.root.matrix
    matrix.makeRotationY(p.yaw).premultiply(orbit).scale(size)
    matrix.setPosition(relative(actor, p.dx, p.dy, p.dz))
    second.root.matrixWorldNeedsUpdate = true
    const near = THREE.MathUtils.smoothstep(-matrix.elements[14], 175, 335)
    second.root.visible = near > 0.005
    second.shield.visible = p.shield
    second.model.pose(p.animation >= 0 ? renderPose(p) : p.shield ? POSE.shield : POSE.idle, p.frame, 0)
    fade(second, opacity * near, metal)
  }

  // The engine supplies camera-relative matrices for network players. The
  // extra fighters have absolute SM64 positions, so compose the same matrix
  // with Lakitu's interpolated view, preserving projection and level depth.
  function drawCrowd(crowd, tick, fadeAmount) {
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, cameraView))
    for (const p of crowd.players) {
      if (!p.alive || !Number.isInteger(p.slot) || p.slot < 1 || p.slot > 31) continue
      const ratio = p.itemScale >= 0.35 && p.itemScale <= 3 ? p.itemScale : 1
      bounds.center.set(p.x, p.y + 100 * ratio, p.z)
      bounds.radius = 230 * ratio
      // Avoid even loading a costume or sampling an animation off camera.
      if (!frustum.intersectsSphere(bounds)) continue
      const depth = -offset.copy(p).applyMatrix4(cameraView).z
      const near = THREE.MathUtils.smoothstep(depth, 175, 335)
      const opacity = fadeAmount * near * (p.capFlags & 2 ? 0.4 : 1)
      if (opacity <= 0.005) continue

      const slot = crowdBase + p.slot
      const actor = instance(slot, p.fighter, p.costume || 0)
      const { root, model, shield } = actor
      const metal = !!(p.capFlags & 1)
      size.setScalar(scale * ratio)
      root.matrix.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z).premultiply(cameraView).scale(size)
      root.matrixWorldNeedsUpdate = true
      root.visible = true
      actor.lastSeen = tick
      actor.opacity = opacity
      actor.ratio = ratio
      shield.visible = !!p.shield || p.pose === 'shield'
      let clip = renderPose(p)
      if (!Number.isInteger(clip)) clip = shield.visible ? POSE.shield : (nativePoses[p.pose] ?? POSE.idle)
      // Never advance a hitlag frame. Sample faraway skeletons less often
      // while updating their positions and the camera every render pass.
      const frame = p.frame ?? 0
      const interval = depth > 4000 ? 4 : depth > 2200 ? 2 : 0
      if (
        actor.clip !== clip ||
        (actor.frame !== frame && (tick < actor.sample || tick - actor.sample >= interval))
      ) {
        model.pose(clip, frame, p.moveDir || 0)
        actor.clip = clip
        actor.frame = frame
        actor.sample = tick
      }
      applyCostume(actor, p, cache, opacity, metal)
      if (actor.id === 'Pp' && p.partner && factories.Pp.partner)
        drawPartner(actor, slot + 32, p.partner, opacity, metal, tick)
      if (actor.id === 'De') actor.spit = p.spit
    }
  }

  function drawStar(actor, spit) {
    const distance = 7 + spit.age * 2.5
    const { x, y, z } = relative(actor, Math.sin(spit.yaw) * distance, spit.y, Math.cos(spit.yaw) * distance)
    const roll = spit.age * 0.35,
      s = Math.min(1, (18 - spit.age) / 6)
    if (
      z > -80 ||
      effects.local({ itemKind: 278, x, y, z, scale: [s, s, s], rotation: [0, Math.PI / 2, roll] })
    )
      return
    if (!actor.star) {
      actor.star = releaseStar()
      scene.add(actor.star)
    }
    const star = actor.star
    star.position.set(x, y, z)
    star.rotation.z = roll
    star.scale.setScalar(60 * s)
    star.visible = true
  }

  function draw(data, depth) {
    if (!enabled || disposed) return
    const tick = data[16],
      fadeAmount = data[17],
      count = data[18]
    if (count < 0 || count > 16 || data.length !== header + count * stride) return
    renderer.setClearColor(0, 0)
    for (const actor of players.values()) {
      actor.root.visible = false
      if (actor.star) actor.star.visible = false
    }
    const view = window.__sm64Camera
    if (view?.length === 16) {
      cameraView.fromArray(view)
      orbit.copy(cameraView).setPosition(0, 0, 0)
    }
    let localVisible = false
    if (count > 0) {
      mask.update(depth)
      // SM64 stores each transform with the four columns contiguous. It has
      // already applied the exact camera, roll and widescreen adjustment.
      camera.projectionMatrix.fromArray(data)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
    for (let i = 0, p = header; i < count; ++i, p += stride) {
      // A launch can send an opponent through Lakitu. Fade the model
      // near the camera so it cannot fill the local player's view.
      const slot = data[p],
        depth = -data[p + 22],
        near = slot ? THREE.MathUtils.smoothstep(depth, 175, 335) : 1,
        state = window.__sm64Pose?.(slot),
        opacity = Math.min(data[p + 6], state?.capFlags & 2 ? 0.4 : 1) * fadeAmount * near
      if (opacity <= 0.005) continue
      let id = String.fromCharCode(data[p + 1], data[p + 2])
      let color = data[p + 3]
      if (color < 0 || color > 7) {
        id = slot ? 'Mr' : selected
        color = slot ? 0 : costume
      }
      if (id === 'Nn') id = 'Pp'
      const actor = instance(slot, id, color)
      const metal = !!(data[19] & (1 << slot) || state?.capFlags & 1)
      const multiplier = state?.itemScale
      size.setScalar(scale * (multiplier >= 0.4 && multiplier <= 2.5 ? multiplier : 1))
      actor.lastSeen = tick
      actor.root.visible = true
      actor.root.matrix.fromArray(data, p + 8).scale(size)
      actor.root.matrixWorldNeedsUpdate = true
      animate(actor, tick, data[p + 4], data[p + 5], data[p + 7], state)
      applyCostume(actor, state, cache, opacity, metal)
      wingCap(actor, state, tick, opacity)
      if (view?.length === 16) {
        if (actor.id === 'Pp' && state?.partner && factories.Pp.partner)
          drawPartner(actor, slot + 16, state.partner, opacity, metal, tick)
        if (actor.id === 'De') actor.spit = state?.spit
      }
      // During a join the engine can create the player before the initial
      // Lakitu camera cuts to them. Wait for its first in-front pose.
      if (!slot && data[p + 22] < -5 && opacity > 0.1) localVisible = true
    }
    const crowd = count && view?.length === 16 ? window.__sm64Crowd?.() : null
    if (crowd) drawCrowd(crowd, tick, fadeAmount)
    for (const [slot, actor] of players)
      if (!actor.root.visible && tick - actor.lastSeen > 90) remove(slot, actor)

    if (count) {
      effects.draw(players, tick, crowd, camera, frustum)
      if (view?.length === 16)
        for (const actor of players.values())
          if (actor.root.visible && actor.spit) drawStar(actor, actor.spit)
      renderer.render(scene, camera)
    } else renderer.clear()
    if (!announced && localVisible) {
      announced = true
      window.__sm64AdventureReady?.()
    }
  }

  window.__sm64FighterFrame = draw
  renderer.setClearColor(0, 0)
  renderer.clear()
  return {
    setEnabled(value) {
      enabled = !!value
      if (enabled) {
        renderer.setClearColor(0, 0)
        renderer.clear()
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (window.__sm64FighterFrame === draw) delete window.__sm64FighterFrame
      for (const [slot, actor] of players) remove(slot, actor)
      mask.dispose()
      effects.dispose()
      renderer.setClearColor(priorColor, priorAlpha)
      renderer.clear()
    },
  }
}
