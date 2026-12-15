// Whomp's Fortress, first act. Read all geometry from the local US cartridge.
import * as THREE from 'three'
import { decompress, displayLists, texture, xyz, addTrees, addSky } from './stage.js'

function pool(parent, level, common) {
  const map = texture(common, 0x14ab8, 32, 32)
  const [x0, z0, x1, z1, y] = [0, 2, 4, 6, 8].map((i) => level.getInt16(0x11c2a + i) / 100)
  const repeats = level.getInt16(0x11dee)
  map.repeat.set((repeats * (x1 - x0)) / (z1 - z0), repeats)
  map.center.set(0.5, 0.5)
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(x1 - x0, z1 - z0),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      opacity: level.getInt16(0x11e02) / 255,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  surface.rotation.x = -Math.PI / 2
  surface.position.set((x0 + x1) / 2, y, (z0 + z1) / 2)
  parent.add(surface)
  return (time) => {
    map.rotation = -time * 0.03
  }
}

function props(segments, script, draw) {
  const level = segments[7]
  // The close-range scenery is split across level script objects and
  // special object records in the level's collision section.
  const scenery = [0x5dd8, 0x64e8, 0x6820, 0x6820, 0x7220, 0x7518, 0x9780, 0x9db0, 0xa170]
  scenery.forEach((id, i) => draw(0x07000000 + id, xyz(script, 0x49da54 + i * 24)))
  const local = [0xaba0, 0xba28, 0xd028, 0xd300]
  local.forEach((id, i) => draw(0x07000000 + id, xyz(level, 0x11bf6 + i * 10)))
  draw(0x0700afb8, xyz(level, 0x11bf6), 1, 0, true)
  // Freeze the moving structures in the same positions as terrain.js.
  for (const p of [0x49db30, 0x49db48]) draw(0x0700d708, xyz(script, p))
  draw(0x0700de20, xyz(script, 0x49db60))
  draw(0x0700e760, xyz(script, 0x49db78))
  for (const p of [0x49db90, 0x49dba8, 0x49dbc0]) draw(0x0700eb40, xyz(script, p), 1, Math.PI / 2)
  const [x, y, z] = xyz(script, 0x49dbd8)
  for (let i = -4; i <= 4; i++) draw(0x0700e0f0, [x, y, z + i * 128])
  draw(0x0700f1a8, xyz(script, 0x49dbf0))
  draw(0x0700f340, xyz(script, 0x49dc08))
  for (const p of [0x49dc50, 0x49dc68, 0x49dc80]) draw(0x0700bf50, xyz(script, p))
  // Macro objects include the signs, small crates and cannon lid.
  for (let p = 0x11c38; p < 0x11de4; p += 10) {
    const h = level.getUint16(p)
    const pos = xyz(level, p + 2)
    const yaw = ((h >>> 9) * Math.PI) / 64
    switch (h & 511) {
      case 52:
        draw(0x0302da48, pos, 0.25, yaw)
        draw(0x0302dd08, pos, 0.25, yaw)
        break
      case 53:
        draw(0x080048e0, pos, 1, yaw, true)
        break
      case 103:
        draw(0x08012d48, pos, 0.5, yaw)
        break
    }
  }
}

function lifts(parent, segments, script) {
  const [x, y, z] = xyz(script, 0x49de64)
  const parts = displayLists(segments)
  parts.draw(0x0800d680)
  const model = new THREE.Group()
  parts.finish(model)
  model.name = 'Checkerboard lift'
  model.rotation.y = Math.PI / 4
  model.scale.set(0.7, 1.5, 0.7)
  for (const i of [0, 1]) {
    const lift = model.clone()
    const side = 1.025 * (1 - i * 2)
    lift.position.set(x / 100 + side, y / 100 + i * 3.35, z / 100 + side)
    parent.add(lift)
  }
}

export function loadWhomp(rom) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x800000)
    throw new Error('Choose a US Super Mario 64 cartridge image')
  const script = new DataView(rom.buffer, rom.byteOffset, rom.byteLength)
  const segments = {
    3: decompress(rom, 0x201410, 0x33308),
    7: decompress(rom, 0x496090, 0x11e18),
    8: decompress(rom, 0x1f2200, 0x28bf0),
    9: decompress(rom, 0x357350, 0xc000),
  }
  const object = new THREE.Group()
  object.name = "Whomp's Fortress"
  const { draw, finish } = displayLists(segments)
  draw(0x070050c8)
  draw(0x070052b8, [0, 0, 0], 1, 0, true)
  props(segments, script, draw)
  finish(object)
  // Arrow decals use translucent yellow vertex colors.
  const arrows = displayLists(segments)
  arrows.draw(0x07005538, [0, 0, 0], 1, 0, true)
  arrows.draw(0x07005690)
  const start = object.children.length
  arrows.finish(object)
  for (const mesh of object.children.slice(start)) {
    mesh.material.transparent = true
    mesh.material.opacity = 0.5
    mesh.material.depthWrite = false
  }
  lifts(object, segments, script)
  addTrees(object, segments[7], segments[3], 0x11c1e, 1, false)
  addSky(object, decompress(rom, 0x2e7880, 0x20140))
  const update = pool(object, segments[7], decompress(rom, 0x108a40, 0x18a0e))
  return { object, update }
}
