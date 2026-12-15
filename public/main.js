import { startAdventure, savedStars } from './adventure.js'
import { costumes, cacheCostumes } from './costumes.js'
import { loadDamage } from './damage.js'
import { shortTag } from './protocol.js'
import { PagesSocket } from './pages.js'
const pages = document.documentElement.dataset.host === 'pages'
const hasAdventure = document.documentElement.hasAttribute('data-adventure')
let adventure, battle
const native =
  document.documentElement.hasAttribute('data-native') &&
  new URLSearchParams(location.search).get('native') !== '0'
const patchEnabled = pages && document.documentElement.hasAttribute('data-akaneia')
import * as THREE from 'three'
import { SUMMITS, MAPS, DT, stepPlayer, PROFILES } from './sim.js'
import { extraRoster, roster, loadFighter } from './fighter.js'
import { readCartridge, readDisc, localFiles, portrait } from './import.js'
import { makeMenu, createWorld, colors } from './world.js'
import { makeTerrain } from './terrain.js'
import { unpack } from './wire.js'
import { nearDoor } from './doors.js'
import { autoAkaneia } from './akaneia.js'
import { orbit, resetOrbit, cameraInput, controls, release, sound, soundtrack } from './controls.js'
const $ = (id) => document.getElementById(id)
if (patchEnabled) {
  $('disc').querySelector('small').textContent = 'US Rev 2 · ISO or GCM'
  $('setup').querySelector('p').textContent =
    'Drop both games here. Akaneia adds seven fighters automatically with a 33 MB download.'
}
const params = new URLSearchParams(location.search)
const message = (el, msg) => {
  if (el.hidden === !!msg) el.hidden = !msg
  text(el, msg)
}
let toastTimer
function toast(text) {
  clearTimeout(toastTimer)
  message($('toast'), text)
  toastTimer = setTimeout(() => message($('toast'), ''), 3000)
}
function text(el, str) {
  if (el.textContent !== str) el.textContent = str
}
function make(tag, parent, cls = '') {
  const n = document.createElement(tag)
  n.className = cls
  parent.append(n)
  return n
}
let renderer
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    canvas: $('view'),
    powerPreference: 'high-performance',
  })
} catch {
  message($('error'), 'WebGL 2 is unavailable. Try a desktop browser with hardware acceleration enabled.')
  $('browse').disabled = true
  throw Error('WebGL 2 required')
}
function resize() {
  renderer.setPixelRatio(
    Math.min(1.65, window.devicePixelRatio, Math.sqrt(3200000 / (innerWidth * innerHeight))),
  )
  renderer.setSize(innerWidth, innerHeight, false)
}
resize()
addEventListener('resize', resize)
const menu = makeMenu(renderer)
let rom,
  disc,
  world,
  filesBusy = false,
  ready = false,
  selected = roster[0].id,
  costume = 0,
  damage,
  menuArt,
  solo = false,
  mode = hasAdventure ? 'adventure' : params.get('mode') === 'royale' ? 'royale' : 'brawl',
  map = !hasAdventure && Object.hasOwn(MAPS, params.get('map')) ? params.get('map') : 'castle',
  expanded = false,
  fighters = roster,
  terrain = null,
  switching = false,
  worker = null
const worlds = new Map(),
  stars = new Set()
// Old map and mode links now enter the same campaign, preserving room codes and saves.
if (hasAdventure) {
  $('modes').remove()
  $('mapChoice').remove()
  if (params.has('map') || params.has('mode')) {
    params.delete('map')
    params.set('mode', 'brawl')
    history.replaceState(history.state, '', '?' + params + location.hash)
  }
} else {
  $('modes').hidden = false
  $('mapChoice').value = map
}
function openWorld() {
  if (!worlds.has(map)) {
    const floor = map === 'arena' ? null : makeTerrain(rom, map)
    worlds.set(map, { world: createWorld(renderer, rom, factories, floor, disc.cache), terrain: floor })
  }
  world = worlds.get(map).world
  terrain = worlds.get(map).terrain
  resetOrbit(map)
}
function stopHost() {
  worker?.terminate()
  worker = null
}
document.addEventListener('visibilitychange', () => {
  if (me && terrain) send({ t: 'visibility', hidden: document.hidden })
})
const faces = {},
  factories = {}
