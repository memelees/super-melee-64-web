// The central plateau of Bob-omb Battlefield. Y is the floor, in game units.
import * as THREE from 'three'
import { decompress, displayLists, texture, xyz } from './stage.js'

import { SUMMITS } from './sim.js'
export const summit = SUMMITS.bob

export function loadStar(rom) {
  const actors = decompress(rom, 0x201410, 0x33308)
  const object = new THREE.Group()
  object.name = 'Power Star'
  const model = new THREE.Group()
  const { draw, finish } = displayLists({ 3: actors })
  draw(0x0302b870)
  draw(0x0302ba18)
  finish(model)
  model.scale.setScalar(0.25)
  object.add(model)

  // Fast3D generates the gold texture coordinates from camera-space normals.
  // Restore the cartridge's smooth normals after the triangles are flattened.
  const body = model.children[0]
  const vertices = new Map()
  for (let p = 0x2b6f0; p < 0x2b7b0; p += 16) {
    vertices.set(
      xyz(actors, p).join(),
      [12, 13, 14].map((i) => actors.getInt8(p + i) / 126),
    )
  }
  const normals = []
  const positions = body.geometry.attributes.position.array
  for (let i = 0; i < positions.length; i += 3) {
    const key = [0, 1, 2].map((n) => Math.round(positions[i + n] * 100)).join()
    normals.push(...vertices.get(key))
  }
  body.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  // The generated coordinates use only the first 32 rows of the 64-row tile.
  const matcap = texture(actors, 0x2a6f0, 32, 32)
  body.material.map.dispose()
  body.material.dispose()
  body.material = new THREE.MeshMatcapMaterial({ matcap, toneMapped: false })
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.43, 24),
    new THREE.MeshBasicMaterial({ color: 0x151108, transparent: true, opacity: 0.32, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.015
  object.add(shadow)
  function update(t) {
    model.position.y = 1.2 + Math.sin(3 * t) * 0.14
    model.rotation.y = t * 2.6
  }
  update(0)
  return { object, update }
}
