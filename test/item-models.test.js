import test from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { createHash } from 'node:crypto'
import { Matrix4, PerspectiveCamera, Scene } from 'three'
import { readDisc } from '../public/import.js'
import { itemModels } from '../public/item-models.js'

const camera = new Matrix4().makeTranslation(0, 0, -500)
const effect = { itemKind: 12, x: 0, y: 8, z: 0, frame: 0, animation: 0, rotation: [0, Math.PI / 2, 0] }

test('missing and malformed item archives leave the procedural fallback available', () => {
  for (const cache of [undefined, new Map(), new Map([['ItCo.usd', new Uint8Array(96)]])]) {
    const scene = new Scene()
    const models = itemModels(scene, cache)
    models.begin()
    assert.equal(models.draw(effect, camera), false)
    assert.equal(models.draw({ ...effect, itemKind: -1 }, camera), false)
    assert.equal(models.draw({ ...effect, x: Infinity }, camera), false)
    assert.equal(scene.children.length, 0)
    models.dispose()
  }
})

for (const [source, file] of Object.entries({
  retail: process.env.MELEE_ISO,
  Akaneia: process.env.AKANEIA_ISO,
})) {
  if (!file) continue
  test(source + ' map items match Adventure projection through a rotated 3D camera', async () => {
    const disc = await readDisc(await openAsBlob(file))
    await disc.read('ItCo.usd')
    const lens = new PerspectiveCamera(60, 16 / 9, 0.09, 400)
    lens.position.set(6, 4, 12)
    lens.lookAt(1, 0, 2)
    lens.updateMatrixWorld()
    const map = new Scene(),
      adventure = new Scene()
    const world = itemModels(map, disc.cache, { camera: lens, units: 0.1 })
    const overlay = itemModels(adventure, disc.cache)
    const view = lens.matrixWorldInverse.clone()
    for (const i of [12, 13, 14]) view.elements[i] *= 100
    const project = new Matrix4().makeScale(100, 100, 100).multiply(lens.matrixWorldInverse)
    world.begin()
    overlay.begin()
    for (const itemKind of [0, 4, 8, 12, 16, 18, 24, 28, 31, 34]) {
      const item = { ...effect, itemKind, drop: itemKind < 10, held: itemKind === 12 }
      assert(world.draw({ ...item, x: 1, y: 0.08, z: 2 }, new Matrix4()))
      assert(overlay.draw({ ...item, x: 100, z: 200 }, view))
      const a = map.children.at(-1),
        b = adventure.children.at(-1)
      a.updateMatrixWorld(true)
      b.updateMatrixWorld(true)
      for (const [i, bone] of a.skeleton.bones.entries()) {
        const matrix = bone.matrixWorld.clone().premultiply(project)
        const expected = b.skeleton.bones[i].matrixWorld
        assert(
          matrix.elements.every((n, j) => Math.abs(n - expected.elements[j]) < 0.001),
          'item ' + itemKind + ', bone ' + i,
        )
      }
    }
    world.dispose()
    overlay.dispose()
    assert.equal(map.children.length, 0)
  })
  test(source + ' item models, poses, tint and variants from local disc', async () => {
    const disc = await readDisc(await openAsBlob(file))
    await Promise.all(
      ['ItCo.usd', 'PlPe.dat', 'PlFx.dat', 'PlSk.dat', 'PlKbCpFx.dat'].map((name) => disc.read(name)),
    )
    const scene = new Scene()
    const models = itemModels(scene, disc.cache)
    models.begin()
    for (let itemKind = 0; itemKind < 35; itemKind++) {
      assert(models.draw({ ...effect, itemKind, drop: true }, camera), 'Missing model ' + itemKind)
      const mesh = scene.children.at(-1)
      mesh.updateMatrixWorld(true)
      mesh.computeBoundingBox()
      const box = mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
      assert(Math.abs(box.min.y - effect.y) < 0.01, 'Bad ground offset ' + itemKind)
      assert(box.max.y > effect.y && box.max.y < 500)
      for (const attr of Object.values(mesh.geometry.attributes)) assert(attr.array.every(Number.isFinite))
    }
    const sword = scene.children[12]
    models.begin()
    assert(models.draw({ ...effect, held: true, frame: 5, scale: [0, 0, 0] }, camera))
    assert(models.draw(effect, camera))
    const released = scene.children.at(-1)
    assert.notEqual(sword, released)
    assert.equal(sword.geometry, released.geometry)
    assert.equal(sword.material[0].map, released.material[0].map)
    assert.equal(sword.skeleton.bones[1].position.y, 0)
    assert(released.skeleton.bones[1].position.y < 0)
    assert(sword.skeleton.bones[2].scale.x > released.skeleton.bones[2].scale.x)
    assert.equal(sword.matrix.getMaxScaleOnAxis(), 10)
    models.begin()
    assert(models.draw({ ...effect, hide: 0xffff }, camera))
    assert.equal(
      scene.children.some((m) => m.visible),
      false,
    )
    for (const itemKind of [54, 79, 136]) assert(models.draw({ ...effect, itemKind }, camera))
    const laser = scene.children.at(-3)
    const color = laser.geometry.attributes.color
    assert(color.getX(0) > color.getY(0))
    for (const [itemKind, count] of [
      [18, 28],
      [99, 8],
    ]) {
      const images = new Set()
      for (let frame = 0; frame < count; frame++) {
        models.begin()
        assert(models.draw({ ...effect, itemKind, frame }, camera))
        const map = scene.children.find((m) => m.visible).material[0].map
        images.add(createHash('sha256').update(map.image.data).digest('hex'))
      }
      assert.equal(images.size, count)
    }
    let disposed = 0
    sword.geometry.addEventListener('dispose', () => disposed++)
    for (let i = 0; i < 182; i++) models.begin()
    assert.equal(disposed, 1)
    assert.equal(scene.children.length, 0)
    models.dispose()
    assert.equal(disposed, 1)
  })
}