let song,
  ws,
  online = hasAdventure,
  me = null,
  state = null,
  joining = false,
  lobby,
  room = '',
  ping = 0
const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
function progress(busy, label) {
  filesBusy = busy
  for (const btn of $('setup').querySelectorAll('button')) btn.disabled = busy
  $('browse').textContent =
    label || (rom ? 'Choose Melee disc' : disc ? 'Choose Mario 64' : 'Choose both files')
}
function slot(id, file) {
  const btn = $(id)
  btn.classList.add('ready')
  btn.querySelector('use').setAttribute('href', '#ok')
  btn.querySelector('small').textContent =
    file.size > 0 ? (file.size / 1048576).toFixed(0) + ' MB · Ready' : 'Ready'
}
const costumeImages = new Map()
function previewFighter(id, index) {
  const factory = factories[id]
  const actor = factory(index)
  if (!factory.partner) return actor
  const partner = factory.partner(index)
  const object = new THREE.Group()
  object.add(actor.object, partner.object)
  object.scale.setScalar(0.86)
  actor.object.position.set(-0.66, 0, 0.22)
  partner.object.position.set(0.66, 0, -0.22)
  actor.object.rotation.y = 0.18
  partner.object.rotation.y = -0.55
  return {
    object,
    pose(...args) {
      actor.pose(...args)
      partner.pose(...args)
    },
    dispose() {
      actor.dispose()
      partner.dispose()
    },
  }
}

