// HSD reader for the selected disc. Each model is shared between players,
// while the skeleton and the playback clock are unique to each instance.
import * as THREE from 'three'
import { costumes, cacheCopies } from './costumes.js'
import { POSE, makeMoves, ANIMATION } from './moves.js'

export const roster = [
  { id: 'Fx', name: 'Fox' },
  { id: 'Mr', name: 'Mario' },
  { id: 'Ca', name: 'Captain Falcon' },
  { id: 'Pk', name: 'Pikachu' },
  { id: 'Lg', name: 'Luigi' },
  { id: 'Dk', name: 'Donkey Kong' },
  { id: 'Fc', name: 'Falco' },
  { id: 'Pr', name: 'Jigglypuff' },
  { id: 'Kb', name: 'Kirby' },
  { id: 'Kp', name: 'Bowser' },
  { id: 'Lk', name: 'Link' },
  { id: 'Ms', name: 'Marth' },
  { id: 'Mt', name: 'Mewtwo' },
  { id: 'Ns', name: 'Ness' },
  { id: 'Pe', name: 'Peach' },
  { id: 'Ss', name: 'Samus' },
  { id: 'Ys', name: 'Yoshi' },
  { id: 'Zd', name: 'Zelda' },
  { id: 'Cl', name: 'Young Link' },
  { id: 'Dr', name: 'Dr. Mario' },
  { id: 'Fe', name: 'Roy' },
  { id: 'Pc', name: 'Pichu' },
  { id: 'Gn', name: 'Ganondorf' },
  { id: 'Pp', name: 'Ice Climbers' },
  { id: 'Gw', name: 'Mr. Game & Watch' },
]

export const extraRoster = [
  { id: 'Wf', name: 'Wolf' },
  { id: 'Dd', name: 'Diddy Kong' },
  { id: 'Lz', name: 'Charizard' },
  { id: 'Lc', name: 'Lucas' },
  { id: 'Sn', name: 'Sonic' },
  { id: 'De', name: 'King Dedede' },
  { id: 'Ts', name: 'Tails' },
]

function check(ok) {
  if (!ok) throw new Error('This fighter could not be decoded. Check your Melee US Rev 2 disc.')
}

// Offsets in DATs are relative to the end of their 32-byte header.
// An AJ file is a sequence of these archives aligned on 32-byte boundaries.
export function archive(bytes, start = 0) {
  const header = new DataView(bytes.buffer, bytes.byteOffset + start, 32)
  const size = header.getUint32(0)
  check(size >= 40 && size <= bytes.length - start)
  const rootTable = header.getUint32(4) + header.getUint32(8) * 4
  const names = rootTable + (header.getUint32(12) + header.getUint32(16)) * 8
  const b = bytes.subarray(start + 32, start + size)
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const u = (a) => view.getUint32(a)
  const h = (a) => view.getUint16(a)
  const f = (a) => view.getFloat32(a)
  const root = u(rootTable)
  const nameStart = names + u(rootTable + 4)
  const name = new TextDecoder().decode(b.subarray(nameStart, nameStart + 120)).split('\0')[0]
  return { b, view, u, h, f, root, name, size, rootTable }
}

// The first visibility table contains the high-detail meshes, grouped by
// variant (e.g. normal and alternate equipment). Exclude the duplicate LOD.
function visibleParts({ u, b, root }, id, index, propGroup = -1, desc = u(root + 8)) {
  // Only costumes with a different set of props need another visibility
  // table. Some Akaneia outfits reuse a retail accessory slot.
  const visibility =
    id === 'Pk'
      ? Math.min(index, 3)
      : id === 'Pe'
        ? index === 1
          ? 1
          : 0
        : id === 'Pc'
          ? index >= 4
            ? 1
            : index
          : 0
  const base = u(desc + 4)
  const table = u(base + visibility * 16) || u(base)
  const visible = new Set()
  check(u(desc) <= 12)
  for (let i = 0; i < u(desc); i++) {
    // These prop sets are only equipped for specific native moves.
    if (propGroup >= 0) {
      if (i !== propGroup) continue
    } else if ((id === 'Pe' && i === 3) || ((id === 'Gn' || id === 'Dd') && i === 1)) continue
    if (!u(table + i * 8)) continue
    const first = u(table + i * 8 + 4)
    const ids = u(first + 4)
    check(u(first) <= 256)
    for (let k = 0; k < u(first); k++) visible.add(b[ids + k])
  }
  return visible
}

export function readJoints({ root, u, f }, accessory) {
  const joints = []
  const lookup = new Map()
  function branch(offset, parent) {
    while (offset) {
      check(joints.length < 180 && !lookup.has(offset))
      const index = joints.length
      lookup.set(offset, index)
      const initial = Array.from({ length: 9 }, (_, i) => f(offset + 20 + i * 4))
      const inverse = new THREE.Matrix4()
      const a = u(offset + 56)
      if (a) inverse.set(...Array.from({ length: 12 }, (_, i) => f(a + i * 4)), 0, 0, 0, 1)
      joints.push({ parent, initial, inverse, bind: inverse.clone().invert(), display: u(offset + 16) })
      branch(u(offset + 8), index)
      offset = u(offset + 12)
    }
  }
  branch(root, -1)
  if (accessory) {
    const first = joints.length
    check(first > 6 && accessory.root)
    // The hat has its own skeleton. Its root follows the head matrix.
    branch(accessory.root, 6)
    joints[first].initial[7] = 0
  }
  return { joints, lookup }
}

function puffHat(dat, metadata, index) {
  const record = dat.u(dat.rootTable + 16)
  let root, table, u, b
  if (index < 5) {
    root = record
    u = metadata.u
    b = metadata.b
    const parts = u(u(metadata.root + 0x48) + 4)
    table = u(u(parts + 8) + index * 16)
  } else {
    // Akaneia costumes store their hat and visibility data in mexCostume.
    u = dat.u
    b = dat.b
    const hat = u(u(record + 12))
    root = u(hat)
    table = u(u(hat + 20))
  }
  const first = u(table + 4)
  const ids = u(first + 4)
  check(u(first) <= 32)
  return { root, parts: b.subarray(ids, ids + u(first)) }
}

function rgb565(c) {
  return [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31, 255]
}

function rgb5a3(c) {
  if (c & 32768)
    return [(((c >> 10) & 31) * 255) / 31, (((c >> 5) & 31) * 255) / 31, ((c & 31) * 255) / 31, 255]
  return [((c >> 8) & 15) * 17, ((c >> 4) & 15) * 17, (c & 15) * 17, ((c >> 12) * 255) / 7]
}

