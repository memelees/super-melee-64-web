// Native indexes agree between the discs. Each list starts with the
// original colors and continues with the Akaneia 1.0.1 additions.
const variants = {
  Mr: ['Nr Ye Bk Bu Gr Aq Wh', 5],
  Fx: ['Nr Or La Gr Ye Pr', 4],
  Ca: ['Nr Gy Re Wh Gr Bu Aq Ye', 6],
  Dk: ['Nr Bk Re Bu Gr Ye Wh', 5],
  Kb: ['Nr Ye Bu Re Gr Wh La Br', 6],
  Kp: ['Nr Re Bu Bk Ye Wh', 4],
  Lk: ['Nr Re Bu Bk Wh Ye Cy', 5],
  Ns: ['Nr Ye Bu Gr Pi Bk', 4],
  Pe: ['Nr Ye Wh Bu Gr Re Bk', 5],
  Pp: ['Nr Gr Or Re Bu Br', 4],
  Gw: ['Nr Re Bu Gr', 4],
  Pk: ['Nr Re Bu Gr Bk Wh', 4],
  Ss: ['Nr Pi Bk Gr La Aq Wh', 5],
  Ys: ['Nr Re Bu Ye Pi Aq Bk Wh', 6],
  Pr: ['Nr Re Bu Gr Ye La Wh', 5],
  Mt: ['Nr Re Bu Gr Bk Ye', 4],
  Lg: ['Nr Wh Aq Pi La Ye', 4],
  Ms: ['Nr Re Gr Bk Wh Ye La', 5],
  Zd: ['Nr Re Bu Gr Wh Ye Bk', 5],
  Cl: ['Nr Re Bu Wh Bk La Or', 5],
  Dr: ['Nr Re Bu Gr Bk La Ye', 5],
  Fc: ['Nr Re Bu Gr Pi Or', 4],
  Pc: ['Nr Re Bu Gr Ye Cy', 4],
  Gn: ['Nr Re Bu Gr La Ye Wh', 5],
  Fe: ['Nr Re Bu Gr Ye Pr Pi', 5],
  Wf: ['Nr Rd Bu Br Ye Gr', 0],
  Dd: ['Nr Bu Ye Wh Pi Gr', 0],
  Lz: ['Nr Re Bu La Ye Gr', 0],
  Lc: ['Nr Or Re Gr Bu Pi Bk', 0],
  Sn: ['Nr Re Gr Ye Bk Or Wh', 0],
  De: ['Nr Bu Gr Or Pi Bk Wh', 0],
  Ts: ['Nr Re Bu Gr Pr Bk Wh', 0],
}

const shades = {
  Nr: ['Default', '#ffca36'],
  Ye: ['Yellow', '#ffd635'],
  Bk: ['Black', '#343543'],
  Bu: ['Blue', '#477cea'],
  Gr: ['Green', '#37b56b'],
  Aq: ['Aqua', '#36c7b6'],
  Wh: ['White', '#faf9ed'],
  La: ['Lavender', '#b39be5'],
  Gy: ['Gray', '#828692'],
  Re: ['Red', '#ed4845'],
  Rd: ['Red', '#ed4845'],
  Or: ['Orange', '#ff8c32'],
  Br: ['Brown', '#975831'],
  Pi: ['Pink', '#f385af'],
  Cy: ['Cyan', '#47ceee'],
  Pr: ['Purple', '#8d4eb4'],
}
const custom = {
  GwNr: ['Black', '#000000'],
  GwRe: ['Red', '#6e0000'],
  GwBu: ['Blue', '#00006e'],
  GwGr: ['Green', '#006e00'],
  SnYe: ['Sky blue', '#62c1f6'],
  SnOr: ['Genesis blue', '#2444cf'],
  PrLa: ['Sleepy hat', '#b39be5'],
  PrWh: ['Nurse hat', '#faf9ed'],
}
const lists = new Map()
for (const [fighter, [codes, count]] of Object.entries(variants)) {
  const full = codes.split(' ').map((id) => {
    const [name, color] = custom[fighter + id] || shades[id]
    return { id, name, color }
  })
  lists.set(fighter, [full.slice(0, count), full])
}

// The partner uses the same palette index as Popo but her own file codes.
const partner = ['Nr', 'Ye', 'Aq', 'Wh', 'Gr', 'Bu'].map((id) => ({
  id,
  name: shades[id][0],
  color: shades[id][1],
}))

export function costumes(id, expanded = false) {
  if (id === 'Nn') return expanded ? partner : partner.slice(0, 4)
  return lists.get(id === 'Sk' ? 'Zd' : id)?.[expanded ? 1 : 0] || []
}

export function costumeFiles(expanded) {
  const files = []
  for (const id of lists.keys()) {
    if (id === 'Gw') continue // All four palettes share PlGwNr.dat.
    for (const variant of costumes(id, expanded).slice(1)) files.push('Pl' + id + variant.id + '.dat')
  }
  return files
}

// Only the explicit "Remember files" choice preloads unused model bytes.
// Decode geometry and textures when a color is actually used.
export async function cacheCostumes(read, expanded) {
  // The transformation shares Zelda's color order.
  await Promise.all(
    costumes('Sk', expanded)
      .slice(1)
      .map((c) => read('PlSk' + c.id + '.dat').catch(() => null)),
  )
  await Promise.all(
    costumes('Nn', expanded)
      .slice(1)
      .map((c) => read('PlNn' + c.id + '.dat').catch(() => null)),
  )
  // A few copied powers replace Kirby's entire costume.
  for (const c of costumes('Kb', expanded).slice(1)) await cacheCopies(read, c.id)
  const names = costumeFiles(expanded)
  for (let i = 0; i < names.length; i += 6) await Promise.all(names.slice(i, i + 6).map((name) => read(name)))
}

export async function cacheCopies(read, variant) {
  await Promise.all(
    ['Dk', 'Pr', 'Mt', 'Fc', 'Gw'].map((id) => read('PlKb' + variant + 'Cp' + id + '.dat').catch(() => null)),
  )
}