function pick(id, index = 0) {
  const variants = costumes(id, expanded)
  costume = variants[index] ? index : 0
  const changed = selected !== id || !$('costumes').children.length
  selected = id
  menu.show(() => previewFighter(id, costume), id)
  for (const b of $('roster').children) b.setAttribute('aria-pressed', b.dataset.fighter === id)
  $('fighterName').textContent = fighters.find((f) => f.id === id).name
  make('small', $('fighterName')).textContent = PROFILES[id][4]
  if (changed) {
    $('costumes').replaceChildren()
    for (const [i, c] of variants.entries()) {
      const b = make('button', $('costumes'))
      b.style.setProperty('--variant', c.color)
      b.title = c.name
      b.dataset.costume = i
      b.setAttribute('aria-label', c.name + ' costume')
      const key = id + '-' + i
      if (!costumeImages.has(key)) {
        try {
          costumeImages.set(key, portrait(menuArt, id, i))
        } catch {
          costumeImages.set(key, faces[id])
        }
      }
      const img = make('img', b)
      img.src = costumeImages.get(key)
      img.draggable = false
      img.alt = ''
      b.onclick = () => {
        pick(id, i)
        sound('choose')
      }
    }
  }
  for (const b of $('costumes').children)
    b.setAttribute('aria-pressed', Number(b.dataset.costume) === costume)
  text($('costumeName'), variants[costume].name)
}
function cycleCostume(step) {
  const count = costumes(selected, expanded).length
  pick(selected, (costume + step + count) % count)
  sound('choose')
}
async function prepare(saved = false) {
  progress(true, 'Loading fighters…')
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const { read } = disc
  const css = await read('MnSlChr.usd')
  expanded = css.length === 2312578 && !!(await read('PlWfNr.dat').catch(() => null))
  if (patchEnabled && !expanded)
    message(
      $('patchWarning'),
      saved
        ? 'Saved Melee roster. Clear files and choose both games again to add Akaneia.'
        : 'Akaneia couldn’t load. You can play Melee now or clear files and retry with a clean US Rev 2 disc.',
    )
  if (native) {
    progress(true, 'Preparing Melee engine…')
    try {
      const { loadBattle } = await import('./native-runtime.js')
      battle = await loadBattle(disc)
      if (saved && expanded && ![...disc.cache.keys()].some((name) => /^PlKbCp[A-Za-z]{2}\.dat$/.test(name)))
        message(
          $('patchWarning'),
          'For Kirby’s copy powers, clear files and open both games again. Your stars are saved separately.',
        )
    } catch (e) {
      console.warn('Native Melee could not load', e)
      message(
        $('patchWarning'),
        'Using browser controls. ' +
          (saved ? 'Reopen both games to add native Melee.' : 'Reload to retry native Melee.'),
      )
    }
  }
  menuArt = css
  damage = await loadDamage(read, $('player'))
  fighters = expanded ? [...roster, ...extraRoster] : roster
  // Early remembered imports only included selectable characters.
  if (saved && !['PlGw.dat', 'PlGwNr.dat', 'PlGwAJ.dat'].every((name) => disc.cache.has(name)))
    fighters = fighters.filter((f) => f.id !== 'Gw')
  text($('rosterInfo'), (expanded ? 'Akaneia 1.0.1' : 'Melee') + '  ·  ' + fighters.length + ' fighters')
  song = await read('castle.hps').catch(() => null)
  for (const f of fighters) {
    if (fighters.indexOf(f) % 4 === 0) {
      progress(true, 'Loading ' + f.name + '…')
      await new Promise((r) => setTimeout(r, 0))
    }
    factories[f.id] = await loadFighter(read, f.id)
    faces[f.id] = portrait(css, f.id)
  }
  // Old saved imports may predate the addition of Sheik's archives.
  try {
    factories.Sk = await loadFighter(read, 'Sk')
  } catch {
    delete factories.Sk
  }
  $('roster').replaceChildren()
  for (const f of fighters) {
    const b = make('button', $('roster'))
    b.title = f.name
    b.dataset.fighter = f.id
    b.setAttribute('aria-label', f.name)
    const img = make('img', b)
    img.alt = ''
    img.src = faces[f.id]
    img.draggable = false
    b.onclick = () => {
      pick(f.id)
      sound('choose')
    }
    b.ondblclick = () => {
      if (switching) confirmPick()
    }
  }
  $('lookRow').querySelector('.random')?.remove()
  if (expanded) {
    const random = make('button', $('lookRow'), 'random')
    random.setAttribute('aria-label', 'Random fighter')
    random.title = 'Random fighter'
    random.textContent = 'Random fighter'
    random.onclick = () => $('roster').children[Math.floor(Math.random() * fighters.length)].click()
  }
  $('setup').hidden = $('logo').hidden = $('edition').hidden = true
  $('selection').hidden = $('fighterName').hidden = false
  document.body.classList.add('ready')
  const names = [
    'ACE',
    'FIZZ',
    'JUNO',
    'HUE',
    'FLIP',
    'REMI',
    'NIX',
    'KAI',
    'COVE',
    'TARO',
    'LYNX',
    'NEO',
    'SOL',
    'OPAL',
    'MILO',
    'LUX',
  ]
  $('nickname').placeholder = names[Math.floor(Math.random() * names.length)]
  pick(selected)
  ready = true
  refresh()
}
async function choose(files) {
  if (!files.length || filesBusy || ready) return
  message($('error'), '')
  progress(true, 'Reading locally…')
  const failures = []
  for (const file of files) {
    try {
      if (/\.(v64|n64|z64)$/i.test(file.name) || file.size === 8388608) {
        rom = await readCartridge(file)
        slot('cartridge', file)
      } else {
        const report = (label) => progress(true, label)
        const input = patchEnabled ? await autoAkaneia(file, report) : pages ? file : await autoAkaneia(file)
        disc = await readDisc(input)
        if (native && input !== file) {
          const original = await readDisc(file)
          disc.cache.set('@baseCommon', await original.read('PlCo.dat'))
        }
        slot('disc', file)
      }
    } catch (e) {
      failures.push(e.message)
    }
  }
  if (rom && disc) {
    try {
      await prepare()
    } catch (e) {
      console.error(e)
      failures.push('Could not read the game data. Choose clean US images. ' + e.message)
    }
  } else if (!failures.length) sound('choose')
  message($('error'), failures.join(' '))
  progress(false)
}
function browse(which) {
  $('files').accept =
    which === 'rom' ? '.z64,.n64,.v64' : which === 'disc' ? '.iso,.gcm' : '.iso,.gcm,.z64,.v64,.n64'
  $('files').click()
}
$('browse').onclick = () => browse(rom ? 'disc' : disc ? 'rom' : '')
for (const b of document.querySelectorAll('.slot')) b.onclick = () => browse(b.dataset.kind)
$('files').onchange = (e) => {
  choose(Array.from(e.target.files))
  e.target.value = ''
}
document.ondragover = (e) => {
  e.preventDefault()
  $('setup').classList.add('dragging')
}
document.ondragleave = (e) => {
  if (!e.relatedTarget) $('setup').classList.remove('dragging')
}
document.ondrop = (e) => {
  e.preventDefault()
  $('setup').classList.remove('dragging')
  choose([...e.dataTransfer.files])
}
$('change').onclick = async () => {
  try {
    await localFiles('delete')
  } catch {
    if ($('remember').checked) {
      toast('Unable to clear saved files. Remove site data in browser settings.')
      return
    }
  }
  location.reload()
}
$('remember').onchange = async () => {
  const box = $('remember')
  box.disabled = true
  try {
    if (box.checked) {
      await cacheCostumes(disc.read, expanded)
      await localFiles('put', { rom, cache: disc.cache })
      toast('Saved just the game data this build uses in this browser.')
    } else {
      await localFiles('delete')
      toast('Cleared saved game data.')
    }
  } catch (e) {
    box.checked = !box.checked
    toast('Browser storage unavailable. Check your privacy settings.')
  } finally {
    box.disabled = false
  }
}
async function restore() {
  progress(true, 'Checking saved files…')
  try {
    const saved = await localFiles('get')
    if (!saved) return
    rom = saved.rom
    if (!saved.cache.has('PlFxOr.dat')) throw Error('Please refresh costume files.')
    disc = {
      cache: saved.cache,
      read: async (name) => {
        if (!saved.cache.has(name)) throw Error('Missing file')
        return saved.cache.get(name)
      },
    }
    await prepare(true)
    $('remember').checked = true
  } catch (e) {
    if (rom) {
      rom = disc = null
      message($('error'), 'Please reload both files to refresh the saved data.')
      await localFiles('delete').catch(() => {})
    }
  } finally {
    progress(false)
  }
}
function refresh() {
  const royale = mode === 'royale'
  const story = mode === 'adventure'
  const soloAllowed = pages || story
  $('roomType').querySelector('[value=solo]').hidden = !soloAllowed
  if (!soloAllowed && $('roomType').value === 'solo') $('roomType').value = 'public'
  const type = $('roomType').value
  $('roamNote').hidden = !story || !battle
  $('adventureGuide').hidden = !story
  $('battleGuide').hidden = story
  $('worldItems').hidden = !battle || map === 'arena'
  $('code').hidden = type !== 'code'
  $('peerNote').hidden = !soloAllowed || type === 'solo' || switching
  const where =
    type === 'solo'
      ? 'Offline'
      : type === 'public'
        ? 'Open to all'
        : type === 'new'
          ? 'Private room'
          : 'Room ' + $('code').value.toUpperCase()
  const stars =
    type === 'new' ? 0 : savedStars(type === 'code' ? $('code').value.toUpperCase() : '', type === 'solo')
  text(
    $('summary'),
    story
      ? (stars ? '★ ' + stars + ' · ' : '') + 'Free Roam · ' + where
      : MAPS[map] + ' · ' + where,
  )
  for (const b of document.querySelectorAll('[data-mode]'))
    b.setAttribute('aria-pressed', b.dataset.mode === mode)
  text(
    $('rules'),
    story
      ? type === 'solo'
        ? 'Explore all 15 courses. Your stars and keys are saved in this browser.'
        : 'Up to 16 players can explore all 15 courses together. Stars and keys are saved in the host’s browser.'
      : royale
        ? 'Stay inside the ring. Last fighter standing wins.'
        : map === 'arena'
          ? 'Unlimited lives. Knock rivals off the edge.'
          : 'Explore and battle with up to 32 fighters.',
  )
  $('play').disabled = !online || !ready || joining
  $('play').lastChild.textContent = switching
    ? story
      ? 'Resume Free Roam'
      : 'Ready to fight'
    : joining
      ? 'Joining…'
      : !online
        ? 'Connecting…'
        : type === 'new'
          ? 'Create room'
          : type === 'code'
            ? 'Join room'
            : story
              ? stars
                ? 'Continue Free Roam'
                : 'Start Free Roam'
              : 'Ready to fight'
  $('status').parentNode.classList.toggle('off', !online)
  if (!online) text($('status'), 'Reconnecting…')
  else if (!me) text($('status'), pages ? 'Browser play' : loopback ? 'Local server' : 'Connected')
  else if (solo) text($('status'), 'Offline')
  else text($('status'), (room || 'Open lobby') + ' · ' + (ping ? ping + ' ms' : 'Live'))
}
if (!hasAdventure)
  $('mapChoice').onchange = () => {
    map = $('mapChoice').value
    refresh()
  }
