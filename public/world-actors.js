import * as THREE from 'three'
import { POSE, renderPose } from './moves.js'
import { applyCostume, releaseCostume } from './adventure-actors.js'
import { makeAdventureEffects } from './adventure-effects.js'

// Map coordinates are hundredths of an SM64 unit. Melee's relative
// positions and authored models use ten SM64 units per native unit.
const units = 0.1
const poses = { ...POSE, attack: POSE.jab }

export function makeWorldActors(scene, camera, factories, cache) {
  const effects = makeAdventureEffects(scene, cache, { camera, units })
  const owners = new Map()
  const frustum = new THREE.Frustum(),
    projection = new THREE.Matrix4(),
    bounds = new THREE.Sphere()

  function body(parent, id, factory, slot, color) {
    const root = new THREE.Group()
    root.matrixAutoUpdate = false
    const model = factory(color, true)
    root.add(model.object)
    parent.add(root)
    const shield = effects.shield(slot, root, factory.shield, factory.shieldCenter?.())
    return { root, id, color, model, shield, worldSpace: true }
  }

  function create(parent, player, factory, color) {
    const actor = body(parent, player.fighter, factory, player.slot, color)
    actor.slot = player.slot
    actor.offset = new THREE.Vector3()
    owners.set(player.slot, actor)
    return actor
  }

  function animate(actor, state, scale, opacity, metal, pose) {
    const { root, model, shield } = actor
    root.rotation.y = state.yaw
    root.scale.setScalar(units * scale)
    root.updateMatrix()
    shield.visible = !!state.shield || state.pose === 'shield'
    // Melee owns the clip clock. A repeated frame during hitlag must
    // stay frozen even on clients rendering at a higher refresh rate.
    let clip = renderPose(state)
    if (!Number.isInteger(clip)) clip = shield.visible ? POSE.shield : (poses[state.pose] ?? POSE.idle)
    const frame = state.frame ?? 0
    const dir = state.moveDir ?? 0
    if (pose && (clip !== actor.clip || frame !== actor.frame || dir !== actor.dir)) {
      model.pose(clip, frame, dir)
      actor.clip = clip
      actor.frame = frame
      actor.dir = dir
    }
    applyCostume(actor, state, cache, opacity, metal)
  }

  function update(actor, p, pose) {
    const parent = actor.root.parent
    actor.offset.set(p.x, p.y, p.z).sub(parent.position)
    const scale = p.itemScale || 1
    const metal = !!(p.capFlags & 1)
    const opacity = p.capFlags & 2 ? 0.4 : 1
    animate(actor, p, scale, opacity, metal, pose)
    if (actor.id === 'Pp' && p.partner && factories.Pp.partner) {
      const partner = (actor.partner ??= body(parent, 'Nn', factories.Pp.partner, p.slot, actor.color))
      const { dx, dy, dz } = p.partner
      partner.root.visible = true
      partner.root.position.set(dx, dy, dz).multiplyScalar(units)
      animate(partner, p.partner, scale, opacity, metal, pose)
    } else if (actor.partner) actor.partner.root.visible = false
    actor.spit = actor.id === 'De' && p.spit
  }

  function drawItems(items, tick) {
    effects.begin()
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (let effect of items) {
      const actor = owners.get(effect.owner)
      if (effect.held && effect.owner >= 0) {
        if (!actor?.root.parent.visible) continue
        // The server supplies the complete grip transform. Apply only
        // the displacement caused by smoothing the owner's position.
        const { x, y, z } = actor.offset
        effect = { ...effect, x: effect.x - x, y: effect.y - y, z: effect.z - z }
      }
      bounds.center.set(effect.x, effect.y, effect.z)
      bounds.radius = Math.max(effect.radius || 0, 2.5 * Math.max(1, ...(effect.scale || [])))
      if (!frustum.intersectsSphere(bounds)) continue
      effects.add(effect, tick, actor?.root.matrix)
    }
    for (const actor of owners.values()) {
      if (!actor.spit || !actor.root.parent.visible) continue
      const { age, yaw, y } = actor.spit
      const distance = units * (7 + age * 2.5)
      const scale = Math.min(1, (18 - age) / 6)
      const origin = actor.root.parent.position
      effects.add(
        {
          itemKind: 278,
          kind: 'star',
          radius: 0.6 * scale,
          x: origin.x + Math.sin(yaw) * distance,
          y: origin.y + y * units,
          z: origin.z + Math.cos(yaw) * distance,
          scale: [scale, scale, scale],
          rotation: [0, Math.PI / 2, age * 0.35],
        },
        tick,
      )
    }
  }

  function remove(actor) {
    if (actor.partner) remove(actor.partner)
    if (owners.get(actor.slot) === actor) owners.delete(actor.slot)
    releaseCostume(actor)
    actor.model.dispose()
    actor.root.removeFromParent()
  }
  return {
    create,
    update,
    drawItems,
    remove,
    dispose() {
      for (const actor of owners.values()) remove(actor)
      effects.dispose()
    },
  }
}
