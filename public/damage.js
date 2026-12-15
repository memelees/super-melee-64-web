// The local player's HUD follows Super Melee 64's ifstatus.c and m3d_party.c.
// Retail stock animation uses the character-select order. Akaneia uses
// internal fighter IDs and leaves an empty frame for Nana.
const retail = 'Ca Dk Fx Gw Kb Kp Lk Lg Mr Ms Mt Ns Pe Pk Pp Pr Ss Ys Zd Fc Cl Dr Fe Pc Gn Sk'.split(' ')
const internal =
  'Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp - Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe Wf Dd Lz Lc Sn De Ts'.split(
    ' ',
  )
const series = [
  6, 2, 0, 1, 5, 6, 13, 13, 8, 6, 4, 4, 9, 10, 12, 9, 9, 6, 7, 13, 13, 6, 2, 9, 3, 13, 7, 2, 1, 9, 8, 17, 5,
  17,
]

function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

// Follow the scene's first material animation down to its texture tables.
function readArt(bytes) {
  const head = new DataView(bytes.buffer, bytes.byteOffset, 32)
  const d = new DataView(bytes.buffer, bytes.byteOffset + 32, bytes.length - 32)
  const u = (p) => d.getUint32(p),
    h = (p) => d.getUint16(p),
    b = (p) => d.getUint8(p)
  const table = head.getUint32(4) + head.getUint32(8) * 4
  const count = head.getUint32(12)
  if (count > 64) throw Error('Invalid HUD archive')
  const names = table + 8 * (count + head.getUint32(16))
  const symbols = new Map()
  const decoder = new TextDecoder()
  for (let i = table; i < table + 8 * count; i += 8) {
    const p = 32 + names + u(i + 4)
    const str = bytes.subarray(p, p + 48)
    symbols.set(decoder.decode(str.subarray(0, str.indexOf(0))), u(i))
  }
  const first = (name) => u(u(u(u(symbols.get(name)) + 8)))
  const texture = (joint) => u(u(joint + 8) + 8)
  const num = first('DmgNum_scene_models')
  const percent = u(u(u(num + 4) + 4) + 4)
  const meta = symbols.get('Stc_icns')
  const stock = texture(meta ? u(meta + 4) : first('Stc_scemdls'))
  const emblem = texture(meta ? symbols.get('Eblm_matanim_joint') : first('DmgMrk_scene_models'))
  const stride = meta ? h(meta + 2) : 30,
    reserved = meta ? h(meta) : 0
  // Stock images and palettes share one stepped animation curve. The time
  // between keys varies, especially on later costume pages.
  const fobj = u(u(stock + 8) + 8),
    curve = u(fobj + 16)
  const frames = []
  for (let i = 2; i + 1 < Math.min(1024, u(fobj + 4)); i += 2) {
    const index = b(curve + i),
      duration = b(curve + i + 1)
    for (let t = 0; t < Math.max(1, duration); t++) frames.push(index)
  }

  // GameCube tiles are 8×4 for IA4 digits and 8×8 for I4 emblems / CI4 icons.
  function image(anim, index) {
    if (!Number.isInteger(index) || index < 0 || index >= h(anim + 20)) throw Error('Missing HUD image')
    const im = u(u(anim + 12) + index * 4),
      w = h(im + 4),
      height = h(im + 6),
      format = u(im + 8)
    if (w < 1 || w > 80 || height < 1 || height > 64 || ![0, 2, 8].includes(format))
      throw Error('Invalid HUD image')
    const c = canvas(w, height),
      ctx = c.getContext('2d')
    const pixels = ctx.createImageData(w, height),
      out = pixels.data
    const tileHeight = format === 2 ? 4 : 8
    const columns = Math.ceil(w / 8)
    const palette = format === 8 ? u(u(u(anim + 16) + index * 4)) : 0
    const base = u(im)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < w; x++) {
        const tile = Math.floor(y / tileHeight) * columns + (x >> 3)
        const pixel = (y % tileHeight) * 8 + (x % 8)
        const t = b(base + tile * 32 + (format === 2 ? pixel : pixel >> 1))
        const value = x % 2 ? t & 15 : t >> 4
        const p = (y * w + x) * 4
        if (format === 8) {
          const v = h(palette + value * 2)
          if (v & 32768)
            out.set(
              [(((v >> 10) & 31) * 255) / 31, (((v >> 5) & 31) * 255) / 31, ((v & 31) * 255) / 31, 255],
              p,
            )
          else
            out.set(
              [((v >> 8) & 15) * 17, ((v >> 4) & 15) * 17, (v & 15) * 17, (((v >> 12) & 7) * 255) / 7],
              p,
            )
        } else if (format === 0) {
          out.set([160, 0, 0, value * 10.5], p)
        } else {
          const grey = (t & 15) * 17
          out.set([grey, grey, grey, (t >> 4) * 17], p)
        }
      }
    ctx.putImageData(pixels, 0, 0)
    return c
  }
  const digits = Array.from({ length: 10 }, (_, i) => image(texture(num), i))
  digits.push(image(texture(percent), 0))
  return {
    digits,
    fighter(id, costume) {
      const i = internal.indexOf(id)
      const slot = (meta ? internal : retail).indexOf(id)
      if (slot < 0) return {}
      const icon = image(stock, frames[reserved + slot + stride * costume])
      // Retail encodes the series number in its per-character animation curve.
      const logo = meta ? series[i] : b(u(u(u(emblem + 8) + 8) + 16) + 2 + slot * 2) >> 4
      return { icon, emblem: image(emblem, logo) }
    },
  }
}