$('code').oninput = refresh
$('roomType').onchange = () => {
  refresh()
  if (!$('code').hidden) $('code').focus()
}
if (/^[A-Z0-9]{6}$/i.test(params.get('room') || '')) {
  $('code').value = params.get('room').toUpperCase()
  $('roomType').value = 'code'
}
for (const b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => {
    mode = b.dataset.mode
    refresh()
    sound('choose')
  }
function send(msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg))
}
$('play').onclick = () => {
  if (switching) {
    if (adventure) adventure.setFighter(selected, costume)
    else send({ t: 'fighter', fighter: selected, costume })
    togglePicker(false, true)
    return
  }
  if (joining || !ready || !online) return
  try {
    if (mode !== 'adventure') openWorld()
  } catch (e) {
    console.error(e)
    message($('joinError'), 'Could not open ' + MAPS[map] + '. ' + e.message)
    return
  }
  const type = $('roomType').value
  solo = type === 'solo'
  room =
    type === 'public' || solo
      ? ''
      : type === 'code'
        ? $('code').value.trim().toUpperCase()
        : Array.from(
            crypto.getRandomValues(new Uint8Array(6)),
            (v) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[v % 32],
          ).join('')
  if ((room && !/^[A-Z0-9]{6}$/.test(room)) || (type === 'code' && !room)) {
    message($('joinError'), 'Enter a six-character room code.')
    return
  }
  message($('joinError'), '')
  joining = true
  refresh()
  sound('choose')
  if (mode === 'adventure') {
    me = 'adventure'
    playing(true)
    const fail = (reason) => {
      $('exit').click()
      $('options').open = true
      message($('joinError'), reason)
    }
    try {
      adventure = startAdventure({
        renderer,
        factories,
        rom,
        fighter: selected,
        costume,
        stock: damage.stock,
        damage,
        cache: disc.cache,
        battle,
        tag: shortTag($('nickname').value.trim() || $('nickname').placeholder),
        room,
        solo,
        fail,
        toast,
      })
    } catch (error) {
      fail('Free Roam could not start. ' + error.message)
    }
    return
  }
  send({
    t: 'join',
    native: !!battle && !!terrain,
    map,
    expanded,
    mode,
    room,
    name: shortTag($('nickname').value.trim() || $('nickname').placeholder),
    fighter: selected,
    costume,
    solo,
  })
}
$('help').onclick = () => {
  release()
  $('guide').showModal()
}
$('invite').onclick = () => {
  release()
  const url = new URL('./', location.href)
  url.searchParams.set('mode', adventure ? 'brawl' : mode)
  if (!adventure) url.searchParams.set('map', map)
  if (room) url.searchParams.set('room', room)
  $('address').value = url.href
  $('shareText').textContent = adventure
    ? 'Open this link and select both games to join. Your party shares the host’s save. Keep the host tab open.'
    : pages
      ? 'Open this link in another browser and load both files. Keep a player in the same area to meet there.'
      : loopback
        ? 'This link works in another tab on this Mac. To invite other devices, start Host on Wi-Fi and open its network address.'
        : 'Share this link with players who can reach this server. Each player loads their own two game files.'
  $('share').showModal()
}
$('copy').onclick = async () => {
  $('address').select()
  try {
    await navigator.clipboard.writeText($('address').value)
  } catch {
    if (!document.execCommand('copy')) {
      text($('copy'), 'Select and copy the link')
      return
    }
  }
  $('share').close()
  toast('Room link copied')
}
function togglePicker(show, confirmed = false) {
  if (!me || mode === 'royale' || (adventure && !adventure.ready)) return
  if (!show && !confirmed) {
    const mine = adventure?.appearance || state?.players.find((p) => p.id === me)
    if (mine) pick(mine.fighter === 'Sk' ? 'Zd' : mine.fighter, mine.costume)
  }
  adventure?.setEnabled(!show)
  switching = show
  release()
  $('menu').hidden = !show
  $('hud').hidden = show
  $('choices').hidden = $('selection').querySelector('.prefs').hidden = show
  document.body.classList.toggle('playing', !show)
  $('swap').textContent = show ? 'Resume' : 'Fighter'
  refresh()
}
$('swap').onclick = () => togglePicker(!switching)
let door = null
$('travel').onclick = () => {
  if (!me || switching || !door || mode !== 'brawl') return
  const destination = door.map
  send({ t: 'leave' })
  playing(false)
  map = destination
  $('mapChoice').value = map
  $('roomType').value = solo ? 'solo' : room ? 'code' : 'public'
  $('code').value = room
  $('play').click()
}
addEventListener('keydown', (e) => {
  if (!me || e.repeat || document.querySelector('dialog[open]')) return
  if (e.code === 'F6' || (switching && e.code === 'Escape')) {
    e.preventDefault()
    togglePicker(!switching)
  }
  if (!adventure && e.code === 'KeyF') $('travel').click()
})
function playing(active) {
  if (switching) togglePicker(false)
  stopHost()
  door = null
  $('travel').hidden = true
  $('round').hidden = mode !== 'royale'
  $('leaders').hidden = mode !== 'royale'
  $('hud').classList.toggle('roam', !!terrain && mode === 'brawl')
  $('swap').hidden = !active || mode === 'royale'
  document.body.classList.remove('danger')
  $('menu').hidden = active
  $('hud').hidden = $('invite').hidden = $('exit').hidden = !active
  $('invite').hidden = !active || solo
  document.body.classList.toggle('playing', active)
  document.body.classList.remove('quiet')
  if (active) revealTools()
  state = null
  pending = []
  seq = 0
  accum = 0
  joining = false
  release()
  world?.reset()
  $('leaders').replaceChildren()
  $('player').replaceChildren()
  message($('notice'), '')
  message($('banner'), '')
  document.querySelectorAll('dialog[open]').forEach((d) => d.close())
  if (active) {
    window.scrollTo(0, 0)
    document.activeElement?.blur()
  } else me = null
  soundtrack(active && mode !== 'adventure' ? song : null)
  refresh()
}
$('exit').onclick = () => {
  if (adventure) {
    if (switching) togglePicker(false)
    adventure.dispose()
    adventure = null
    $('roomType').value = solo ? 'solo' : room ? 'code' : 'public'
    $('code').value = room
  } else send({ t: 'leave' })
  playing(false)
}
let pending = [],
  seq = 0,
  received = 0,
  accum = 0
