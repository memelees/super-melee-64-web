import { decodeMusic } from './music.js'
const $ = (id) => document.getElementById(id)
let ctx,
  master,
  song,
  music,
  muted = false
function unlock() {
  if (!window.AudioContext) return
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.48
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
}
document.addEventListener('pointerdown', unlock)
document.addEventListener('keydown', unlock)
$('audio').onclick = () => {
  muted = !muted
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.48, ctx.currentTime, 0.016)
  $('audio').setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound')
  $('audio')
    .querySelector('use')
    .setAttribute('href', muted ? '#mute' : '#sound')
}
export function soundtrack(bytes) {
  if (song) {
    song.stop()
    song = null
  }
  if (!bytes) return
  unlock()
  if (!ctx) return
  try {
    if (!music) music = decodeMusic(bytes, ctx)
    song = ctx.createBufferSource()
    Object.assign(song, music, { loop: true })
    const level = ctx.createGain()
    level.gain.value = 0.27
    song.connect(level)
    level.connect(master)
    song.start()
  } catch (e) {
    console.warn(e.message)
  }
}
function tone(from, to, duration, wave = 'sine', amp = 0.15, delay = 0) {
  if (!ctx || muted || document.hidden) return
  const start = ctx.currentTime + delay
  const osc = ctx.createOscillator(),
    env = ctx.createGain()
  osc.type = wave
  osc.frequency.setValueAtTime(from, start)
  osc.frequency.exponentialRampToValueAtTime(to, start + duration)
  env.gain.setValueAtTime(0.001, start)
  env.gain.linearRampToValueAtTime(amp, start + 0.005)
  env.gain.exponentialRampToValueAtTime(0.001, start + duration)
  osc.connect(env)
  env.connect(master)
  osc.start(start)
  osc.stop(start + duration + 0.01)
}
export function sound(kind) {
  switch (kind) {
    case 'throw':
    case 'hit':
      tone(175, 31, 0.2, 'triangle', 0.7)
      tone(740, 65, 0.08, 'sawtooth', 0.14)
      break
    case 'grab':
    case 'block':
      tone(1300, 980, 0.24)
      tone(700, 550, 0.13, 'triangle', 0.24)
      break
    case 'ko':
      tone(430, 48, 0.57, 'sawtooth', 0.13)
      tone(148, 33, 0.48, 'triangle', 0.54)
      break
    case 'heal':
      tone(880, 880, 0.12)
      tone(1350, 1420, 0.3, 'sine', 0.18, 0.08)
      break
    case 'jump':
      tone(255, 602, 0.18, 'triangle', 0.15)
      break
    case 'special':
      tone(120, 560, 0.27, 'sawtooth', 0.06)
      break
    case 'dodge':
    case 'attack':
      tone(370, 80, 0.14, 'triangle', 0.17)
      break
    case 'storm':
      tone(118, 90, 0.14, 'square', 0.09)
      break
    case 'tick':
      tone(510, 510, 0.18)
      break
    case 'go':
      tone(630, 1240, 0.33, 'triangle', 0.36)
      break
    case 'choose':
      tone(512, 670, 0.098, 'triangle', 0.2)
      break
    case 'result':
      for (const [i, n] of [392, 523, 659, 784].entries()) tone(n, n, 0.37, 'triangle', 0.32, i * 0.105)
  }
}

const keys = new Set(),
  touch = new Map(),
  taps = new Set()
let sx = 0,
  sz = 0,
  stickId
