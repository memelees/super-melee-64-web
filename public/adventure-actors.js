import * as THREE from 'three'
import { POSE, renderPose } from './moves.js'
import { makeAdventureEffects } from './adventure-effects.js'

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
function fade(actor, amount, metal) {
  const mesh = actor.model.object.children[0]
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
      // The game lives beneath this transparent canvas. Write a single
      // premultiplied silhouette to it even where body triangles overlap.
      copy.premultipliedAlpha = true
      copy.blending = THREE.NoBlending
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

function animate(actor, tick, pose, direction, speed, slot) {
  const obj = actor.model.object
  actor.shield.visible = pose === POSE.shield
  if (pose >= POSE.idle) {
    // During Melee control the last field holds the engine's exact 60 Hz
    // animation frame, including hitlag, startup and recovery.
    actor.pose = pose
    const state = window.__sm64Pose?.(slot)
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

export function makeAdventureActors(renderer, factories, selected, costume = 0) {
  const scene = new THREE.Scene()
  const mask = depthMask()
  scene.add(mask.mesh)
  const effects = makeAdventureEffects(scene)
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
  const size = new THREE.Vector3(scale, scale, scale)

  function remove(slot, actor) {
    scene.remove(actor.root)
    releaseTint(actor)
    actor.model.dispose()
    players.delete(slot)
  }

  function instance(slot, id, color) {
    if (!Object.hasOwn(factories, id)) {
      id = fallback[id] || 'Mr'
      color = 0
    }
    let actor = players.get(slot)
    if (actor && (actor.id !== id || actor.color !== color)) {
      remove(slot, actor)
      actor = null
    }
    if (!actor) {
      const model = factories[id](color, true)
      const root = new THREE.Group()
      root.matrixAutoUpdate = false
      root.add(model.object)
      scene.add(root)
      const shield = effects.shield(slot, root, factories[id].shield, factories[id].shieldCenter?.())
      actor = { id, color, model, root, shield }
      players.set(slot, actor)
    }
    return actor
  }

  function draw(data, depth) {
    if (!enabled || disposed) return
    const tick = data[16],
      fadeAmount = data[17],
      count = data[18]
    if (count < 0 || count > 16 || data.length !== header + count * stride) return
    renderer.setClearColor(0, 0)
    for (const actor of players.values()) actor.root.visible = false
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
        opacity = data[p + 6] * fadeAmount * near
      if (opacity <= 0.005) continue
      let id = String.fromCharCode(data[p + 1], data[p + 2])
      let color = data[p + 3]
      if (color < 0 || color > 7) {
        id = slot ? 'Mr' : selected
        color = slot ? 0 : costume
      }
      const actor = instance(slot, id, color)
      actor.lastSeen = tick
      actor.root.visible = true
      actor.root.matrix.fromArray(data, p + 8).scale(size)
      actor.root.matrixWorldNeedsUpdate = true
      animate(actor, tick, data[p + 4], data[p + 5], data[p + 7], slot)
      fade(actor, opacity, !!(data[19] & (1 << slot)))
      // During a join the engine can create the player before the initial
      // Lakitu camera cuts to them. Wait for its first in-front pose.
      if (!slot && data[p + 22] < -5 && opacity > 0.1) localVisible = true
    }
    for (const [slot, actor] of players)
      if (!actor.root.visible && tick - actor.lastSeen > 90) remove(slot, actor)

    if (count) {
      effects.draw(players, tick)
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