function snapshot(data) {
  const old = state
  received = performance.now()
  state = data
  const mine = data.players.find((p) => p.id === me)
  if (!mine) return
  pending = pending.filter((input) => input.seq > mine.seq)
  if (!data.native && data.phase === 'live' && mine.alive) {
    for (const input of pending) stepPlayer(mine, input, DT, terrain)
  } else pending = []
  for (const e of data.events) {
    if (terrain && e.target !== me && e.id !== me && Math.hypot(e.x - mine.x, e.z - mine.z) > 14) continue
    if (e.type === 'heal' && e.id === me && terrain)
      toast(mine.coins + (mine.coins === 1 ? ' coin' : ' coins'))
    if (e.type === 'star') {
      const owner = data.players.find((p) => p.id === e.id)
      toast((owner?.name || 'Player') + ' found the summit star!')
      if (e.id === me) sound('result')
    }
    world.effects(e, me)
    if (e.target === me || e.id === me || e.type === 'ko' || e.type === 'hit') sound(e.type)
  }
  if (old?.phase !== data.phase)
    sound(data.phase === 'result' ? 'result' : data.phase === 'live' ? 'go' : 'tick')
  else if (data.phase === 'countdown' && Math.ceil(old.remaining) !== Math.ceil(data.remaining)) sound('tick')
  hud(data, mine)
}
function connect() {
  ws = pages
    ? new PagesSocket()
    : new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')
  ws.onopen = () => {
    online = true
    refresh()
    send({ t: 'ping', at: performance.now() })
  }
  ws.onclose = () => {
    online = false
    joining = false
    if (me && !adventure) {
      playing(false)
      message($('joinError'), 'Connection lost. Rejoin when the server is back.')
    }
    refresh()
    setTimeout(connect, 1600)
  }
  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data)
    switch (data.t) {
      case 'lobby':
        lobby = data
        if (!adventure) refresh()
        break
      case 'joined':
        me = data.id
        room = data.room
        mode = data.mode
        playing(true)
        break
      case 'lost':
        playing(false)
      case 'error':
        joining = false
        $('options').open = true
        message($('joinError'), data.message)
        refresh()
        break
      case 'lead':
        if (!me || data.map !== map) break
        stopHost()
        worker = new Worker(new URL('./host-worker.js', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => {
          if (data.t === 'frame') send(data)
          else if (data.t === 'engine-error') {
            $('exit').click()
            $('options').open = true
            message($('joinError'), 'Native match stopped. Reopen your two game files and try again.')
          }
        }
        worker.onerror = (e) => {
          console.error(e.message)
          $('exit').click()
          message($('joinError'), 'The game worker could not start. Reload and try again.')
        }
        worker.postMessage({ ...data, rom, cache: data.native ? disc.cache : undefined })
        break
      case 'stop':
        stopHost()
        break
      case 'members':
      case 'commands':
        worker?.postMessage(data)
        break
      case 'frame':
        if (me) snapshot(unpack(data, map, mode))
        break
      case 'state':
        if (me) snapshot(data)
        break
      case 'pong':
        ping = Math.max(1, Math.round(performance.now() - data.at))
        refresh()
        break
    }
  }
}
function hud(data, mine) {
  const royale = data.mode === 'royale'
  door = royale ? null : nearDoor(map, mine)
  const summit = SUMMITS[map]
  if (
    mine.alive &&
    mine.star &&
    summit &&
    Math.hypot(mine.x - summit.x, mine.y - summit.y, mine.z - summit.z) < 6
  )
    door = { map: 'lobby', label: 'Return to castle' }
  message($('travel'), door ? 'F  ·  ' + door.label : '')
  const remain = Math.ceil(data.remaining)
  $('hud').dataset.phase = data.phase
  if (royale) text($('round'), 'Round ' + data.round + '  ·  ' + data.alive + ' left  ·  ' + remain + 's')
  const outside =
    royale && mine.alive && Math.hypot(mine.x - data.center.x, mine.z - data.center.z) > data.radius
  document.body.classList.toggle('danger', outside)
  let banner = '',
    hint = ''
  if (data.phase === 'countdown') {
    banner = String(remain)
    hint = 'Stay in the circle. Last fighter standing wins.'
  } else if (data.phase === 'result') {
    banner = data.winner ? (data.winner.id === me ? 'Victory!' : data.winner.name + ' wins!') : 'Draw!'
    hint = 'Next round in ' + remain + 's'
  } else if (!mine.alive)
    hint = royale
      ? (mine.queued ? 'Joining next round' : 'Knocked out') + ' · Spectating'
      : 'Respawn in ' + Math.ceil(mine.respawn) + 's'
  else if (outside) hint = 'Get back in the circle!'
  message($('banner'), banner)
  message($('notice'), hint)
  if (mine.star) stars.add(map)
  damage(data, mine)
  if (!royale) return
  const list = $('leaders')
  const sorted = [...data.players].sort(
    (a, b) => Number(b.alive) - Number(a.alive) || b.kos - a.kos || a.slot - b.slot,
  )
  if (terrain) sorted.length = Math.min(sorted.length, 4)
  while (list.children.length > sorted.length) list.lastChild.remove()
  sorted.forEach((p, i) => {
    let row = list.children[i]
    if (!row) {
      row = make('div', list)
      make('i', row)
      make('span', row)
      make('b', row)
    }
    row.style.setProperty('--team', colors[p.slot])
    row.classList.toggle('out', !p.alive)
    text(row.children[1], shortTag(p.name))
    text(
      row.children[2],
      royale ? (p.alive ? Math.round(p.damage) + '%' : p.queued ? 'Next' : 'Out') : p.kos + ' KO',
    )
  })
}
function movePick(step) {
  const i = fighters.findIndex((f) => f.id === selected)
  const next = (i + step + fighters.length) % fighters.length
  pick(fighters[next].id)
  sound('choose')
}
function confirmPick() {
  $('play').click()
}
addEventListener('keydown', (e) => {
  if (
    !ready ||
    (me && !switching) ||
    document.querySelector('dialog[open]') ||
    e.target.closest('input,select,summary') ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  )
    return
  if (e.code === 'KeyV' && !e.repeat) {
    e.preventDefault()
    cycleCostume(e.shiftKey ? -1 : 1)
    return
  }
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.code]
  if (step) {
    e.preventDefault()
    movePick(step)
  } else if (
    (e.code === 'Enter' || e.code === 'Space') &&
    !e.repeat &&
    (!e.target.closest('button') || e.target.closest('#roster,#costumes'))
  ) {
    e.preventDefault()
    confirmPick()
  }
})
let trigger = 0,
  padDir = 0,
  padHeld = false,
  padAt = 0
