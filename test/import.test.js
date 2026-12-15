import test from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCartridge, readDisc } from '../public/import.js'
import { loadStage } from '../public/stage.js'
import { loadFighter, roster, extraRoster } from '../public/fighter.js'
import { FIGHTERS, EXTRA } from '../public/sim.js'
import { decodeMusic } from '../public/music.js'

test('incompatible and truncated inputs are rejected before asset loading', async () => {
  await assert.rejects(readCartridge(new Blob(['wrong'])), /Super Mario 64/)
  await assert.rejects(readCartridge(new Blob([new Uint8Array(8388608)])), /Super Mario 64/)
  await assert.rejects(readDisc(new Blob([new Uint8Array(2000)])), /Rev 2/)
  const header = new Uint8Array(0x440),
    view = new DataView(header.buffer)
  header.set(new TextEncoder().encode('GALE01'))
  header[7] = 2
  view.setUint32(28, 0xc2339f3d)
  view.setUint32(0x424, 0x440)
  view.setUint32(0x428, 0xffffffff)
  await assert.rejects(readDisc(new Blob([header])), /Rev 2/)
})

test('disc reader only reads the header, the index and requested file slices', async () => {
  const raw = new Uint8Array(0x780),
    v = new DataView(raw.buffer)
  const put = (at, str) => raw.set(new TextEncoder().encode(str), at)
  put(0, 'GALE01')
  raw[7] = 2
  v.setUint32(28, 0xc2339f3d)
  v.setUint32(0x424, 0x480)
  v.setUint32(0x428, 0x80)
  v.setUint32(0x488, 3)
  const p = 0x480 + 12
  v.setUint32(p + 4, 0x600)
  v.setUint32(p + 8, 3)
  v.setUint32(p + 12, 11)
  v.setUint32(p + 16, 0x710)
  v.setUint32(p + 20, 3)
  put(p + 24, 'PlFxNr.dat\0MnSlChr.usd\0')
  put(0x600, 'abc')
  const slices = []
  const disc = await readDisc({
    size: raw.length,
    slice: (a, b) => {
      slices.push([a, b])
      return new Blob([raw.subarray(a, b)])
    },
  })
  assert.equal(new TextDecoder().decode(await disc.read('PlFxNr.dat')), 'abc')
  await disc.read('PlFxNr.dat')
  await assert.rejects(disc.read('not-on-disc'), /Missing/)
  assert.deepEqual(slices, [
    [0, 0x440],
    [0x480, 0x500],
    [0x600, 0x603],
  ])
})

test('every selectable fighter is accepted by the server', () => {
  assert.deepEqual(
    extraRoster.map((f) => f.id),
    EXTRA,
  )
  assert.deepEqual(
    roster.map((f) => f.id),
    FIGHTERS,
  )
})

const { SM64_ROM, MELEE_ISO } = process.env
if (SM64_ROM)
  test('local cartridge builds castle geometry, including byte-swapped formats', async () => {
    const bytes = await readCartridge(await openAsBlob(SM64_ROM))
    const { object, update } = loadStage(bytes)
    let triangles = 0
    object.traverse((o) => {
      if (o.isMesh) triangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3
    })
    assert.ok(triangles > 1000)
    update(5)
    for (const swap of [1, 3]) {
      const blob = new Blob([bytes.map((_, i) => bytes[i ^ swap])])
      assert.deepEqual(await readCartridge(blob), bytes)
    }
  })
if (MELEE_ISO)
  test('local disc loads character banks, nine poses and looped music', async () => {
    const { read, cache } = await readDisc(await openAsBlob(MELEE_ISO))
    const expanded = (await read('MnSlChr.usd')).length === 2312578
    for (const id of expanded ? [...FIGHTERS, ...EXTRA] : FIGHTERS) {
      const factory = await loadFighter(read, id),
        fighter = factory()
      for (const pose of ['idle', 'run', 'attack', 'special', 'jump', 'fall', 'dodge', 'shield', 'hit']) {
        for (const t of [0, 0.09, 0.23, 0.46]) {
          fighter.pose(pose, t)
          fighter.object.updateMatrixWorld(true)
          fighter.object.traverse((o) => assert.ok(o.matrixWorld.elements.every(Number.isFinite)))
        }
      }
      fighter.dispose()
      factory.dispose()
    }
    const { buffer, loopStart } = decodeMusic(await read('castle.hps'), {
      createBuffer: (channels, n, rate) => ({
        duration: n / rate,
        getChannelData: () => new Float32Array(n),
      }),
    })
    assert.ok(loopStart > 0 && buffer.duration > loopStart)
    await read('MnSlChr.usd')
    assert.ok([...cache.values()].reduce((a, b) => a + b.length, 0) < 115 * 1048576)
  })