function paintDigits(ctx, digits, damage) {
  const t = Math.min(1, damage / 300)
  const value = String(damage)
  ctx.clearRect(0, 0, 300, 90)
  if (!digits) {
    ctx.font = '900 70px sans-serif'
    ctx.lineWidth = 10
    ctx.lineJoin = 'round'
    ctx.textAlign = 'right'
    ctx.fillStyle = 'rgb(' + (255 - 175 * t) + ' ' + 255 * (1 - t) + ' ' + 255 * (1 - t) + ')'
    ctx.strokeText(value + '%', 290, 71)
    ctx.fillText(value + '%', 290, 71)
    return
  }
  const signs = [...value].reverse().map(Number)
  let x = 180
  for (const [i, n] of signs.entries()) {
    if (i) x -= 66 - (n === 1 ? 10.6 : 0) - (signs[i - 1] === 1 ? 10.6 : 0)
    ctx.drawImage(digits[n], x - 36, 5, 72, 76)
  }
  ctx.drawImage(digits[10], signs[0] === 1 ? 205 : 216, 30, 72, 51)
  if (t > 0) {
    const img = ctx.getImageData(0, 0, 300, 90)
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] *= 1 - (175 * t) / 255
      img.data[i + 1] *= 1 - t
      img.data[i + 2] *= 1 - t
    }
    ctx.putImageData(img, 0, 0)
  }
}

export async function loadDamage(read, player) {
  // A saved file set from an earlier release may not include IfAll.usd.
  let art
  try {
    art = readArt(await read('IfAll.usd'))
  } catch {}
  const back = canvas(300, 180),
    front = canvas(300, 90)
  back.setAttribute('aria-hidden', 'true')
  front.setAttribute('role', 'img')
  const bg = back.getContext('2d'),
    fg = front.getContext('2d', { willReadFrequently: true })
  let last = -1,
    character,
    variant
  player.classList.add('damage')
  function update(_data, mine) {
    if (player.firstChild !== back) {
      player.replaceChildren(back, front)
      last = -1
    }
    const costume = mine.costume || 0
    if (mine.fighter !== character || variant !== costume) {
      character = mine.fighter
      variant = costume
      bg.clearRect(0, 0, 300, 180)
      if (art) {
        try {
          const { icon, emblem } = art.fighter(character, variant)
          if (icon) bg.drawImage(icon, 6, 0, 52, 52)
          if (emblem) bg.drawImage(emblem, 50, 36, 196, 146)
        } catch {}
      }
      last = -1
    }
    const damage = Math.min(999, Math.max(0, Math.floor(mine.damage)))
    if (damage === last) return
    paintDigits(fg, art?.digits, damage)
    front.setAttribute('aria-label', damage + '% damage')
    if (last >= 0 && damage > last && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const dx = Math.min(7, 2 + (damage - last) / 4)
      front.animate(
        [
          [-1, 1],
          [1, -0.8],
          [-0.7, -0.6],
          [0.6, 0.5],
          [-0.3, 0.2],
          [0, 0],
        ].map(([x, y]) => ({ transform: 'translate(' + dx * x + 'px,' + dx * y + 'px)' })),
        { duration: 1000 / 6, easing: 'steps(2)' },
      )
    }
    last = damage
  }
  // Convert the selected Melee stock icon to the HUD's 16x16 RGBA5551.
  update.stock = (id, costume) => {
    try {
      const icon = art?.fighter(id, costume).icon
      if (!icon) return null
      const ctx = canvas(16, 16).getContext('2d')
      ctx.drawImage(icon, 0, 0, 16, 16)
      const pixels = ctx.getImageData(0, 0, 16, 16).data
      const out = new Uint8Array(512)
      const view = new DataView(out.buffer)
      for (let i = 0; i < pixels.length; i += 4) {
        const rgb = ((pixels[i] >> 3) << 11) | ((pixels[i + 1] >> 3) << 6) | ((pixels[i + 2] >> 3) << 1)
        view.setUint16(i >> 1, rgb | +(pixels[i + 3] >= 88))
      }
      return out
    } catch {
      return null
    }
  }
  return update
}