function pickerPad(now) {
  const pad = navigator.getGamepads?.()?.find((p) => p?.connected)
  if (!pad) return
  const down = (i) => pad.buttons[i]?.pressed
  const dir =
    down(12) || pad.axes[1] < -0.6
      ? -8
      : down(13) || pad.axes[1] > 0.6
        ? 8
        : down(14) || pad.axes[0] < -0.6
          ? -1
          : down(15) || pad.axes[0] > 0.6
            ? 1
            : 0
  if (dir && (padDir !== dir || now > padAt)) {
    movePick(dir)
    padAt = now + (padDir === dir ? 145 : 320)
  }
  padDir = dir
  const side = down(6) ? -1 : down(7) ? 1 : 0
  if (side && trigger !== side) cycleCostume(side)
  trigger = side
  if (switching && down(1)) togglePicker(false)
  const confirm = down(0) || down(9)
  if (confirm && !padHeld) confirmPick()
  padHeld = confirm
}
let hideTimer
function revealTools() {
  clearTimeout(hideTimer)
  document.body.classList.remove('quiet')
  if (!me || switching) return
  hideTimer = setTimeout(() => {
    if (
      me &&
      !switching &&
      !document.querySelector('dialog[open],header button:hover,header button:focus-visible')
    )
      document.body.classList.add('quiet')
  }, 2200)
}
for (const kind of ['pointermove', 'pointerdown', 'focusin'])
  addEventListener(kind, revealTools, { passive: true })
