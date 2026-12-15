import test from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readDisc } from '../public/import.js'
import { cacheCostumes, costumeFiles, costumes } from '../public/costumes.js'
import { loadFighter, roster, extraRoster } from '../public/fighter.js'
import { overlayNames } from '../public/akaneia.js'

test('costume indices agree between discs and added models are included once in the local overlay', () => {
  for (const { id } of [...roster, ...extraRoster]) {
    const standard = costumes(id)
    const all = costumes(id, true)
    assert.equal(all[0].id, 'Nr')
    assert.deepEqual(standard, all.slice(0, standard.length))
    assert.equal(new Set(all.map((c) => c.id)).size, all.length)
  }
  const source = new Set([...costumeFiles(false), ...overlayNames])
  assert.equal(source.size, costumeFiles(false).length + overlayNames.length)
  for (const name of costumeFiles(true)) assert(source.has(name))
})

for (const file of new Set([process.env.MELEE_ISO, process.env.AKANEIA_ISO].filter(Boolean))) {
  test('costumes load lazily, share meshes only within a color, and release resources on last use', async () => {
    const { read, cache } = await readDisc(await openAsBlob(file))
    const expanded = (await read('MnSlChr.usd')).length === 2312578
    const factory = await loadFighter(read, 'Pk')
    const red = factory(1),
      otherRed = factory(1),
      blue = factory(2)
    red.pose('run', 0.2)
    assert.deepEqual(await Promise.all([red.ready, otherRed.ready, blue.ready]), [true, true, true])
    const a = red.object.children[0],
      b = otherRed.object.children[0],
      c = blue.object.children[0]
    assert.notEqual(a.skeleton, b.skeleton)
    assert.equal(a.geometry, b.geometry)
    assert.notEqual(a.material[0].map, c.material[0].map)
    assert.notEqual(a.geometry.index.count, c.geometry.index.count)
    let disposed = 0
    for (const resource of [a.geometry, a.material[0], a.material[0].map])
      resource.addEventListener('dispose', () => disposed++)
    red.dispose()
    assert.equal(disposed, 0)
    otherRed.dispose()
    assert.equal(disposed, 3)
    c.material[0].map.addEventListener('dispose', () => disposed++)
    const cancelled = factory(3)
    cancelled.dispose()
    assert.equal(await cancelled.ready, false)
    factory.dispose()
    assert.equal(disposed, 4)
    blue.dispose()
    assert.equal(disposed, 4)
    let count = 0
    for (const { id } of expanded ? [...roster, ...extraRoster] : roster) {
      const make = await loadFighter(read, id)
      for (const index of costumes(id, expanded).keys()) {
        const actor = make(index)
        if (index) assert.equal(await actor.ready, true, id + ' costume ' + index)
        count++
        const actions = index ? ['run'] : ['attack', 'special', 'grab', 'held', 'throw']
        for (const action of actions)
          for (const dir of index ? [0] : [0, 1, -1, 2]) {
            actor.pose(action, 0.11, dir)
            if (action === 'grab') actor.pose(action, 0.6)
            actor.object.updateMatrixWorld(true)
            actor.object.traverse((o) =>
              assert(o.matrixWorld.elements.every(Number.isFinite), id + ' ' + action),
            )
          }
        actor.dispose()
      }
      make.dispose()
    }
    assert.equal(count, expanded ? 208 : 114)
    for (const name of costumeFiles(expanded)) assert(!cache.has(name))
    await cacheCostumes(read, expanded)
    for (const name of costumeFiles(expanded)) assert(cache.has(name))
  })
}