// GX stores pixels in tiles. A CMPR tile has four blocks, each with two
// endpoint colours and a 2-bit selector per pixel.
function readTexture(dat, t, base = true) {
  const { b, u, h, f } = dat
  const image = dat.images?.get(t) || u(t + 76)
  const width = h(image + 4),
    height = h(image + 6),
    format = u(image + 8)
  const palette = u(t + 80)
  check(width && height && width <= 512 && height <= 512)
  const pixels = new Uint8Array(width * height * 4)
  let p = u(image)
  const put = (x, y, color) => {
    if (x < width && y < height) pixels.set(color, (y * width + x) * 4)
  }
  if (format === 14) {
    for (let y = 0; y < height; y += 8)
      for (let x = 0; x < width; x += 8) {
        for (let block = 0; block < 4; block++, p += 8) {
          const ca = h(p),
            cb = h(p + 2)
          const a = rgb565(ca),
            d = rgb565(cb)
          const mix = (w) => a.map((v, i) => v * w + d[i] * (1 - w))
          const colors = ca > cb ? [a, d, mix(5 / 8), mix(3 / 8)] : [a, d, mix(0.5), [0, 0, 0, 0]]
          for (let j = 0; j < 4; j++)
            for (let i = 0; i < 4; i++) {
              const color = colors[(b[p + 4 + j] >> (6 - i * 2)) & 3]
              put(x + (block & 1) * 4 + i, y + (block >> 1) * 4 + j, color)
            }
        }
      }
  } else if (format === 6) {
    // GX RGBA8 stores separate AR and GB planes for each 4x4 tile.
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4, p += 64) {
        for (let j = 0; j < 16; j++) {
          const k = p + j * 2
          put(x + (j & 3), y + (j >> 2), [b[k + 1], b[k + 32], b[k + 33], b[k]])
        }
      }
  } else if (format === 1 || format === 2) {
    // I8 and IA4 are used by the glows on items such as the Star Rod.
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 8) {
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 8; i++) {
            const raw = b[p++]
            const intensity = format === 1 ? raw : (raw & 15) * 17
            const alpha = format === 1 ? raw : (raw >> 4) * 17
            put(x + i, y + j, [intensity, intensity, intensity, alpha])
          }
      }
  } else if (format === 3) {
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4) {
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++) {
            const alpha = b[p++],
              value = b[p++]
            put(x + i, y + j, [value, value, value, alpha])
          }
      }
  } else if (format === 8 || format === 0) {
    const decode = palette && u(palette + 4) === 1 ? rgb565 : rgb5a3
    for (let y = 0; y < height; y += 8)
      for (let x = 0; x < width; x += 8) {
        for (let j = 0; j < 8; j++)
          for (let i = 0; i < 8; i++) {
            const index = i % 2 ? b[p++] & 15 : b[p] >> 4
            const value = index * 17
            put(x + i, y + j, palette ? decode(h(u(palette) + index * 2)) : [value, value, value, value])
          }
      }
  } else {
    check([4, 5, 9].includes(format))
    const tileWidth = format === 9 ? 8 : 4
    const decode = (format === 9 ? u(palette + 4) === 1 : format === 4) ? rgb565 : rgb5a3
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += tileWidth) {
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < tileWidth; i++) {
            const c = format === 9 ? h(u(palette) + b[p++] * 2) : h(p)
            if (format !== 9) p += 2
            put(x + i, y + j, decode(c))
          }
      }
  }
  // Kirby's Game & Watch body uses I4 for black-and-white shading.
  // Here black means opaque ink, unlike the usual intensity alpha mask.
  if (format === 0 && dat.ink) for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
  const decal = u(t + 4)
  const flags = decal && u(decal + 64)
  const overlay = flags === 0x10010 || (dat.item && (flags === 0x110010 || flags === 0x180010))
  // Subtractive intensity decals (turnip faces) mask the underlying color.
  if (dat.item && !base && (u(t + 64) & 0xf0000) === 0x80000) {
    for (let i = 0; i < pixels.length; i += 4) pixels[i] = pixels[i + 1] = pixels[i + 2] = 0
  }
  // A decal has its own UV set. Reflection maps use generated coordinates.
  return {
    pixels,
    width,
    height,
    wrapS: u(t + 52),
    wrapT: u(t + 56),
    scaleS: b[t + 60] / f(t + 28),
    scaleT: b[t + 61] / f(t + 32),
    offsetS: f(t + 40),
    offsetT: f(t + 44),
    decal: base && overlay ? readTexture(dat, decal, false) : null,
  }
}