for (const box of document.querySelectorAll('dialog')) box.addEventListener('close', revealTools)
$('nickname').oninput = (e) => {
  e.target.value = e.target.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
}
let backHeld = false
let then = performance.now()
function frame(now) {
  const dt = Math.max(0, Math.min(0.1, (now - then) / 1000))
  then = now
  if (adventure) {
    const back = navigator.getGamepads?.()?.find((p) => p?.connected)?.buttons[8]?.pressed
    if (back && !backHeld && !document.querySelector('dialog[open]')) togglePicker(!switching)
    backHeld = back
  }
  if (ready && (!me || switching) && !document.querySelector('dialog[open]')) pickerPad(now)
  if (me && state) {
    accum += dt
    const mine = state.players.find((p) => p.id === me)
    cameraInput(dt, mine)
    while (accum >= DT) {
      accum -= DT
      const input = controls(++seq, terrain ? orbit : null)
      if (state.native) input.cameraYaw = Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw))
      send(input)
      if (!state.native && mine?.alive && state.phase === 'live') {
        pending.push(input)
        if (pending.length > 20) pending.shift()
        stepPlayer(mine, input, DT, terrain)
      }
    }
    if (switching) menu.draw(now / 1000)
    else world.update(state, me, now / 1000, dt, Math.max(0, (now - received) / 1000), orbit)
  } else if (!adventure || switching) menu.draw(now / 1000)
  requestAnimationFrame(frame)
}
// The full game connects through its own room transport when play starts.
if (hasAdventure) refresh()
else {
  connect()
  setInterval(() => send({ t: 'ping', at: performance.now() }), 2500)
}
restore()
requestAnimationFrame(frame)
if (params.has('localOnly')) toast('Wi-Fi hosting was blocked. Playing locally on this Mac.')