export function release() {
  drag = null
  keys.clear()
  touch.clear()
  taps.clear()
  sx = sz = 0
  stickId = null
  $('stick').firstChild.style.transform = ''
}
const actions = {
  Space: 'jump',
  KeyL: 'jump',
  KeyJ: 'attack',
  Comma: 'attack',
  KeyK: 'special',
  KeyQ: 'up',
  KeyE: 'down',
  ShiftLeft: 'grab',
  ShiftRight: 'shield',
  KeyI: 'dodge',
}
const active = () => !$('hud').hidden && !document.querySelector('dialog[open]')
window.addEventListener('keydown', (e) => {
  if (!active() || e.altKey || e.ctrlKey || e.metaKey) return
  if (actions[e.code] || e.code.startsWith('Arrow')) e.preventDefault()
  if (!e.repeat && actions[e.code]) taps.add(actions[e.code])
  keys.add(e.code)
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
window.addEventListener('blur', release)
document.addEventListener('visibilitychange', () => {
  release()
  if (master) master.gain.setTargetAtTime(muted || document.hidden ? 0 : 0.48, ctx.currentTime, 0.012)
})
const stick = $('stick')
function steer(e) {
  if (stickId !== e.pointerId) return
  const r = stick.getBoundingClientRect(),
    x = e.clientX - r.left - r.width / 2,
    y = e.clientY - r.top - r.height / 2
  const scale = Math.max(r.width * 0.36, Math.hypot(x, y))
  sx = x / scale
  sz = y / scale
  stick.firstChild.style.transform = 'translate(' + sx * r.width * 0.31 + 'px,' + sz * r.height * 0.31 + 'px)'
}
stick.onpointerdown = (e) => {
  stickId = e.pointerId
  stick.setPointerCapture(stickId)
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = (e) => {
  if (e.pointerId === stickId) {
    sx = sz = 0
    stickId = null
    stick.firstChild.style.transform = ''
  }
}
for (const el of document.querySelectorAll('[data-btn]')) {
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId)
    touch.set(e.pointerId, el.dataset.btn)
    taps.add(el.dataset.btn)
  }
  el.onlostpointercapture = (e) => touch.delete(e.pointerId)
}
export function controls(seq, orbit = null) {
  const input = {
    t: 'input',
    seq,
    x: 0,
    z: 0,
    jump: false,
    attack: false,
    dodge: false,
    special: false,
    shield: false,
    grab: false,
    up: false,
    down: false,
  }
  if (!active() || document.hidden) return input
  const pad = navigator.getGamepads?.()?.find((p) => p?.connected)
  const down = (i) => pad?.buttons[i]?.pressed || false
  const axis = (i) => (Math.abs(pad?.axes[i]) > 0.18 ? pad.axes[i] : 0)
  const key = (a, b) => keys.has(a) || keys.has(b)
  const clamp = (v) => Math.max(-1, Math.min(1, v))
  input.x = clamp(
    +key('KeyD', orbit ? null : 'ArrowRight') - key('KeyA', orbit ? null : 'ArrowLeft') + axis(0) + sx,
  )
  input.z = clamp(
    +key('KeyS', orbit ? null : 'ArrowDown') - key('KeyW', orbit ? null : 'ArrowUp') + axis(1) + sz,
  )
  if (orbit) {
    const { x, z } = input,
      a = orbit.yaw,
      c = Math.cos(a),
      s = Math.sin(a),
      scale = Math.max(1, Math.hypot(x, z))
    input.x = clamp((x * c + z * s) / scale)
    input.z = clamp((z * c - x * s) / scale)
  }
  input.jump = down(2) || down(3)
  input.special = down(1)
  input.attack = down(0)
  input.dodge = down(10)
  input.shield = (pad?.buttons[7]?.value || 0) > 0.3
  input.up = down(4)
  input.down = (pad?.buttons[6]?.value || 0) > 0.3
  input.grab = down(5)
  for (const code of keys) if (actions[code]) input[actions[code]] = true
  for (const action of touch.values()) input[action] = true
  for (const action of taps) input[action] = true
  taps.clear()
  return input
}

let drag = null
export const orbit = { yaw: 0, pitch: 0.3, zoom: 9 }
export function resetOrbit(map) {
  Object.assign(orbit, {
    yaw: map === 'whomp' ? -1.09 : map === 'bob' ? -0.84 : map === 'lobby' ? 1.05 : 0,
    pitch: map === 'lobby' ? 0.29 : 0.27,
    zoom: map === 'lobby' ? 7.2 : 9.3,
  })
}
const bound = (x, a, b) => Math.min(b, Math.max(a, x))
addEventListener('pointerdown', (e) => {
  if (!active() || e.target.closest('button, #stick, dialog, header, input')) return
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
})
addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag?.id || !active()) return
  orbit.yaw -= (e.clientX - drag.x) * 0.006
  orbit.pitch = bound(orbit.pitch + (e.clientY - drag.y) * 0.005, -0.12, 1.17)
  drag.x = e.clientX
  drag.y = e.clientY
})
for (const type of ['pointerup', 'pointercancel'])
  addEventListener(type, (e) => {
    if (drag?.id === e.pointerId) drag = null
  })
