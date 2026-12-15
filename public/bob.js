// US cartridge scene data. Keep the physical surfaces in sync with terrain.js.
import * as THREE from 'three'
import { decompress, displayLists, xyz, texture, addTrees, addSky } from './stage.js'

function spriteMap(view, offset, size, opts) {
  const map = texture(view, offset, size, size, { wrapS: 2, wrapT: 2, ...opts })
  map.repeat.y = -1
  map.offset.y = 1
  return map
}

// The four rotating coin frames and the original tint come from the common
// actor bank. Each sprite can spin independently without copying textures.
export function loadCoins(rom) {
  const actors = decompress(rom, 0x201410, 0x33308)
  const frames = Array.from({ length: 4 }, (_, i) => spriteMap(actors, 0x5780 + 2048 * i, 32, { intensity: true }))
  const yellow = actors.getUint32(0x56c0 + 12) >>> 8
  return (color = yellow) => {
    const material = new THREE.SpriteMaterial({
      map: frames[0],
      color,
      transparent: false,
      alphaTest: 0.42,
      toneMapped: false,
    })
    const object = new THREE.Sprite(material)
    object.name = 'Coin'
    object.scale.set(1.1, 1.1, 1)
    return {
      object,
      update(seconds) {
        material.map = frames[Math.floor(seconds * 12) & 3]
      },
    }
  }
}

function props(parent, script, segments, draw) {
  const level = segments[7]
  // Keep the long bridge level and the two lifts at their starting heights.
  // Their positions and Y rotation are specified by OBJECT records.
  const yaw = (i) => (script.getInt16(i + 8) * Math.PI) / 180
  draw(0x0700e768, xyz(script, 0x405a7c), 1, yaw(0x405a7c))
  draw(0x080048e0, xyz(script, 0x405be8), 1, Math.PI, true)
  const [x, y, z] = xyz(script, 0x405ac4)
  const lift = new THREE.Group()
  const model = displayLists(segments)
  model.draw(0x0800d680)
  model.finish(lift)
  lift.name = 'Checkerboard platform'
  lift.scale.set(0.7, 1.5, 0.7)
  lift.position.set(x / 100, y / 100, (z - 145) / 100)
  const upper = lift.clone()
  upper.position.set(x / 100, (y + 400) / 100, (z + 145) / 100)
  parent.add(lift, upper)

  // Decode macro objects using the preset index and packed 7-bit yaw.
  // Leave the gates open and obstacles stationary for free exploration.
  for (let p = 0x1104c; p < 0x113bc; p += 10) {
    const header = level.getUint16(p)
    const pos = xyz(level, p + 2)
    const angle = ((header >>> 9) * Math.PI) / 64
    switch (header & 511) {
      case 52:
        draw(0x0302da48, pos, 0.25, angle)
        draw(0x0302dd08, pos, 0.25, angle)
        break
      case 53:
        draw(0x080048e0, pos, 1, angle, true)
        break
      case 100:
      case 101:
        draw(0x08012d48, pos, 1, angle)
        break
      case 103:
        draw(0x08012d48, pos, 0.5, angle)
        break
      case 137:
        draw(0x06002410, pos, 0.5, angle)
        break
    }
  }
}

export function loadBob(rom) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x800000) {
    throw new Error('Choose a US Super Mario 64 cartridge image')
  }
  const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
  const segments = {
    3: decompress(rom, 0x201410, 0x33308),
    6: decompress(rom, 0x1c4230, 0x25188),
    7: decompress(rom, 0x3fc2b0, 0x117c2),
    8: decompress(rom, 0x1f2200, 0x28bf0),
    9: decompress(rom, 0x32d070, 0xb800),
  }
  const object = new THREE.Group()
  object.name = 'Bob-omb Battlefield'
  const { draw, finish } = displayLists(segments)
  for (const dl of [0x4390, 0x9d80, 0xa470, 0xa920, 0xdd18, 0xe338]) {
    draw(0x07000000 + dl, [0, 0, 0], 1, 0, dl === 0xa470)
  }
  props(object, script, segments, draw)
  finish(object)
  addTrees(object, segments[7], segments[3], 0x10fc4, 17, false)
  addSky(object, decompress(rom, 0x2ac6b0, 0x20140))
  return { object, update() {} }
}
