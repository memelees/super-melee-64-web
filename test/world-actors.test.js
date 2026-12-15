import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Mesh, MeshBasicMaterial, NormalBlending, PerspectiveCamera, Scene } from 'three'
import { ANIMATION, POSE } from '../public/moves.js'
import { makeWorldActors } from '../public/world-actors.js'

function setup() {
  const scene = new Scene()
  const camera = new PerspectiveCamera(60, 16 / 9, 0.09, 400)
  camera.position.set(0, 0, 10)
  const material = new MeshBasicMaterial()
  const poses = [],
    disposed = []
  function factory(color, native) {
    assert.equal(native, true)
    const object = new Group()
    object.add(new Mesh(undefined, [material]))
    return {
      object,
      pose: (...args) => poses.push([color, ...args]),
      parts: (mask) => (object.userData.parts = mask),
      dispose: () => disposed.push(color),
    }
  }
  factory.shield = 14
  factory.shieldCenter = () => [1, 6, 2]
  factory.partner = factory
  const actors = makeWorldActors(scene, camera, { Pp: factory })
  function create(p) {
    const parent = new Group()
    parent.position.set(p.x, p.y, p.z)
    scene.add(parent)
    return actors.create(parent, p, factory, p.costume || 0)
  }
  return { scene, camera, poses, disposed, actors, create, material }
}

const player = {
  slot: 31,
  fighter: 'Pp',
  costume: 3,
  x: 0,
  y: 0,
  z: 0,
  yaw: 2.5,
  animation: 198,
  frame: 6.25,
  moveDir: -1,
  itemScale: 1.5,
  partner: { dx: 12, dy: 3, dz: -21, yaw: 1, animation: -1, frame: 100, shield: true },
}

test('32 map fighters use exact Melee frames, independent costumes and partner transforms', () => {
  const { actors, create, poses, disposed, material } = setup()
  const slots = Array.from({ length: 31 }, (_, slot) => ({
    ...player,
    slot,
    fighter: 'Gw',
    costume: slot % 4,
    hiddenParts: [slot],
  }))
  slots.push(player)
  const bodies = slots.map(create)
  for (let pass = 0; pass < 2; ++pass) slots.forEach((p, i) => actors.update(bodies[i], p, true))
  assert.equal(poses.length, 33)
  assert.deepEqual(poses[31], [3, ANIMATION + 198, 6.25, -1])
  assert.deepEqual(poses[32], [3, POSE.shield, 100, 0])
  assert.deepEqual(bodies[30].model.object.userData.parts, [30])
  const leader = bodies[31],
    partner = leader.partner
  assert.equal(leader.root.rotation.y, player.yaw)
  assert.equal(partner.root.rotation.y, player.partner.yaw)
  assert.equal(partner.root.scale.x, player.itemScale * 0.1)
  assert.deepEqual(partner.root.position.toArray(), [12 * 0.1, 3 * 0.1, -21 * 0.1])
  assert.equal(partner.shield.visible, true)
  assert.deepEqual(partner.shield.position.toArray(), [2, 6, 1])
  actors.update(leader, { ...player, capFlags: 3, partner: undefined }, true)
  assert.equal(partner.root.visible, false)
  const cloak = leader.model.object.children[0].material[0]
  assert.equal(cloak.opacity, 0.4)
  assert.equal(cloak.blending, NormalBlending)
  assert.equal(material.opacity, 1)
  actors.update(leader, player, true)
  assert.equal(leader.model.object.children[0].material[0], material)
  actors.remove(leader)
  assert.deepEqual(disposed, [3, 3])
  actors.dispose()
  assert.equal(disposed.length, 33)
})

test('held effects track the smoothed owner, free effects stay in world space and despawn', () => {
  const { actors, create, scene, camera } = setup()
  const p = { ...player, fighter: 'Lk' }
  const actor = create(p)
  actor.root.parent.position.set(2, 1, -1)
  actors.update(actor, p, true)
  const held = { kind: 'bomb', itemKind: 76, owner: 31, x: 1, y: 0.8, z: 0.3, radius: 0.25, held: true }
  const free = { ...held, held: false }
  actors.drawItems([held, free], 1)
  const a = scene.children[1],
    b = scene.children[2]
  assert.deepEqual(a.position.toArray(), [3, 1.8, -0.7])
  assert.deepEqual(b.position.toArray(), [1, 0.8, 0.3])
  assert.equal(a.geometry, b.geometry)
  assert.equal(a.scale.x, 0.25)
  actors.remove(actor)
  actors.drawItems([held, free], 2)
  assert.deepEqual(a.position.toArray(), [1, 0.8, 0.3])
  assert.equal(b.visible, false)
  camera.rotation.y = Math.PI
  actors.drawItems([free], 3)
  assert.equal(a.visible, false)
  actors.dispose()
  assert.equal(scene.children.length, 1)
})
