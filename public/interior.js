// Castle Interior, area 1. Decode the lobby and connected galleries from the
// player's own US cartridge. Door positions agree with the walls in terrain.js.
import * as THREE from 'three'
import { decompress, displayLists, xyz } from './stage.js'

function addDoors(draw, level, script) {
  // The model's pivot is the hinge, while object records locate the panel center.
  function panel([x, y, z], yaw, model, lock = false) {
    const hinge = [x - 75 * Math.cos(yaw), y, z + 75 * Math.sin(yaw)]
    draw(model, hinge, 0.25, yaw)
    if (lock) draw(0x03014540, hinge, 0.25, yaw, true)
  }
  for (const p of [0x6e30c, 0x6e318, 0x6e324]) {
    panel(xyz(level, p), (level.getInt16(p + 6) * Math.PI) / 128, p === 0x6e324 ? 0x03014a80 : 0x03013e28)
  }
  const yaw = (p) => (script.getInt16(p + 8) * Math.PI) / 180
  for (const p of [0x3cf11c, 0x3cf134, 0x3cf14c, 0x3cf164]) {
    panel(xyz(script, p), yaw(p), 0x03013e28, true)
  }
  // Leave the doors between first-floor rooms open and the trap floor shut.
  const trap = 0x3cfcb0
  const [x, y, z] = xyz(script, trap)
  for (const side of [-1, 1]) {
    const angle = yaw(trap) + (side > 0 ? Math.PI : 0)
    draw(0x0703bcb8, [x - 358 * Math.cos(angle), y, z + 358 * Math.sin(angle)], 1, angle)
  }
}

function addPaintings(draw, level) {
  // Each painting has its own two-tile display list, position and rotation.
  for (let i = 0; i < 4; ++i) {
    const record = 0x23620 + 0x78 * i
    const yaw = (level.getFloat32(record + 12) * Math.PI) / 180
    const pos = [16, 20, 24].map((k) => level.getFloat32(record + k))
    const address = level.getUint32(record + 88)
    draw(address, pos, level.getFloat32(record + 116) / 614, yaw, true)
  }
}

export function loadInterior(rom) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x800000) {
    throw new Error('Choose a US Super Mario 64 cartridge image')
  }
  const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
  const level = decompress(rom, 0x396340, 0x79118)
  const segments = {
    3: decompress(rom, 0x201410, 0x33308),
    7: level,
    9: decompress(rom, 0x365980, 0xc800),
  }
  const object = new THREE.Group()
  object.name = 'Castle Interior'
  const { draw, finish } = displayLists(segments)
  const rooms = [
    [0x28fd0, 0x29578, 0x2a650, 0x2aa10, 0x2ab20],
    [0x2e408],
    [0x2fd30, 0x23db0],
    [0x31588, 0x31720, 0x31830],
    [0x32fc0, 0x33158],
    [0x34d88, 0x35178, 0x35288],
    [0x36d88, 0x37988, 0x37bf8, 0x38350],
    [0x3a6c8, 0x3a808, 0x234c0, 0x23520],
    [0x3ba08],
  ]
  for (const dl of rooms.flat()) draw(0x07000000 + dl, [0, 0, 0], 1, 0, dl === 0x2aa10)
  addDoors(draw, level, script)
  addPaintings(draw, level)
  finish(object)

  // The aquarium panes and light shafts use different blending from the walls.
  const aquarium = displayLists(segments)
  aquarium.draw(0x07037de8)
  aquarium.draw(0x07038240)
  const start = object.children.length
  aquarium.finish(object)
  for (const mesh of object.children.slice(start)) {
    const m = mesh.material
    m.transparent = true
    m.opacity = m.map ? 0.3 : 100 / 255
    m.depthWrite = false
    m.alphaTest = 0
    mesh.renderOrder = 1
  }
  return { object, update() {} }
}
