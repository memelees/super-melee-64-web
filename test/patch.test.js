import test from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { autoAkaneia, checksum, overlayNames, overlaySHA256, packOverlay } from '../public/akaneia.js'
import { readDisc } from '../public/import.js'
import { applyPatch, patchFile } from '../public/patch.js'
import { decodeDelta } from '../public/vcdiff.js'

// A tiny synthetic VCDIFF stream. Exercise the standard table independent
// of any release or local game data, including an overlapping COPY.
const src = new Blob(['00abcdef00'])
const expected = 'abcdxyxyxy!!!zabcd'
const delta = Uint8Array.from([
  0xd6, 0xc3, 0xc4, 0, 0, 5, 6, 2, 22, 18, 0, 4, 6, 3, 0x42, 0xd6, 0x06, 0xc5, 120, 121, 33, 122, 20, 3, 20,
  0, 3, 163, 0, 10, 0,
])

test('roster delta applies COPY, ADD, overlap, RUN and paired operations to a disc slice', async () => {
  const result = await decodeDelta(src, delta, expected.length)
  assert.equal(new TextDecoder().decode(result), expected)
})

test('source reads span batch boundaries and handle HERE, NEAR and SAME references', async () => {
  const block = 128 * 1024
  const file = new Blob([new Uint8Array(block - 2), 'abcd'])
  const demo = Uint8Array.from([
    0xd6, 0xc3, 0xc4, 0, 0, 5, 4, 0x87, 0xff, 0x7e, 17, 16, 0, 0, 4, 4, 0x34, 0x50, 0x06, 0x29, 20, 36, 52,
    116, 0, 8, 0, 0,
  ])
  const result = await decodeDelta(file, demo, 16)
  assert.equal(new TextDecoder().decode(result), 'abcd'.repeat(4))
})

test('wrong source bytes, corrupt sections and invalid downloads never form an overlay', async () => {
  await assert.rejects(decodeDelta(new Blob(['00ABCDEF']), delta, expected.length), /Invalid/)
  await assert.rejects(decodeDelta(src, delta.slice(0, -1), expected.length), /Invalid/)
  await assert.rejects(decodeDelta(src, delta, expected.length - 1), /Invalid/)
  const corrupt = delta.slice()
  corrupt[17] ^= 1
  await assert.rejects(decodeDelta(src, corrupt, expected.length), /Invalid/)
  await assert.rejects(applyPatch(src, delta), /verification/)
  assert.equal(await autoAkaneia(src, assert.fail), src)
})

const { MELEE_ISO, AKANEIA_ISO } = process.env
test('the overlay includes native fighter archives without duplicating retail entries', () => {
  assert.equal(new Set(overlayNames).size, overlayNames.length)
  for (const name of ['PlCo.dat', 'MxDt.dat', 'PlNnGr.dat', 'PlSkBk.dat', 'PlKbLaCpFc.dat'])
    assert(overlayNames.includes(name))
  for (const id of ['Wf', 'Dd', 'Lz', 'Lc', 'Sn', 'De', 'Ts']) {
    assert(overlayNames.includes('Ef' + id + 'Data.dat'))
    assert(overlayNames.includes('Pl' + id + '.dat'))
  }
})
if (AKANEIA_ISO)
  test('prepatched input skips the worker and produces the same verified local overlay', async () => {
    const input = await openAsBlob(AKANEIA_ISO)
    assert.equal(await autoAkaneia(input, assert.fail), input)
    const { read } = await readDisc(input)
    assert.equal(await checksum(await packOverlay(read)), overlaySHA256)
  })
if (MELEE_ISO && process.env.TEST_PATCH)
  test('the retail disc and Pages delta reproduce the complete verified overlay', async () => {
    const input = await openAsBlob(MELEE_ISO)
    const patch = await readFile(new URL('../dist/' + patchFile, import.meta.url))
    const bytes = await applyPatch(input, patch)
    assert.equal(await checksum(bytes), overlaySHA256)
  })