// Pack the disc's many small textures together at import time. Padding
// prevents adjacent patches bleeding when sampling mip levels at distance.
function atlas(groups) {
  const tiles = []
  for (const { tile } of groups) {
    tiles.push(tile)
    if (tile.decal) tiles.push(tile.decal)
  }
  tiles.sort((a, b) => b.height - a.height)
  const padding = 4
  const area = tiles.reduce((n, t) => n + (t.width + 2 * padding) * (t.height + 2 * padding), 0)
  const width = Math.ceil(Math.max(Math.sqrt(area), ...tiles.map((t) => t.width + 2 * padding)) / 64) * 64
  let x = 0,
    y = 0,
    rowHeight = 0
  for (const tile of tiles) {
    if (x + tile.width + 2 * padding > width) {
      y += rowHeight
      x = rowHeight = 0
    }
    tile.x = x + padding
    tile.y = y + padding
    x += tile.width + 2 * padding
    rowHeight = Math.max(rowHeight, tile.height + 2 * padding)
  }
  const height = y + rowHeight
  check(width * height <= 4096 * 1024)
  const rgba = new Uint32Array(width * height)
  for (const tile of tiles) {
    const pixels = new Uint32Array(tile.pixels.buffer)
    tile.rect = [tile.x / width, tile.y / height, tile.width / width, tile.height / height]
    for (let j = -padding; j < tile.height + padding; j++) {
      const src = Math.min(tile.height - 1, Math.max(j, 0)) * tile.width
      const dest = (tile.y + j) * width + tile.x
      rgba.set(pixels.subarray(src, src + tile.width), dest)
      rgba.fill(pixels[src], dest - padding, dest)
      rgba.fill(pixels[src + tile.width - 1], dest + tile.width, dest + tile.width + padding)
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(rgba.buffer), width, height)
  map.colorSpace = THREE.SRGBColorSpace
  map.generateMipmaps = true
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

// Most fighters render with one draw call. A few have a separate translucent
// surface. Wrap each tile's UVs before looking up its rectangle in the atlas.
function lightShader(shader) {
  const varyings = `
    varying vec3 vFighterLight;
    varying vec4 vRect, vDecalRect;
    varying vec2 vWrap, vDecalUV;
  `
  shader.vertexShader =
    varyings +
    `
    attribute vec4 rect, decalRect;
    attribute vec2 wrapMode, decalUV;
  ` +
    shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
    vRect = rect;
    vDecalRect = decalRect;
    vWrap = wrapMode;
    vDecalUV = decalUV;
    vec3 n = normalize(transformedNormal);
    float light = dot(n, normalize(vec3(-0.46, 0.78, 0.56)));
    float rim = pow(1.0-clamp(abs(n.z),0.0,1.0), 3.0);
    vFighterLight = vec3(0.83, 0.83, 0.87) + vec3(0.47,0.45,0.39)*light + rim*0.22;`,
    )
  shader.fragmentShader =
    varyings +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
    vec2 uvTile = mix(clamp(vMapUv,0.,1.),fract(vMapUv),step(vec2(0.5),vWrap));
    uvTile=mix(uvTile,1.-abs(mod(vMapUv,2.)-1.),step(vec2(1.5),vWrap));
    vec4 texel=textureGrad(map,vRect.xy+uvTile*vRect.zw,dFdx(vMapUv)*vRect.zw,dFdy(vMapUv)*vRect.zw);
    if (vDecalRect.z > 0.) {
      vec4 decal = texture2D(map,vDecalRect.xy+clamp(vDecalUV,0.,1.)*vDecalRect.zw);
      texel.rgb = mix(texel.rgb,decal.rgb,decal.a);
    }
    diffuseColor *= texel;
    diffuseColor.rgb *= vFighterLight;`,
    )
}

// GX stores the vertex tints on e.g. blaster shots as packed RGBA6. The
// remaining item meshes also use RGBA4, RGB565 and byte color components.
function vertexColor({ b, h }, address, kind) {
  if (kind === 0) return rgb565(h(address))
  if (kind === 3) {
    const c = h(address)
    return [c >> 12, (c >> 8) & 15, (c >> 4) & 15, c & 15].map((v) => v * 17)
  }
  if (kind === 4) {
    const c = (h(address) << 8) | b[address + 2]
    return [c >> 18, (c >> 12) & 63, (c >> 6) & 63, c & 63].map((v) => (v * 255) / 63)
  }
  return [b[address], b[address + 1], b[address + 2], kind === 5 ? b[address + 3] : 255]
}

export function drawGroups(dat, parts, { joints, lookup }) {
  const { b, u, h, f } = dat
  const positions = [],
    normals = [],
    uv = [],
    decalUV = [],
    weights = [],
    boneIds = [],
    colors = []
  const tint = new THREE.Color()
  const groups = new Map()
  let index = 0
  for (let bone = 0; bone < joints.length; bone++) {
    for (let d = joints[bone].display; d; d = u(d + 4)) {
      check(index < 256)
      if (!parts.has(index++)) continue
      const material = u(d + 8)
      let t = u(material + 8)
      // Optional highlights use generated reflection coordinates.
      if (t && u(t + 64) & 15) t = 0
      const surface = u(material + 12)
      const flags = dat.item ? u(material + 4) : 0
      const textureFlags = dat.item && t ? u(t + 64) : 0
      const painted = !!(flags & 2)
      const color = t || !surface || painted ? 0xffffff : u(surface + 4) >>> 8
      const opacity = painted || (textureFlags & 0xf00000) === 0x200000 ? 1 : surface ? f(surface + 12) : 1
      // Some translucent layers use source alpha plus destination color
      // (the halo of a blaster shot) rather than ordinary alpha compositing.
      const pe = dat.item && u(material + 20)
      const additive = pe && b[pe + 4] === 1 && b[pe + 5] === 4 && b[pe + 6] === 1
      const blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending
      const transparent = opacity < 1 || !!(flags & 0x40000000) || !!additive
      const style = [opacity, transparent, blending].join(',')
      const key = t
        ? [u(u(t + 76)), u(t + 52), u(t + 56), h(t + 60), f(t + 40), f(t + 44), u(t + 4), style].join(',')
        : 'solid' + color + ',' + style
      if (!groups.has(key)) {
        check(groups.size < 96)
        const tile = t
          ? readTexture(dat, t)
          : {
              pixels: new Uint8Array([color >> 16, color >> 8, color, 255]),
              width: 1,
              height: 1,
              scaleS: 0,
              scaleT: 0,
              offsetS: 0,
              offsetT: 0,
              wrapS: 0,
              wrapT: 0,
            }
        groups.set(key, { tile, style, options: { opacity, transparent, blending }, indices: [] })
      }
      const { indices, tile } = groups.get(key)
      let count = 0
      for (let po = u(d + 12); po; po = u(po + 4)) {
        check(++count <= 256)
        const sets = []
        if ((h(po + 12) & 0x3000) === 0x2000) {
          for (let a = u(po + 20); u(a); a += 4) {
            check(sets.length < 10)
            const set = []
            for (let w = u(a); u(w); w += 8) {
              const id = lookup.get(u(w))
              check(id !== undefined && set.length < 24)
              set.push([id, f(w + 4)])
            }
            // Four skin weights fit the GPU vertex format. Keep the largest.
            if (set.length > 4) {
              set.sort((a, b) => b[1] - a[1])
              set.length = 4
              const sum = set.reduce((n, pair) => n + pair[1], 0)
              check(sum > 0)
              for (const pair of set) pair[1] /= sum
            }
            sets.push(set)
          }
        } else {
          sets.push([[bone, 1]])
        }
        const decl = []
        for (let a = u(po + 8); u(a) !== 255; a += 24) {
          check(decl.length < 20)
          decl.push({
            attr: u(a),
            type: u(a + 4),
            kind: u(a + 12),
            scale: 2 ** -b[a + 16],
            stride: h(a + 18),
            start: u(a + 20),
          })
        }
        let p = u(po + 16)
        const end = p + h(po + 14) * 32
        check(end <= b.length)
        while (p < end) {
          const op = b[p++] & 0xf8
          if (!op) continue
          const n = h(p),
            base = positions.length / 3
          p += 2
          check(base + n <= 100000)
          for (let i = 0; i < n; i++) {
            let set = sets[0],
              rgba,
              s = 0,
              v = 0,
              s2 = 0,
              v2 = 0
            const pos = new THREE.Vector3(),
              normal = new THREE.Vector3(0, 1, 0)
            for (const a of decl) {
              if (!a.type) continue
              if (a.type === 1) {
                if (a.attr === 0) set = sets[b[p] / 3]
                if (painted && a.attr === 11) rgba = vertexColor(dat, p, a.kind)
                p += a.attr === 11 ? [2, 3, 4, 2, 3, 4][a.kind] : 1
                continue
              }
              const addr = a.start + (a.type === 2 ? b[p] : h(p)) * a.stride
              p += a.type - 1
              const component = (j) => {
                if (a.kind === 0) return b[addr + j] * a.scale
                if (a.kind === 1) return dat.view.getInt8(addr + j) * a.scale
                if (a.kind === 2) return h(addr + 2 * j) * a.scale
                if (a.kind === 3) return dat.view.getInt16(addr + 2 * j) * a.scale
                return f(addr + 4 * j)
              }
              if (a.attr === 9) pos.set(component(0), component(1), component(2))
              if (painted && a.attr === 11) rgba = vertexColor(dat, addr, a.kind)
              if (a.attr === 10 || (dat.item && a.attr === 25))
                normal.set(component(0), component(1), component(2))
              if (a.attr === 14) {
                s2 = component(0)
                v2 = component(1)
              }
              if (a.attr === 13) {
                s = component(0)
                v = component(1)
              }
            }
            check(set && set.length)
            // Rigid points are joint-local. Blended points are already in bind space.
            if (set.length === 1) {
              const bind = joints[set[0][0]].bind
              pos.applyMatrix4(bind)
              normal.transformDirection(bind)
            }
            positions.push(pos.x, pos.y, pos.z)
            dat.vertexParts?.push(index - 1)
            if (dat.item) {
              if (rgba) {
                tint.setRGB(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255, THREE.SRGBColorSpace)
                colors.push(tint.r, tint.g, tint.b, rgba[3] / 255)
              } else if ((textureFlags & 0xf0000) === 0x40000 && surface) {
                tint.setHex(u(surface + 4) >>> 8)
                colors.push(tint.r, tint.g, tint.b, 1)
              } else colors.push(1, 1, 1, 1)
            }
            normals.push(normal.x, normal.y, normal.z)
            uv.push(
              (s - tile.offsetS) * tile.scaleS,
              (v - tile.offsetT) * tile.scaleT - (tile.wrapT === 2 ? 1 : 0),
            )
            decalUV.push(s2, v2)
            for (let k = 0; k < 4; k++) {
              boneIds.push(set[k]?.[0] || 0)
              weights.push(set[k]?.[1] || 0)
            }
          }
          // GX front faces use clockwise winding.
          const tri = (a, b, c) => indices.push(base + a, base + c, base + b)
          if (op === 0x80)
            for (let i = 0; i + 3 < n; i += 4) {
              tri(i, i + 1, i + 2)
              tri(i, i + 2, i + 3)
            }
          if (op === 0x90) for (let i = 0; i + 2 < n; i += 3) tri(i, i + 1, i + 2)
          if (op === 0x98) for (let i = 0; i + 2 < n; i++) tri(i + (i & 1), i + 1 - (i & 1), i + 2)
          if (op === 0xa0) for (let i = 1; i + 1 < n; i++) tri(0, i, i + 1)
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry(),
    indices = [],
    materials = []
  const batches = new Map()
  const tiles = [...groups.values()]
  check(tiles.length)
  const map = atlas(tiles)
  const rect = new Float32Array(uv.length * 2)
  const decalRect = new Float32Array(uv.length * 2)
  const wrapMode = new Uint8Array(uv.length)
  for (const { tile, style, options, indices: points } of tiles) {
    if (!batches.has(style)) batches.set(style, { options, batch: [] })
    const { batch } = batches.get(style)
    for (const n of points) {
      batch.push(n)
      rect.set(tile.rect, n * 4)
      if (tile.decal) decalRect.set(tile.decal.rect, n * 4)
      wrapMode[n * 2] = tile.wrapS
      wrapMode[n * 2 + 1] = tile.wrapT
    }
  }
  for (const { options, batch } of batches.values()) {
    const mat = new THREE.MeshBasicMaterial({
      map,
      ...options,
      alphaTest: 0.3,
      vertexColors: !!dat.item,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    mat.onBeforeCompile = lightShader
    geometry.addGroup(indices.length, batch.length, materials.length)
    for (const i of batch) indices.push(i)
    materials.push(mat)
  }
  geometry.setAttribute('decalUV', new THREE.Float32BufferAttribute(decalUV, 2))
  geometry.setAttribute('rect', new THREE.BufferAttribute(rect, 4))
  geometry.setAttribute('decalRect', new THREE.BufferAttribute(decalRect, 4))
  geometry.setAttribute('wrapMode', new THREE.BufferAttribute(wrapMode, 2))
  check(indices.length > 0)
  geometry.setIndex(indices)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  if (dat.item) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(boneIds, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
  return { geometry, materials }
}

// FigaTree streams are little-endian inside a big-endian archive. Each run
// header packs a 4-bit interpolation mode and a variable-length repeat count.
export function readCurve({ view, b, h, u }, track, linked = false) {
  // Items store the same stream in linked HSD_FObjDesc records. Fighter
  // FigaTrees use smaller headers with 16-bit lengths and start frames.
  let p = u(track + (linked ? 16 : 8)),
    time = -(linked ? view.getFloat32(track + 8) : view.getInt16(track + 2))
  const end = p + (linked ? u(track + 4) : h(track))
  const quant = b[track + (linked ? 13 : 5)],
    derivative = b[track + (linked ? 14 : 6)],
    keys = []
  check(end <= b.length)
  function packed() {
    let v = 0,
      shift = 0
    do {
      check(p < end && shift < 28)
      v |= (b[p] & 127) << shift
      shift += 7
    } while (b[p++] & 128)
    return v
  }
  function number(fmt) {
    const at = p
    p += fmt === 0 ? 4 : fmt >= 96 ? 1 : 2
    check(p <= end)
    if (!fmt) return view.getFloat32(at, true)
    const bits = fmt >> 5
    const n =
      bits === 1
        ? view.getInt16(at, true)
        : bits === 2
          ? view.getUint16(at, true)
          : bits === 3
            ? view.getInt8(at)
            : b[at]
    return n * 2 ** -(fmt & 31)
  }
  while (p < end) {
    const group = packed(),
      mode = group & 15
    check(mode >= 1 && mode <= 6 && group >> 4 < 2048)
    for (let i = 0; i <= group >> 4; i++) {
      // A slope-only opcode changes the previous key's outgoing tangent.
      if (mode === 5) {
        const slope = number(derivative)
        if (keys.length) keys[keys.length - 1].slope = slope
        continue
      }
      const value = number(quant),
        slope = mode === 4 ? number(derivative) : 0
      check(Number.isFinite(value) && Number.isFinite(slope) && keys.length < 2048)
      keys.push({ mode, time, value, slope, incoming: slope })
      if (p < end) time += packed()
    }
  }
  check(keys.length)
  return keys
}

export function sample(keys, frame) {
  let i = 0
  while (i + 1 < keys.length && keys[i + 1].time <= frame) i++
  const a = keys[i],
    b = keys[i + 1]
  if (!b || a.mode === 1 || a.mode === 6 || frame <= a.time) return a.value
  const duration = b.time - a.time,
    t = (frame - a.time) / duration
  if (a.mode === 2) return a.value + (b.value - a.value) * t
  const smooth = t * t * (3 - 2 * t)
  return (
    a.value + (b.value - a.value) * smooth + duration * t * (1 - t) * ((1 - t) * a.slope - t * b.incoming)
  )
}

const clips = {
  Wait1: 'idle',
  Wait: 'idle',
  Run: 'run',
  JumpF: 'jump',
  Fall: 'fall',
  DamageN2: 'hit',
  GuardOn: 'shield',
  EscapeF: 'dodge',
  Attack11: 'attack',
  AttackS4S: 'special',
  AttackS4: 'special',
  AttackS41: 'special',
  AttackS3S: 'attackSide',
  AttackS31: 'attackSide',
  AttackS3: 'attackSide',
  AttackHi3: 'attackUp',
  AttackLw3: 'attackDown',
  AttackHi4: 'specialUp',
  AttackLw4: 'specialDown',
  AttackDash: 'specialSide',
  Catch: 'grab',
  CatchWait: 'holding',
  CaptureWaitHi: 'held',
  ThrowF: 'throw',
  ThrowHi: 'throwUp',
  ThrowLw: 'throwDown',
}

function readAnimations(bytes, joints, id, metadata, leader) {
  const bank = new Map(),
    byName = new Map()
  const actions = new Map()
  let p = 0
  while (p + 32 <= bytes.length) {
    if (!(bytes[p] || bytes[p + 1] || bytes[p + 2] || bytes[p + 3])) break
    const offset = p
    const dat = archive(bytes, p)
    const { f, root, size, name } = dat
    p += (size + 31) & ~31
    const clipName = name.match(/_ACTION_(\w+)_figatree$/)?.[1]
    if (!clipName) continue
    const duration = f(root + 8)
    if (!Number.isFinite(duration) || duration <= 0) continue
    // All states sharing a motion also share its lazily decoded curves.
    const entry = { clip: clipName, duration, dat, jointCount: joints.length, channels: null }
    bank.set(offset, entry)
    byName.set(clipName, entry)
    check(bank.size <= 768)
    let action = Object.hasOwn(clips, clipName) ? clips[clipName] : undefined
    if (id === 'Ca') {
      if (action === 'special') continue
      if (clipName === 'SpecialN') action = 'special'
    }
    // Choose an unarmed clip when the side smash expects a separate item.
    if (id === 'Pe' || id === 'Ns' || id === 'Lc') {
      if (clipName === 'AttackDash') action = 'special'
      if (clipName === (id === 'Pe' ? 'SpecialSJump' : 'SpecialS')) action = 'specialSide'
    }
    if (!action || actions.has(action)) continue
    actions.set(action, entry)
  }
  if (leader) {
    // Nana shares her leader's normal actions. Her own AJ archive
    // supplies only the eight partner side and up special clips.
    const clips = new Map(leader.byName)
    const special = new Map()
    const table = metadata.u(metadata.root + 12)
    for (let index = 313; index <= 320; index++) {
      const offset = metadata.u(table + index * 24 + 4)
      const entry = bank.get(offset)
      check(entry)
      const clip = 'Nana' + entry.clip
      clips.set(clip, entry)
      special.set(index, { clip, index, duration: entry.duration })
    }
    return {
      ...leader,
      byName: clips,
      animation: (index) => special.get(index) || leader.animation(index),
      sample(action, direction, frame) {
        const motion = special.get(action - ANIMATION)
        return motion
          ? { motion, frame: Math.max(0, Math.min(motion.duration, frame)) }
          : leader.sample(action, direction, frame)
      },
    }
  }
  check(actions.size === 21)
  const native = makeMoves(metadata, bank, id)
  check(native.move(POSE.idle))
  return { actions, byName, ...native }
}

function readChannels(dat, jointCount, id) {
  const { u, b, root } = dat
  const fields = [null, 0, 1, 2, null, 6, 7, 8, 3, 4, 5]
  const channels = []
  const counts = u(root + 12)
  let offset = u(root + 16)
  for (let j = 0; j < jointCount && b[counts + j] !== 255; j++) {
    const n = b[counts + j]
    check(n <= 12)
    for (let k = 0; k < n; k++, offset += 12) {
      const field = fields[b[offset + 4]]
      // The server moves the character. Mewtwo's extra helper joint
      // puts the root step on joint 2 instead of joint 1.
      if (field == null || j < (id === 'Mt' ? 3 : 2)) continue
      channels.push({ j, field, keys: readCurve(dat, offset) })
    }
  }
  return channels
}

// Align each fighter's visible extension with the server's contact tick.
// Columns correspond to neutral jab and special, then up/down/side tilts,
// up/down/side specials and catch. Use the initial extension for multi-hits.
const contactFrames = {
  Fx: [3, 14, 8, 8, 7, 11, 6, 4, 9],
  Mr: [2.5, 13, 9, 5, 6, 10, 6, 9, 10],
  Ca: [4, 55, 16, 11, 12, 27, 19, 10, 12],
  Pk: [2.5, 16, 10, 7, 5, 14, 12, 8, 10],
  Lg: [2.5, 13, 7, 5, 6, 10, 6, 4, 10],
  Dk: [5, 22, 9, 7, 10, 15, 13, 9, 8],
  Fc: [3, 14, 8, 8, 7, 12, 6, 4, 8],
  Pr: [5.5, 15, 10, 11, 7, 8, 9, 10, 7],
  Kb: [4, 13, 5, 5, 6, 18, 14, 16, 6],
  Kp: [8, 31, 9, 14, 12, 19, 26, 14, 8],
  Lk: [6.5, 15.5, 11, 14, 26, 13, 9, 8, 23],
  Ms: [5.5, 11.5, 8, 8, 9, 13, 6, 14, 6],
  Mt: [9, 18, 9, 6, 6, 9, 19, 11, 9],
  Ns: [3.5, 7.5, 14, 4, 9, 12, 14, 21, 9],
  Pe: [2.5, 6, 16, 12, 7, 16, 7, 7, 6],
  Ss: [4, 12, 14, 9, 8, 19, 7, 10, 17],
  Ys: [3, 14, 10, 8, 6, 14, 6, 8, 27],
  Zd: [11, 16, 17, 5, 12, 14, 4, 9, 13],
  Sk: [2, 12, 5, 5, 5, 12, 5, 6, 6],
  Cl: [6, 15.5, 11, 14, 21, 13, 9, 8, 23],
  Dr: [2.5, 12, 9, 5, 6, 10, 6, 9, 12],
  Fe: [6.5, 13, 10, 9, 10, 15, 7, 16, 6],
  Pc: [2.5, 16, 10, 7, 5, 10, 14, 8, 11],
  Gn: [4, 15.5, 75, 11, 12, 27, 19, 10, 8],
  Gw: [4, 12, 9, 6, 13, 24, 15, 6, 7],
  Pp: [4, 14, 8, 8, 7, 16, 10, 11, 7],
  Wf: [3, 15, 8, 8, 6, 11, 8, 4, 8],
  Dd: [3, 17, 9, 4, 11, 39, 6, 10, 7],
  Lz: [5, 29, 9, 14, 11, 25, 32, 10, 5],
  Lc: [3, 12, 11, 3, 7, 20, 9, 21, 23],
  Sn: [3, 12, 18, 6, 9, 18, 11, 16, 6],
  De: [12, 46, 10, 8, 27, 22, 14, 23, 6],
  Ts: [3, 12, 10, 7, 17, 22, 7, 15, 6],
}

// Server animation lengths and strike ticks, at sixty ticks per second.
const timings = {
  attack: [18, 4, 0],
  attackUp: [20.4, 5, 2],
  attackDown: [22.2, 6, 3],
  attackSide: [21, 6, 4],
  special: [32.4, 12, 1],
  specialUp: [33, 5, 5],
  specialDown: [37.2, 12, 6],
  specialSide: [33, 10, 7],
  grab: [24, 6, 8],
}

function actionKey(action, seconds, direction) {
  if (action === 'grab' && seconds >= 0.4) return 'holding'
  if (action !== 'attack' && action !== 'special' && action !== 'throw') return action
  if (direction === 1) return action + 'Up'
  if (direction === -1) return action + 'Down'
  if (direction === 2 && action !== 'throw') return action + 'Side'
  return action
}

function frameFor(id, action, seconds, duration) {
  if (action === 'holding') return ((seconds - 0.4) * 60) % duration
  if (action === 'held' || action === 'idle' || action === 'run' || action === 'fall')
    return (seconds * 60) % duration
  if (Object.hasOwn(timings, action)) {
    const [total, impact, column] = timings[action]
    const tick = seconds * 60
    const strike = Math.min(duration, contactFrames[id === 'Nn' ? 'Pp' : id][column])
    if (tick < impact) return (strike * tick) / impact
    const recovery = Math.min(1, (tick - impact) / (total - impact))
    return strike + (duration - strike) * recovery
  }
  if (action.startsWith('throw')) return duration * Math.min(1, seconds / 0.32)
  if (action === 'dodge') return duration * Math.min(1, seconds / 0.25)
  return Math.min(duration, seconds * 60)
}

const capeBase = { Ms: 44, Fe: 46, Gn: 37 }

function samplePose(id, bank, joints, values, action, time, moveDir) {
  const native = typeof action === 'number'
  let clip, frame
  if (native) {
    const state = bank.sample(action, moveDir, time)
    clip = bank.byName.get(state.motion.clip)
    frame = state.frame
  } else {
    // Arena and menus use seconds and align to their own server clock.
    const key = actionKey(action, time, moveDir)
    clip = bank.actions.get(key) || bank.actions.get('idle')
    frame = frameFor(id, key, time, clip.duration)
  }
  clip.channels ??= readChannels(clip.dat, clip.jointCount, id)
  const seconds = native ? time / 60 : time
  const idle =
    action === POSE.idle || action === 'idle' || (action >= ANIMATION && clip.clip.startsWith('Wait'))
  const moving =
    action === POSE.run || action === 'run' || (action >= ANIMATION && clip.clip.startsWith('Run'))
  const cape = capeBase[id]
  for (let i = 0; i < joints.length; i++) {
    const initial = joints[i].initial
    for (let j = 0; j < 9; j++) values[i][j] = initial[j]
  }
  for (const { j, field, keys } of clip.channels) values[j][field] = sample(keys, frame)
  // The native engine simulates the tie after animation. Keep its chain
  // hanging from the collar in torso space instead of through the chin.
  if (id === 'Dk') {
    values[66][0] = 0.3 + 0.035 * Math.sin(seconds * 6)
    for (let i = 67; i <= 70; i++) values[i][0] = 0.08
  }
  if (id === 'Pe' && idle) {
    // Keep the skirt spread around the hips at rest.
    for (let k = 19; k < 62; k += 6) values[k][0] -= 0.28
  }
  if (id === 'Sn' && (native || action === 'attack' || action === 'special')) {
    // Preserve the punch stretch without compounding the glove's
    // enlargement down every finger of Three's hierarchical skeleton.
    for (const palm of [26, 42]) {
      for (let k = palm - 2; k <= palm + 11; k++) {
        for (let axis = 3; axis <= 5; axis++) {
          values[k][axis] = Math.min(values[k][axis], k > palm ? 1 : 1.28)
        }
      }
    }
  }
  // The native game moves the cape after applying the character's pose.
  // Add a travelling ripple down the centre and both side chains.
  if (cape && (moving || idle)) {
    const phase = seconds * (moving ? 13 : 4)
    for (let i = 0; i < 3; i++) {
      const k = cape + i * 5
      if (moving && id !== 'Gn') values[k + 1][0] -= 0.26
      for (let j = 1; j < 4; j++) {
        values[k + j][0] += (moving ? 0.16 : 0.038) * Math.sin(phase - 1.35 * j + 0.25 * i)
      }
    }
  }
}

// A fighter's script can address either a model-specific joint or a common
// body part. PlCo.dat maps body parts to joints in internal fighter order.
const partsOrder =
  'Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp Nn Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe Wf Dd Lz Lc Sn De Ts'.split(
    ' ',
  )
async function commonParts(read, id, jointCount) {
  try {
    const { root, u, b } = archive(await read('PlCo.dat'))
    const offset = partsOrder.indexOf(id) * 4
    const parts = u(u(root + 16) + offset)
    const start = u(parts + 4)
    const count = u(parts + 8)
    if (!start || !count || count > 180) return null
    // The native parts list reserves slots for attached objects. Kirby,
    // for instance, has gaps between the joints stored in his model.
    const extra = u(u(root + 20) + offset)
    const reserved = new Set()
    if (extra && u(extra + 4) <= 32) {
      const list = u(extra)
      for (let i = 0; i < u(extra + 4); i++) reserved.add(b[list + i * 4])
    }
    const indices = []
    let dense = 0
    for (let i = 0; i < count; i++) indices[i] = reserved.has(i) ? -1 : dense++
    // The compact Akaneia overlay retains the retail common table.
    // Expanded fighters replace unrelated retail slots in that table.
    if (dense !== jointCount) return null
    return { parts: b.slice(start, start + 54), indices }
  } catch {
    // Older saved sets may contain only the individual fighter archives.
  }
  return null
}

// Reuse the exact pose sampler for collision queries between render frames.
// Evaluate only bones in the ancestor chain. The four hitboxes of a move
// commonly share a hand or foot and almost all of the same parents.
function jointSampler(id, bank, joints, mapping, scale) {
  const values = joints.map((j) => j.initial.slice())
  const matrices = joints.map(() => new THREE.Matrix4())
  const ready = new Uint8Array(joints.length)
  const rotation = new THREE.Euler(),
    quaternion = new THREE.Quaternion()
  const position = new THREE.Vector3(),
    stretch = new THREE.Vector3()
  let lastPose, lastDir, lastFrame
  function matrix(i) {
    const m = matrices[i]
    if (!ready[i]) {
      const v = values[i]
      quaternion.setFromEuler(rotation.set(v[0], v[1], v[2], 'ZYX'))
      m.compose(position.fromArray(v, 6), quaternion, stretch.fromArray(v, 3))
      const parent = joints[i].parent
      if (parent >= 0) m.premultiply(matrix(parent))
      ready[i] = 1
    }
    return m
  }
  return function joint(pose, direction, frame, bone, x = 0, y = 0, z = 0, common = false) {
    if (common) bone = mapping ? mapping.parts[bone] : bone === 4 ? 4 : null
    if (mapping) bone = mapping.indices[bone]
    if (!Number.isInteger(bone) || bone < 0 || bone >= joints.length || !Number.isFinite(frame)) return null
    if (pose !== lastPose || direction !== lastDir || frame !== lastFrame) {
      samplePose(id, bank, joints, values, pose, frame, direction)
      ready.fill(0)
      lastPose = pose
      lastDir = direction
      lastFrame = frame
    }
    const transform = matrix(bone)
    position.set(x, y, z).applyMatrix4(transform).multiplyScalar(scale)
    return [position.z, position.y, position.x]
  }
}

// High-detail Game & Watch meshes include the chair, hammers, key,
// frying pan and the alternate faces. Some low-detail DObjs are not
// hidden by the live action script, so use only the high-detail table.
function watchParts(metadata) {
  const { u, b, root } = metadata
  const desc = u(root + 8)
  const table = u(u(desc + 4))
  const all = new Set()
  const idle = new Uint16Array(8).fill(0xffff)
  check(u(desc) <= 12)
  for (let i = 0; i < u(desc); ++i) {
    const count = u(table + i * 8)
    check(count <= 32)
    for (let k = 0; k < count; k++) {
      const group = u(table + i * 8 + 4) + k * 8
      const parts = u(group + 4)
      check(u(group) <= 128)
      for (let j = 0; j < u(group); ++j) {
        const part = b[parts + j]
        check(part < 128)
        all.add(part)
        if (((i === 0 || i === 3) && !k) || (i === 2 && k === 1)) idle[part >> 4] &= ~(1 << (part % 16))
      }
    }
  }
  return { all, idle, vertices: [] }
}

function watchGeometry(mesh, watch) {
  // The different costume colors use the same authored silhouettes.
  // Only rewrite the short index buffer when a scripted prop changes.
  const original = mesh.geometry
  const geometry = (mesh.geometry = original.clone())
  const { index } = geometry
  index.setUsage(THREE.DynamicDrawUsage)
  let last
  return function parts(mask) {
    if (mask?.length !== 8) mask = watch.idle
    if (last && last.every((word, i) => word === mask[i])) return
    last = mask.slice()
    let n = 0
    for (const v of original.index.array) {
      const part = watch.vertices[v]
      if (!(mask[part >> 4] & (1 << (part % 16)))) index.array[n++] = v
    }
    index.needsUpdate = true
    geometry.setDrawRange(0, n)
  }
}

// The native palette includes a translucent outline to preserve the
// silhouette against dark scenery. Expand the skinned back faces in screen
// space so it stays narrow as Lakitu moves away from the player.
function watchOutline(mesh, metadata) {
  const rgba = metadata.u(metadata.u(metadata.root + 4) + 0x14)
  const material = new THREE.MeshBasicMaterial({
    color: rgba >>> 8,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vec2 dir = transformedNormal.xy;
      dir /= max(length(dir), .01);
      gl_Position.xy += dir * vec2(.002, .0034) * gl_Position.w;
      gl_Position.z += .003 * gl_Position.w;
    `,
    )
  }
  const line = new THREE.SkinnedMesh(mesh.geometry, material)
  line.frustumCulled = false
  line.bind(mesh.skeleton, new THREE.Matrix4())
  line.onBeforeRender = () => {
    material.opacity = ((rgba & 255) / 255) * mesh.material[0].opacity
  }
  mesh.add(line)
  return material
}

function buildModel(id, dat, metadata, skeletonData, bank, index, size, hat) {
  const { joints } = skeletonData
  check(id !== 'Dk' || joints.length >= 71)
  const visible = visibleParts(metadata, id, index)
  // The main model has fourteen parts before the independent hat pieces.
  if (hat) for (const part of hat.parts) visible.add(14 + part)
  const watch = id === 'Gw' ? watchParts(metadata) : null
  const { geometry, materials } = watch
    ? drawGroups({ ...dat, vertexParts: watch.vertices }, watch.all, skeletonData)
    : drawGroups(dat, visible, skeletonData)
  if (watch) {
    const palette = metadata.u(metadata.root + 4) + 4
    check(materials.length === 1)
    materials[0].color.setHex(metadata.u(palette + index * 4) >>> 8)
  }
  const club = id === 'Pe' ? drawGroups(dat, visibleParts(metadata, id, index, 3), skeletonData) : null
  const cape = capeBase[id]
  check(!cape || cape + 14 < joints.length)
  check(id !== 'Pe' || joints.length > 62)
  check(id !== 'Sn' || joints.length > 53)
  function create(adventure = false) {
    const object = new THREE.Group()
    const mesh = new THREE.SkinnedMesh(geometry, materials)
    const parts = watch ? watchGeometry(mesh, watch) : null
    parts?.()
    const bones = joints.map(() => new THREE.Bone())
    const values = joints.map((j) => j.initial.slice())
    for (let i = 0; i < joints.length; i++) {
      const parent = joints[i].parent
      const node = parent < 0 ? mesh : bones[parent]
      node.add(bones[i])
    }
    const rig = new THREE.Skeleton(
      bones,
      joints.map((j) => j.inverse),
    )
    mesh.bind(rig, new THREE.Matrix4())
    object.add(mesh)
    const line = watch ? watchOutline(mesh, metadata) : null
    let prop
    if (club && adventure) {
      prop = new THREE.SkinnedMesh(club.geometry, club.materials)
      prop.bind(rig, new THREE.Matrix4())
      prop.frustumCulled = false
      mesh.add(prop)
    }

    function pose(action, time = 0, moveDir = 0) {
      if (prop)
        prop.visible = (action === POSE.smash && Math.abs(moveDir) !== 1) || action === ANIMATION + 298
      samplePose(id, bank, joints, values, action, time, moveDir)
      for (let i = 0; i < bones.length; i++) {
        const v = values[i],
          bone = bones[i]
        bone.rotation.set(v[0], v[1], v[2], 'ZYX')
        bone.scale.set(v[3], v[4], v[5])
        bone.position.set(v[6], v[7], v[8])
      }
    }
    pose('idle', 0)
    if (!adventure && !size.scale) {
      mesh.updateMatrixWorld(true)
      if (watch) {
        // Hidden props extend beyond the idle silhouette.
        const point = new THREE.Vector3()
        mesh.boundingBox = new THREE.Box3()
        for (let i = 0; i < mesh.geometry.drawRange.count; ++i)
          mesh.boundingBox.expandByPoint(mesh.getVertexPosition(mesh.geometry.index.getX(i), point))
      } else mesh.computeBoundingBox()
      const bounds = mesh.boundingBox
      check(bounds.max.y > bounds.min.y)
      size.scale = 1.7 / (bounds.max.y - bounds.min.y)
      size.offset = -bounds.min.y * size.scale
    }
    // The original campaign maps ten SM64 units to each Melee unit.
    // Retain each fighter's authored proportions and origin in that mode.
    const scale = adventure ? size.native : size.scale
    const offset = adventure ? 0 : size.offset
    mesh.scale.setScalar(scale)
    mesh.position.y = offset
    // A dynamic box would require CPU skinning every vertex. Give all
    // clips room to extend, while skipping actors behind the camera.
    mesh.boundingSphere = adventure
      ? new THREE.Sphere(new THREE.Vector3(0, 8, 0), 60)
      : new THREE.Sphere(new THREE.Vector3(0, (0.85 - offset) / scale, 0), 5 / scale)
    return {
      object,
      pose,
      parts,
      dispose() {
        line?.dispose()
        if (watch) mesh.geometry.dispose()
        rig.dispose()
      },
    }
  }
  // Instances only own their pose. Release the shared GPU data on file reset.
  create.dispose = () => {
    for (const group of [{ geometry, materials }, club]) {
      if (!group) continue
      group.geometry.dispose()
      group.materials[0].map.dispose()
      for (const material of group.materials) material.dispose()
    }
  }
  return create
}

// Alternate costumes may have their own geometry, bind poses and props.
// All colors of one fighter share the decoded action curves. Keep a model
// alive while any player uses it, then release its GPU resources promptly.
export async function loadFighter(read, id, leader) {
  const variants = costumes(id, true)
  check(variants.length)
  const [model, data, animationBank] = await Promise.all(
    ['Nr', '', 'AJ'].map((suffix) => read('Pl' + id + suffix + '.dat')),
  )
  const primary = archive(model)
  const skeleton = readJoints(primary)
  const metadata = archive(data)
  const bank = readAnimations(animationBank, skeleton.joints, id, metadata, leader)
  const size = { native: metadata.f(metadata.u(metadata.root) + 0x8c) }
  check(size.native > 0 && size.native < 4)
  const parts = await commonParts(read, id, skeleton.joints.length)
  const base = buildModel(id, primary, metadata, skeleton, bank, 0, size)
  const models = new Map()
  let closed = false

  function release(entry) {
    if (--entry.users > 0) return
    models.delete(entry.index)
    entry.create?.dispose()
  }

  function acquire(index) {
    const current = models.get(index)
    if (current) {
      current.users++
      return current
    }
    const entry = { index, users: 1 }
    models.set(index, entry)
    entry.loading = (async () => {
      const name = 'Pl' + id + (id === 'Gw' ? 'Nr' : variants[index].id) + '.dat'
      const bytes = await read(name, false)
      if (id === 'Kb') await cacheCopies(read, variants[index].id)
      if (!entry.users || closed) return
      const dat = archive(bytes)
      const hat = id === 'Pr' ? puffHat(dat, metadata, index) : null
      const rig = readJoints(dat, hat)
      check(rig.joints.length >= skeleton.joints.length)
      entry.create = buildModel(id, dat, metadata, rig, bank, index, size, hat)
    })()
    return entry
  }

  function create(index = 0, adventure = false) {
    if (!index || !Number.isInteger(index) || !variants[index]) return base(adventure)
    const entry = acquire(index)
    const initiallyLoaded = !!entry.create
    let current = (entry.create || base)(adventure)
    const object = current.object
    let disposed = false
    let action = 'idle',
      time = 0,
      direction = 0
    const ready = entry.loading
      .then(() => {
        if (disposed || closed || !entry.create) return false
        if (!initiallyLoaded) {
          const next = entry.create(adventure)
          next.pose(action, time, direction)
          current.dispose()
          object.clear()
          object.add(next.object.children[0])
          current = next
        }
        return true
      })
      .catch(() => false) // A retail peer can lack an Akaneia color.
    return {
      object,
      ready,
      parts: (mask) => current.parts?.(mask),
      pose(next, seconds, moveDir) {
        action = next
        time = seconds
        direction = moveDir
        current.pose(action, time, direction)
      },
      dispose() {
        if (disposed) return
        disposed = true
        current.dispose()
        release(entry)
      },
    }
  }
  if (id === 'Pp') {
    // Saved imports from before native mode may lack Nana's archives.
    try {
      create.partner = await loadFighter(read, 'Nn', bank)
    } catch {
      create.partner = null
    }
  }
  create.move = bank.move
  create.animation = bank.animation
  create.joint = jointSampler(id, bank, skeleton.joints, parts, size.native)
  create.shield = metadata.f(metadata.u(metadata.root) + 0x90) * size.native
  const shieldBone = metadata.b[metadata.u(metadata.root + 8) + 17]
  create.shieldCenter = () => create.joint(POSE.shield, 0, 100, shieldBone)
  create.dispose = () => {
    if (closed) return
    closed = true
    for (const entry of models.values()) {
      entry.create?.dispose()
      entry.create = null
    }
    models.clear()
    create.partner?.dispose()
    base.dispose()
  }
  return create
}

// Most copied powers have an accessory whose root tracks Kirby's head.
// Five powers carry a complete alternate body instead. The head accessories
// on those models insert joints between the shared torso and limb chains.
export function makeCopyModel(cache, kind, color, body) {
  if (!cache || !Number.isInteger(kind) || kind < 0 || kind >= 27 || kind === 4) return
  const id = partsOrder[kind === 11 ? 10 : kind]
  const source = cache.get('PlKbCp' + id + '.dat')
  if (!source) return
  const metadata = archive(source)
  const replace = ['Dk', 'Pr', 'Mt', 'Fc', 'Gw'].includes(id)
  const variant = costumes('Kb', true)[color]?.id || 'Nr'
  const model = replace
    ? archive(cache.get('PlKb' + variant + 'Cp' + id + '.dat') || cache.get('PlKbNrCp' + id + '.dat'))
    : { ...metadata, root: metadata.u(metadata.root) }
  if (id === 'Gw') model.ink = true
  const data = readJoints(model)
  const { joints } = data
  const original = body.skeleton.bones
  check(original.length >= 46 && joints.length >= (replace ? 31 : 1))
  const visible = visibleParts(metadata, 'Kb', 0, -1, metadata.root + (replace ? 0 : 4))
  const { geometry, materials } = drawGroups(model, visible, data)
  const mesh = new THREE.SkinnedMesh(geometry, materials)
  mesh.frustumCulled = false
  const bones = joints.map(() => new THREE.Bone())
  const animated = []
  for (let i = 0; i < joints.length; ++i) {
    const { parent, initial: v } = joints[i]
    const bone = bones[i]
    const node = parent < 0 ? mesh : bones[parent]
    node.add(bone)
    if (!replace && !i) continue
    bone.rotation.set(v[0], v[1], v[2], 'ZYX')
    bone.scale.set(v[3], v[4], v[5])
    bone.position.set(v[6], v[7], v[8])
    if (replace && (i < 7 || i >= joints.length - 24))
      animated.push([bone, original[i < 7 ? i : i + 46 - joints.length]])
  }
  mesh.bind(
    new THREE.Skeleton(
      bones,
      joints.map((j) => j.inverse),
    ),
    new THREE.Matrix4(),
  )
  if (replace) {
    body.parent.add(mesh)
    mesh.scale.copy(body.scale)
    body.visible = false
  } else original[6].add(mesh)
  return {
    mesh,
    pose() {
      for (const [bone, source] of animated) {
        bone.position.copy(source.position)
        bone.scale.copy(source.scale)
        bone.quaternion.copy(source.quaternion)
      }
    },
    dispose() {
      if (replace) body.visible = true
      mesh.removeFromParent()
      mesh.skeleton.dispose()
      geometry.dispose()
      materials[0].map.dispose()
      for (const material of materials) material.dispose()
    },
  }
}
