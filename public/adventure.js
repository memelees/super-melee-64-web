import { adventureCombat } from './melee.js'
import { makeAdventureActors } from './adventure-actors.js'
import { adventureInput } from './controls.js'

export function saveKey(room, solo) {
  return 'sm64-adventure-1/' + (solo ? 'offline' : room || 'public')
}

export function savedStars(room, solo) {
  try {
    const record = JSON.parse(localStorage.getItem(saveKey(room, solo)))
    return record?.stars || 0
  } catch {
    return 0
  }
}

export function startAdventure({
  renderer,
  factories,
  rom,
  stock,
  damage,
  cache,
  battle,
  tag,
  fighter,
  costume,
  room,
  solo,
  fail,
  toast,
}) {
  const frame = document.createElement('iframe')
  frame.id = 'adventure'
  frame.title = 'Super Melee 64 Adventure'
  frame.tabIndex = -1
  frame.allow = 'autoplay'
  const loading = document.getElementById('loading')
  const actors = makeAdventureActors(renderer, factories, fighter, costume, cache)
  function setFighter(id, color) {
    fighter = id
    costume = color
    module()?._adventure_set_fighter?.(id.charCodeAt(0), id.charCodeAt(1), color)
  }
  const fight = adventureCombat(
    factories,
    cache,
    damage,
    () => ({ fighter, costume }),
    (id) => {
      if (!factories[id]) {
        toast('Reopen the two game files to add Sheik to an older save.')
        return
      }
      setFighter(id, costume)
    },
    battle,
  )
  const key = saveKey(room, solo)
  let state,
    saved,
    warned = false,
    ended = false,
    ready = false,
    seen = false
  const status = document.getElementById('status')
  function storageWarning() {
    if (warned) return
    warned = true
    toast('Browser storage is unavailable. Adventure progress may be lost.')
  }
  try {
    const record = JSON.parse(localStorage.getItem(key))
    if (record?.data && atob(record.data).length === 512) saved = record.data
  } catch {
    storageWarning()
  }
  function save(data) {
    if (ended || !frame.contentWindow?.PeerNetwork?.isHost) return
    saved = data
    try {
      localStorage.setItem(key, JSON.stringify({ data, stars: state?.stars || 0 }))
    } catch {
      storageWarning()
    }
  }
  function report(next) {
    if (ended) return
    const changed = state?.stars !== next.stars
    state = next
    if (seen && !ready) window.__sm64AdventureReady()
    if (changed && state.host && saved) save(saved)
    if (ready) {
      status.textContent = solo
        ? 'Adventure · Offline'
        : (room || 'Open adventure') + ' · ' + state.players + '/16' + (state.host ? ' · Host' : '')
    }
  }
  function error(message) {
    if (!ended)
      queueMicrotask(() => {
        if (!ended) fail(message)
      })
  }
  const loadingText = loading.querySelector('span')
  loadingText.textContent = 'Loading the castle…'
  loading.hidden = false
  document.body.classList.add('adventuring')
  const timer = setTimeout(
    () => error('Adventure took too long to start. Try again or choose Offline.'),
    85000,
  )
  window.__sm64Pad = adventureInput
  window.__sm64AdventureReady = () => {
    seen = true
    if (!state?.players || !state.level) return
    ready = true
    clearTimeout(timer)
    loading.hidden = true
  }
  window.__sm64Launch = (child) => {
    if (child !== frame.contentWindow || ended) return
    return {
      rom,
      stock,
      tag,
      room: room || 'open',
      solo,
      fighter,
      costume,
      saved,
      report,
      error,
      save,
      muted: document.getElementById('audio').getAttribute('aria-label') === 'Enable sound',
      loading() {
        loadingText.textContent = solo ? 'Opening your save…' : 'Connecting to the party…'
      },
    }
  }
  const module = () => frame.contentWindow?.Module
  function mute() {
    const muted = document.getElementById('audio').getAttribute('aria-label') === 'Enable sound'
    module()?._adventure_mute?.(+muted)
    const ctx = module()?.SDL2?.audioContext
    if (ctx && !muted && ctx.state === 'suspended') ctx.resume().catch(() => {})
  }
  function flush() {
    module()?._adventure_save?.()
  }
  window.addEventListener('pagehide', flush)
  window.addEventListener('keydown', mute)
  window.addEventListener('click', mute)
  frame.src = './adventure.html'
  document.getElementById('view').before(frame)
  return {
    get ready() {
      return ready
    },
    get appearance() {
      return { fighter: fighter === 'Sk' ? 'Zd' : fighter, costume }
    },
    setEnabled: actors.setEnabled,
    setFighter,
    dispose() {
      if (ended) return
      clearTimeout(timer)
      try {
        flush()
      } catch {}
      ended = true
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('keydown', mute)
      window.removeEventListener('click', mute)
      frame.contentWindow?.PeerNetwork?.shutdown()
      frame.remove()
      actors.dispose()
      fight.dispose()
      loading.hidden = true
      document.body.classList.remove('adventuring')
      delete window.__sm64Launch
      delete window.__sm64AdventureReady
      delete window.__sm64Pad
    },
  }
}