addEventListener(
  'wheel',
  (e) => {
    if (active()) orbit.zoom = bound(orbit.zoom + e.deltaY * 0.012, 3.2, 19)
  },
  { passive: true },
)
let swap = false,
  travel = false
export function cameraInput(dt, mine) {
  if (!active()) return
  const pad = navigator.getGamepads?.()?.find((p) => p?.connected)
  const axis = (i) => (Math.abs(pad?.axes[i]) > 0.16 ? pad.axes[i] : 0)
  orbit.yaw +=
    (+keys.has('ArrowLeft') -
      keys.has('ArrowRight') +
      Number(!!pad?.buttons[14]?.pressed) -
      Number(!!pad?.buttons[15]?.pressed) -
      axis(2)) *
    dt *
    2.56
  orbit.pitch = bound(
    orbit.pitch +
      (+keys.has('ArrowDown') -
        keys.has('ArrowUp') +
        Number(!!pad?.buttons[13]?.pressed) -
        Number(!!pad?.buttons[12]?.pressed) +
        axis(3)) *
        dt *
        1.5,
    -0.12,
    1.17,
  )
  if (mine && (keys.has('KeyC') || pad?.buttons[11]?.pressed)) orbit.yaw = mine.yaw + Math.PI
  const b = !!pad?.buttons[8]?.pressed,
    f = !!pad?.buttons[9]?.pressed
  if (b && !swap) $('swap').click()
  if (f && !travel && !$('travel').hidden) $('travel').click()
  swap = b
  travel = f
}

// The adventure engine polls one packed controller state per simulation tick.
// Share the fighter picker's keyboard, touch and gamepad input paths.
export let fighterControls = {}
export function adventureInput() {
  fighterControls = {}
  if (!active() || document.hidden) return 0
  const input = controls(0, { yaw: 0 })
  const pad = navigator.getGamepads?.()?.find((p) => p?.connected)
  const down = (i) => !!pad?.buttons[i]?.pressed
  const axis = (i) => pad?.axes[i] || 0
  const pressed = (code) => keys.has(code)
  fighterControls = input
  input.pound = input.down && (pressed('KeyF') || input.dodge)
  const a = input.jump || (!input.pound && pressed('KeyF'))
  const b = input.attack || input.grab || (!input.pound && pressed('KeyF'))
  const z = input.down && !input.special && !input.attack
  let buttons = (a ? 0x8000 : 0) | (b ? 0x4000 : 0) | (z ? 0x2000 : 0)
  if (pressed('Enter') || pressed('KeyP') || down(9)) buttons |= 0x1000
  if (pressed('KeyC') || down(11)) buttons |= 16
  if (pressed('ArrowUp') || axis(3) < -0.55 || down(12)) buttons |= 8
  if (pressed('ArrowDown') || axis(3) > 0.55 || down(13)) buttons |= 4
  if (pressed('ArrowLeft') || axis(2) < -0.55 || down(14)) buttons |= 2
  if (pressed('ArrowRight') || axis(2) > 0.55 || down(15)) buttons |= 1
  const gain = (pressed('KeyV') ? 47 : 80) / Math.max(1, Math.hypot(input.x, input.z))
  return buttons | ((Math.round(input.x * gain) & 255) << 16) | ((Math.round(-input.z * gain) & 255) << 24)
}
