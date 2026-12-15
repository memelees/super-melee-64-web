import { characterId } from './native-battle.js'

// HSD looks up archive names by path and requests byte ranges synchronously.
// Preserve the local directory, even for an Akaneia overlay, but supply no
// executable. The headless engine never uses DOL fonts or program code.
const common = new Set(
  (
    'GmPause.usd GrNLa.dat IfAll.usd IfCoGet.dat ItCo.usd LbBf.dat LbRb.dat LbRf.dat PdPm.dat ' +
    'MxDt.dat PlCo.dat PlNn.dat PlNnAJ.dat PlNnNr.dat SdIntro.dat TyDatai.usd smash2.sem ' +
    'captain.ssm clink.ssm dk.ssm drmario.ssm emblem.ssm end.ssm falco.ssm fox.ssm ganon.ssm gw.ssm ice.ssm ' +
    'kirby.ssm koopa.ssm last.ssm link.ssm luigi.ssm main.ssm mario.ssm mars.ssm mewtwo.ssm ness.ssm ' +
    'nr_name.ssm nr_title.ssm nr_vs.ssm peach.ssm pichu.ssm pikachu.ssm pokemon.ssm purin.ssm samus.ssm yoshi.ssm zs.ssm'
  ).split(' '),
)

export async function cacheBattle(disc) {
  if (!disc.directory) return
  const { entries } = disc.directory
  const files = [...entries.keys()].filter(
    (name) =>
      common.has(name.replace(/^@us\//, '')) ||
      /^EfKb[A-Za-z]{2}\.dat$/.test(name) ||
      /^PlKb(?:Nr)?Cp[A-Za-z]{2}\.dat$/.test(name) ||
      /^Ef[A-Za-z]{2}Data\.dat$/.test(name) ||
      /^Pl[A-Za-z]{2}(AJ|Nr)?\.dat$/.test(name),
  )
  const bytes = files.reduce((sum, name) => sum + entries.get(name).bytes, 0)
  if (files.length > 360 || bytes > 160 * 1024 * 1024) throw Error('Unexpected fighter directory size')
  for (let i = 0; i < files.length; i += 10)
    await Promise.all(files.slice(i, i + 10).map((name) => disc.read(name)))
  disc.cache.set('@battle', disc.directory)
}

export function mount(cache, expansion = false) {
  const { header, table, size, entries } = cache.get('@battle')
  const boot = header.slice()
  const info = new DataView(boot.buffer)
  info.setUint32(0x420, 0x440)
  info.setUint32(0x424, 0x840)
  // The expanded common fighter archive differs in length and contains
  // additional bone tables. Preserve the base table for retail play.
  const index = table.slice()
  const directory = new DataView(index.buffer)
  const spans = []
  for (const [name, entry] of entries) {
    const data =
      !expansion && name === 'PlCo.dat' ? cache.get('@baseCommon') || cache.get(name) : cache.get(name)
    if (data && name === 'PlCo.dat' && data.length < entry.bytes) {
      for (let p = 12; p < directory.getUint32(8) * 12; p += 12)
        if (!index[p] && directory.getUint32(p + 4) === entry.offset) directory.setUint32(p + 8, data.length)
    }
    if (
      data &&
      data.length <= entry.bytes &&
      entry.offset >= 0x840 + table.length &&
      entry.offset + entry.bytes <= size
    )
      spans.push({ offset: entry.offset, data })
  }
  spans.sort((a, b) => a.offset - b.offset)
  return {
    discFile: { size },
    readDiscSync(offset, length) {
      if (offset === 0 && length === boot.length) return boot
      if (offset === 0x440 && length === 1024) return new Uint8Array(1024)
      if (offset === 0x840 && length === table.length) return index
      let low = 0,
        high = spans.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (spans[mid].offset <= offset) low = mid + 1
        else high = mid
      }
      const span = spans[low - 1]
      if (!span || offset + length > span.offset + span.data.length)
        throw Error('Missing local fighter archive at ' + offset)
      return span.data.subarray(offset - span.offset, offset - span.offset + length)
    },
  }
}

let engine
export async function loadBattle(disc) {
  if (!disc.directory && !disc.cache.has('@battle'))
    throw Error('Reopen your two game files to use native movement.')
  engine ??= Promise.all([
    import('./engine/battle.js'),
    WebAssembly.compileStreaming(fetch('./engine/battle.wasm')),
  ])
  const [[{ default: create }, binary]] = await Promise.all([engine, cacheBattle(disc)])
  const source = mount(disc.cache)
  const expanded = disc.cache.has('MxDt.dat') ? mount(disc.cache, true) : null
  // The game is synchronous once its local archives and module are ready.
  // Release the old scene when a new character is selected.
  return (fighter, campaign = false) => {
    const world = fighter === 'world'
    const who = world ? 0 : characterId(fighter)
    if (who < 0 || (who > 25 && !expanded)) return null
    let started = false
    const module = {
      ...(expanded || source),
      print() {},
      printErr(text) {
        if (/panic|error|fail|abort/i.test(text)) console.warn(text)
      },
      instantiateWasm(imports, receive) {
        const instance = new WebAssembly.Instance(binary, imports)
        receive(instance, binary)
        return instance.exports
      },
      onRuntimeInitialized() {
        started = true
      },
    }
    try {
      create(module).catch((e) => console.warn('Melee runtime', e))
      if (started && expanded) {
        module.FS.mkdir('/aka')
        for (const name of ['MxDt.dat', ...'Wf Dd Lz Lc Sn De Ts'.split(' ').map((id) => 'Pl' + id + '.dat')])
          module.FS.writeFile('/aka/' + name, disc.cache.get(name))
      }
      if (
        started &&
        (world ||
          (campaign && module._campaignInit ? module._campaignInit(who, 0) : module._battleInit(who, 0)))
      )
        return module
    } catch (e) {
      console.warn('Native fighter unavailable', fighter, e)
    }
    return null
  }
}
