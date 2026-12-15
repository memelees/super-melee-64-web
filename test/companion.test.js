import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readCompanion, writeCompanion, receiveCompanion } from '../public/companion.js'
import { readDisc } from '../public/import.js'
import { costumes } from '../public/costumes.js'
import { loadFighter, makeCopyModel } from '../public/fighter.js'
import { ANIMATION } from '../public/moves.js'
import { extend, readExtension, packetSize } from '../public/native-network.js'

test('Nana keeps her own pose, position, damage and shield alongside the fullest attack packet', () => {
  const game = { HEAPF32: new Float32Array(17), _battleCompanion: () => 4 }
  const state = {
    nativeKind: 10,
    nativeCharacter: 14,
    nativeScene: game,
    active: true,
    grounded: true,
    motion: 14,
    frame: 24,
    nativeX: 0,
    nativeY: 1,
    percent: 8,
  }
  game.HEAPF32.set([0, 7, -3.25, 11.5, 2.375, 1.6, 314, 22.5, 342, 37.625], 1)
  readCompanion(game, state)
  const sweep = {
    ax: 2,
    ay: 3,
    az: 4,
    bx: 6,
    by: 7,
    bz: 8,
    radius: 10,
    damage: 5,
    source: 1,
    angle: 45,
    growth: 20,
    fixed: 0,
    base: 40,
    owner: 1,
  }
  const bytes = new Uint8Array(new ArrayBuffer(packetSize + 3), 3)
  extend(bytes, state, Array(16).fill(sweep), [])
  const peer = {}
  assert(readExtension(bytes, peer))
  assert.equal(peer.hits.length, 16)
  assert.equal(peer.partner.shield, true)
  assert.equal(peer.partner.grounded, true)
  assert.equal(peer.partner.animation, 314)
  assert.equal(peer.partner.percent, 37.625)
  assert(Math.abs(peer.partner.yaw - 1.6) < 0.0001)
  assert.deepEqual({ ...peer.partner, yaw: 0 }, { ...state.partner, yaw: 0 })
  game.HEAPF32.fill(0)
  readCompanion(game, state)
  assert.equal(state.partner, undefined)
  new DataView(bytes.buffer, bytes.byteOffset).setFloat32(1216, NaN, true)
  assert(readExtension(bytes, peer))
  assert.equal(peer.partner, undefined)
})

test('the shared record replaces a lost copy power, a spit event, and a prop mask without stale state', () => {
  const bytes = new Uint8Array(26).fill(0xaa)
  const view = new DataView(bytes.buffer, 1, 24)
  const peer = {}
  function send(kind, data) {
    peer.kind = kind
    writeCompanion(view, 0, { nativeKind: kind, ...data })
    receiveCompanion(view, 0, peer)
  }
  send(4, { hat: 0 })
  assert.equal(peer.hat, 0)
  send(4, { hat: 4 })
  assert.equal(peer.hat, undefined)
  send(4, { hat: 22 })
  assert.equal(peer.hat, 22)
  send(4, {})
  assert.equal(peer.hat, undefined)
  const spit = { serial: 65535, age: 15, y: 7.25, yaw: 1.25 }
  send(38, { spit })
  assert.deepEqual(peer.spit, spit)
  send(38, { spit: { ...spit, age: 18 } })
  assert.equal(peer.spit, undefined)
  const hiddenParts = new Uint16Array([65535, 0, 32768, 16, 1, 4, 8, 16384])
  send(24, { hiddenParts })
  assert.deepEqual(peer.hiddenParts, hiddenParts)
  send(10, {})
  assert.equal(peer.hiddenParts, undefined)
  assert.equal(peer.partner, undefined)
  assert.equal(bytes[0], 0xaa)
  assert.equal(bytes[25], 0xaa)
})

for (const file of new Set([process.env.MELEE_ISO, process.env.AKANEIA_ISO].filter(Boolean))) {
  test('partner clips, copied bodies and silhouette props use the selected disc', async () => {
    const { read, cache, directory } = await readDisc(await openAsBlob(file))
    const expanded = directory.entries.has('PlWf.dat')
    const popo = await loadFighter(read, 'Pp')
    assert.equal(popo.partner.animation(2), popo.animation(2))
    assert.match(popo.partner.animation(314).clip, /SpecialAirS2/)
    for (const index of costumes('Nn', expanded).keys()) {
      const nana = popo.partner(index, true)
      if (index) assert(await nana.ready)
      nana.pose(ANIMATION + 314, 3)
      nana.object.updateMatrixWorld(true)
      nana.object.traverse((n) => assert(n.matrixWorld.elements.every(Number.isFinite)))
      nana.dispose()
    }
    popo.dispose()

    const kirby = await loadFighter(read, 'Kb')
    const copied = kirby(2, true)
    await copied.ready
    for (const name of directory.entries.keys())
      if (/^PlKb(?:Nr)?Cp[A-Za-z]{2}\.dat$/.test(name)) await read(name)
    const body = copied.object.children[0]
    for (let i = 0; i < 27; i++) {
      if (i === 4) continue
      const copy = makeCopyModel(cache, i, 2, body)
      assert(copy, 'copy kind ' + i)
      copy.pose()
      copied.object.updateMatrixWorld(true)
      copy.mesh.computeBoundingBox()
      assert(copy.mesh.boundingBox.max.y > copy.mesh.boundingBox.min.y)
      copy.dispose()
      assert(body.visible)
      assert.equal(copied.object.children.length, 1)
    }
    copied.dispose()
    kirby.dispose()

    const watch = await loadFighter(read, 'Gw')
    const black = watch(0, true),
      blue = watch(2, true)
    assert(await blue.ready)
    const a = black.object.children[0],
      b = blue.object.children[0]
    assert.equal(a.material[0].color.getHex(), 0)
    assert.equal(b.material[0].color.getHex(), 0x00006e)
    const count = a.geometry.drawRange.count
    assert(count > 0)
    const visible = new Uint16Array(8)
    black.parts(visible)
    assert(a.geometry.drawRange.count > count)
    assert.equal(b.geometry.drawRange.count, count)
    black.parts()
    assert.equal(a.geometry.drawRange.count, count)
    black.dispose()
    blue.dispose()
    watch.dispose()
  })
}
