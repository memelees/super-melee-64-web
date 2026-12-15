import * as T from 'three'
import { loadWhomp } from './whomp.js'
import { loadStar } from './star.js'
import { SUMMITS, RADIUS, COINS } from './sim.js'
import { loadBob, loadCoins } from './bob.js'
import { loadInterior } from './interior.js'
import { shortTag } from './protocol.js'
import { loadStage } from './stage.js'
import { makeWorldActors } from './world-actors.js'

const tau = Math.PI * 2
export const colors = [
  '#f73942',
  '#2886ff',
  '#f5aa04',
  '#00b68d',
  '#af5be5',
  '#fc579f',
  '#ff7426',
  '#02bccf',
]
colors.push(...colors, ...colors, ...colors)
const fallback = { Sk: 'Zd', Wf: 'Fx', Sn: 'Fc', Ts: 'Pk', Dd: 'Dk', Lz: 'Kp', Lc: 'Ns', De: 'Kb' }
const group = (parent, x = 0, y = 0, z = 0) => {
  const o = new T.Group()
  o.position.set(x, y, z)
  parent.add(o)
  return o
}
const flat = (color, props = {}) => new T.MeshBasicMaterial({ color, ...props })
function mesh(parent, geo, color, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(
    geo,
    color.isMaterial ? color : new T.MeshLambertMaterial({ color, flatShading: true }),
  )
  m.position.set(x, y, z)
  parent.add(m)
  return m
}
function disk(p, r, y, color, inner = 0) {
  const m = mesh(p, new T.RingGeometry(inner, r, 96), color, 0, y)
  m.rotation.x = -Math.PI / 2
  return m
}
function lights(scene) {
  scene.add(new T.HemisphereLight(0xfffdf5, 0xb2c9f8, 1.85))
  const sun = new T.DirectionalLight(0xfff5da, 2.1)
  sun.position.set(-4, 8, 4)
  scene.add(sun)
}
function coin(parent, x, y, z, size) {
  const p = group(parent, x, y, z)
  p.scale.setScalar(size)
  const c = mesh(p, new T.CylinderGeometry(0.32, 0.32, 0.1, 12), 0xe99509)
  c.rotation.x = Math.PI / 2
  for (const side of [-1, 1]) {
    mesh(p, new T.TorusGeometry(0.265, 0.054, 6, 12), 0xffdc2a, 0, 0, 0.048 * side)
    mesh(p, new T.BoxGeometry(0.085, 0.31, 0.045), 0xffec4a, 0, 0, 0.075 * side)
  }
  return p
}
function island(parent, x, y, z, r) {
  const p = group(parent, x, y, z)
  p.scale.setScalar(r)
  for (const [rt, rb, h, py, col] of [
    [0.94, 0.3, 0.36, -0.26, 0xad582c],
    [1, 0.89, 0.17, -0.12, 0x97511c],
    [0.99, 1.01, 0.08, -0.044, 0x48b722],
    [0.96, 1, 0.04, 0, 0xb4eb2e],
  ]) {
    mesh(p, new T.CylinderGeometry(rt, rb, h, 16), col, 0, py)
  }
  for (let i = 0; i < 25; i++) {
    const a = (tau * i) / 25
    mesh(
      p,
      new T.DodecahedronGeometry(0.07 + ((i * 17) % 5) * 0.022),
      i % 2 ? 0x65cf22 : 0x8cd527,
      0.93 * Math.sin(a),
      -0.07,
      0.93 * Math.cos(a),
    ).scale.y = 0.82
  }
  for (const [x, z, r] of [
    [-0.75, 0, 0.82],
    [-0.55, -0.42, 0.55],
    [0.69, -0.13, 0.66],
  ]) {
    const tree = group(p, x, 0, z)
    tree.scale.setScalar(r)
    mesh(tree, new T.CylinderGeometry(0.05, 0.06, 0.36, 7), 0x814933, 0, 0.18)
    mesh(tree, new T.IcosahedronGeometry(0.19, 1), 0x159341, 0, 0.45).scale.y = 1.67
    mesh(tree, new T.IcosahedronGeometry(0.153, 1), 0x58c71c, 0, 0.57).scale.y = 1.6
  }
  for (let i = 0; i < 18; i++) {
    const a = (tau * i) / 18,
      r = 0.51 + Math.sin(7 * i) * 0.27
    const f = mesh(
      p,
      new T.IcosahedronGeometry(0.028),
      [0xffb104, 0xffffff, 0xff503d][i % 3],
      r * Math.sin(a),
      0.035,
      r * Math.cos(a),
    )
    f.scale.y = 1.3
  }
  return p
}

export function makeMenu(canvas) {
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 5, -5, 0.1, 160)
  cam.position.z = 50
  lights(scene)
  const clouds = [],
    sparkles = []
  function cloud(x, y, s) {
    const p = group(scene, x, y, -22)
    for (const [cx, cy, cz, r] of [
      [-0.99, 0.02, 0, 0.47],
      [-0.49, 0.18, 0.01, 0.59],
      [0.17, 0.38, -0.16, 0.74],
      [0.82, 0.1, -0.04, 0.49],
      [0.06, -0.01, 0.12, 0.66],
    ]) {
      const b = mesh(p, new T.IcosahedronGeometry(r, 1), 0xf5fbff, cx, cy, cz)
      b.scale.y = 0.84
    }
    p.scale.set(s, s * 0.8, s)
    clouds.push({ p, x })
  }
  for (const [x, y, s] of [
    [-0.99, 0.5, 0.95],
    [-0.28, 0.84, 0.49],
    [0.13, 0.48, 0.7],
    [0.61, 0.9, 0.7],
    [0.98, 0.24, 0.88],
    [-0.86, -0.16, 0.49],
    [0.01, -0.34, 0.54],
    [0.91, -0.53, 0.82],
    [-0.31, -0.89, 0.42],
  ])
    cloud(x, y * 5, s * 1.65)
  for (let i = 0; i < 28; i++) {
    const o = mesh(scene, new T.OctahedronGeometry(1), flat(i % 3 ? 0xffffff : 0xffeb7a))
    sparkles.push(o)
  }
  const main = island(scene, 0, 0, 1, 1),
    preview = group(scene)
  main.rotation.x = 0.2
  const background = [
    island(scene, 0, -3.6, -12, 1.56),
    island(scene, 0, -4.4, -12, 1.15),
    island(scene, 0, 2.5, -21, 0.61),
  ]
  for (const i of background) i.rotation.x = 0.16
  const tokens = [
    coin(main, -0.92, 0.4, 0.32, 0.29),
    coin(main, 0.95, 0.46, 0.18, 0.29),
    coin(main, 0.89, 0.72, 0.12, 0.21),
  ]
  const shade = disk(main, 0.36, 0.027, flat(0x19391d, { opacity: 0.32, transparent: true }))
  let hero,
    turn = 0
  const art = document.querySelector('#art')
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches
  return {
    show(factory, id) {
      if (hero) {
        preview.remove(hero.object)
        hero.dispose()
        hero = null
      }
      if (!factory) return
      hero = factory()
      turn =
        {
          Gw: Math.PI / 2,
          Ms: -1,
          Fe: -1,
          Cl: -0.35,
          Lk: -0.35,
          Mt: -0.35,
          Kb: 0.85,
          Gn: 0.85,
          Ca: 1.05,
          Pr: 1.05,
        }[id] ?? 0.35
      preview.add(hero.object)
    },
    draw(t) {
      const a = art.getBoundingClientRect(),
        w = innerWidth,
        h = innerHeight,
        ratio = w / h
      cam.left = -5 * ratio
      cam.right = 5 * ratio
      cam.updateProjectionMatrix()
      const x = ((a.left + a.width / 2 - w / 2) * 10) / h
      const sy = ((h / 2 - a.top - 0.5 * a.height) * 10) / h
      const r = (Math.min(0.44 * a.width, 0.45 * a.height) * 10) / h
      if (quiet) t = 0
      const y = sy - ((hero ? 0.315 : 0.338) * a.height * 10) / h + 0.054 * Math.sin(t * 1.5)
      main.position.set(x, y, 1)
      main.scale.setScalar(r)
      preview.position.set(x, y + 0.05, 1.03)
      const scale = (Math.min(a.height * 0.4, a.width * 0.54) * 10) / h
      preview.scale.setScalar(scale)
      main.visible = !hero
      for (const el of [...background, ...sparkles, ...clouds.map((c) => c.p)]) el.visible = !hero
      shade.visible = !!hero
      if (hero) {
        hero.pose('idle', t)
        hero.object.rotation.y = turn + Math.sin(t * 0.8) * 0.24
      }
      background[0].position.x = -4.8 * ratio
      background[1].position.x = 4.45 * ratio
      background[2].position.x = 0.38 * ratio
      for (const c of clouds) c.p.position.x = c.x * ratio * 5 + 0.3 * Math.sin(t * 0.32 + c.x * 7)
      for (let i = 0; i < sparkles.length; i++) {
        const s = sparkles[i],
          k = 0.026 + 0.027 * (1 + Math.sin(t * 1.7 + i * 7))
        s.position.set((((i * 0.618) % 1) - 0.5) * ratio * 10, Math.cos(14.1 * i) * 4.98, -6)
        s.scale.set(k, k * 2.3, k)
      }
      for (let i = 0; i < tokens.length; i++) tokens[i].rotation.y = 0.42 + Math.sin(1.7 * t + i * 2) * 0.83
      canvas.render(scene, cam)
    },
  }
}
function floorArt() {
  const c = document.createElement('canvas')
  c.width = c.height = 1536
  const g = c.getContext('2d'),
    n = c.width / 2
  g.translate(n, n)
  for (let j = -8; j < 8; j++)
    for (let i = -8; i < 8; i++) {
      g.fillStyle = (i + j) % 2 ? '#ffe7af' : '#f4d491'
      g.fillRect(i * 96, j * 96, 96, 96)
    }
  function band(r, width, color) {
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.arc(0, 0, r, 0, tau)
    g.stroke()
  }
  band(740, 58, '#b34125')
  band(748, 25, '#fe9323')
  band(700, 9, '#fff6ca')
  band(618, 4, '#dcb772')
  band(270, 12, '#ffecc1')
  band(252, 8, '#e7b359')
  for (let i = 0; i < 48; i++) {
    g.rotate(tau / 48)
    g.fillStyle = i % 6 === 0 ? '#fff8d8' : '#ffd271'
    g.fillRect(-10, 718, 20, 45)
  }
  for (let i = 0; i < 8; i++) {
    g.rotate(tau / 8)
    g.fillStyle = '#c98d3c'
    g.beginPath()
    g.moveTo(0, 660)
    g.lineTo(30, 626)
    g.lineTo(0, 638)
    g.lineTo(-30, 626)
    g.fill()
  }
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = (tau * i) / 10,
      r = i % 2 ? 102 : 210
    g.lineTo(r * Math.sin(a), -r * Math.cos(a))
  }
  g.closePath()
  g.fillStyle = '#fbc451'
  g.fill()
  g.lineWidth = 14
  g.strokeStyle = '#fff5c9'
  g.stroke()
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}
function platform(scene) {
  const p = group(scene)
  disk(p, RADIUS, 0, flat(0xffffff, { map: floorArt() }))
  for (const [rt, rb, h, y, col] of [
    [12, 11.9, 0.22, -0.12, 0xdc8029],
    [11.91, 11.25, 0.53, -0.48, 0xad4226],
    [11.25, 10.4, 0.23, -0.86, 0xf5ac2d],
    [10.4, 9, 0.6, -1.24, 0x6e372d],
  ]) {
    mesh(p, new T.CylinderGeometry(rt, rb, h, 64), col, 0, y)
  }
  const storm = disk(
    p,
    RADIUS,
    0.022,
    new T.ShaderMaterial({
      uniforms: { radius: { value: RADIUS }, clock: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 point; void main(){ point=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader:
        'varying vec2 point;uniform float radius,clock;void main(){float d=length(point)-radius;if(d<-.045)discard;float band=0.5+0.5*sin(9.*d+clock*4.);vec3 c=mix(vec3(.30,.02,.82),vec3(.76,.2,1.),band*0.38);gl_FragColor=d<.11?vec4(1.,.92,1.,.96):vec4(c,.63+band*.13);}',
    }),
  )
  const ring = mesh(
    p,
    new T.CylinderGeometry(1, 1, 0.55, 96, 1, true),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying float v;void main(){v=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying float v;void main(){gl_FragColor=vec4(.73,.27,1.,(1.-v)*.78);}',
    }),
    0,
    0.28,
  )
  return (radius, t) => {
    ring.visible = storm.visible = radius < RADIUS - 0.001
    storm.material.uniforms.radius.value = radius
    storm.material.uniforms.clock.value = t
    ring.scale.set(radius, 1, radius)
  }
}
const exp = (speed, dt) => 1 - Math.exp(-speed * dt)
const lerp = T.MathUtils.lerp
const v = new T.Vector3()
export function createWorld(renderer, rom, factories, terrain = null, cache) {
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(46, 1, 0.09, 400)
  scene.background = new T.Color(0x57bbff)
  lights(scene)
  const map = terrain?.mapId
  const stage =
    map === 'whomp'
      ? loadWhomp(rom)
      : map === 'bob'
        ? loadBob(rom)
        : map === 'lobby'
          ? loadInterior(rom)
          : loadStage(rom, { clearArena: !terrain })
  if (!terrain) stage.object.position.set(0, -11, -12)
  if (map === 'lobby') scene.background = new T.Color(0x14131a)
  scene.add(stage.object)
  const trees = []
  if (terrain)
    stage.object.traverse((obj) => {
      if (obj.name === 'Tree') trees.push(obj)
    })
  const ray = new T.Line3(),
    probe = new T.Vector3(),
    nearest = new T.Vector3()
  const zone = terrain
    ? mesh(
        scene,
        new T.CylinderGeometry(1, 1, 260, 120, 1, true),
        flat(0x9e46ff, { transparent: true, opacity: 0.37, side: T.DoubleSide, depthWrite: false }),
      )
    : null
  const updateZone = terrain ? null : platform(scene),
    tokens = terrain ? [] : COINS.map((c) => coin(scene, c.x, 0.85, c.z, 1))
  const star = SUMMITS[map] ? loadStar(rom) : null
  if (star) {
    star.object.position.copy(SUMMITS[map])
    scene.add(star.object)
  }
  const newCoin = terrain ? loadCoins(rom) : null
  const actors = new Map(),
    sparks = [],
    dust = new T.OctahedronGeometry(1),
    sounds = new Map()
  const look = new T.Vector3(),
    desired = new T.Vector3()
  let shake = 0,
    cut = true,
    following,
    fighters
  const markers = document.querySelector('#labels')
  function remove(id) {
    const a = actors.get(id)
    if (!a) return
    a.tag.remove()
    if (a.native) fighters.remove(a.native)
    else a.f.dispose()
    scene.remove(a.root)
    actors.delete(id)
    a.shadow.geometry.dispose()
    a.shadow.material.dispose()
    a.arc?.geometry.dispose()
    a.arc?.material.dispose()
    a.ring.geometry.dispose()
    a.ring.material.dispose()
    a.bubble.geometry.dispose()
    a.bubble.material.dispose()
  }
  function add(p) {
    const factory = factories[p.fighter] || factories[fallback[p.fighter]] || factories.Fx
    const color = factories[p.fighter] ? p.costume : 0
    const root = group(scene, p.x, p.y, p.z)
    const native = fighters?.create(root, p, factory, color)
    const f = native ? null : factory(color)
    if (f) root.add(f.object)
    const shadow = disk(
      root,
      0.65,
      0.03,
      flat(0x321b28, { transparent: true, opacity: 0.34, depthWrite: false }),
    )
    const ring = disk(root, 0.79, 0.041, flat(colors[p.slot]), 0.7)
    const bubble = mesh(
      root,
      new T.IcosahedronGeometry(1.19, 2),
      new T.MeshPhongMaterial({
        color: colors[p.slot],
        transparent: true,
        opacity: 0.43,
        depthWrite: false,
        specular: 0xffffff,
        shininess: 24,
      }),
      0,
      0.91,
    )
    const arc = native
      ? null
      : mesh(
          root,
          new T.RingGeometry(1.38, 1.58, 22, 1, -1.19, 2.38),
          flat(0xffffdc, { transparent: true, side: T.DoubleSide, depthWrite: false }),
          0,
          1,
        )
    const tag = document.createElement('div')
    tag.className = 'tag'
    tag.style.setProperty('--team', colors[p.slot])
    markers.append(tag)
    const a = {
      f,
      native,
      root,
      tag,
      shadow,
      arc,
      ring,
      bubble,
      fighter: p.fighter,
      costume: p.costume,
      id: p.id,
      slot: p.slot,
    }
    actors.set(p.id, a)
    return a
  }
  function effects(ev, me) {
    if (!['hit', 'ko', 'heal', 'storm', 'jump', 'dodge', 'spawn', 'block'].includes(ev.type)) return
    const impact = ev.type === 'hit',
      ko = ev.type === 'ko'
    if ((impact || ko) && (ev.target === me || ev.id === me)) shake = ko ? 0.21 : 0.12
    const tint =
      ev.type === 'heal'
        ? 0x5cff83
        : ev.type === 'storm'
          ? 0xa52eff
          : impact
            ? 0xff8c0d
            : ko
              ? 0xf04a1c
              : 0xe6f5ff
    if (!sounds.has(tint)) sounds.set(tint, flat(tint))
    if (!sounds.has(0xfff8bc)) sounds.set(0xfff8bc, flat(0xfff8bc))
    for (let i = 0; i < (ko ? 28 : impact ? 13 : 6); i++) {
      const m = mesh(
        scene,
        dust,
        sounds.get(i % 2 ? tint : 0xfff8bc),
        ev.x,
        Math.max(terrain ? -120 : 0.1, ev.y + (impact ? 1 : 0)),
        ev.z,
      )
      const velocity = new T.Vector3(Math.random() - 0.5, Math.random() - 0.26, Math.random() - 0.5)
      velocity.multiplyScalar(ko ? 20 : impact ? 13 : 5)
      m.lookAt(v.copy(m.position).add(velocity))
      sparks.push({ m, velocity, life: ko ? 0.58 : 0.29 })
    }
  }
  function update(data, me, t, dt, elapsed, orbit) {
    if (!!data.native !== !!fighters) {
      if (fighters || actors.size) reset()
      if (data.native) fighters = makeWorldActors(scene, cam, factories, cache)
    }
    stage.update(t)
    if (zone) {
      zone.visible = data.mode === 'royale'
      zone.position.set(data.center.x, 0, data.center.z)
      zone.scale.set(data.radius, 1, data.radius)
    } else updateZone(data.radius, t)
    for (const [i, c] of data.coins.entries()) {
      if (terrain) {
        if (!tokens[i]) {
          tokens[i] = newCoin()
          scene.add(tokens[i].object)
        }
        const token = tokens[i]
        token.object.visible = c.active
        if (c.active) {
          token.object.position.set(c.x, c.y + 0.82 + Math.sin(t * 2.8 + i) * 0.1, c.z)
          token.update(t + i * 0.15)
        }
        continue
      }
      const token = tokens[i]
      token.visible = c.active
      token.rotation.y = t * 2.65 + i
      token.position.y = 0.84 + Math.sin(t * 2.8 + i) * 0.1
    }
    for (const id of actors.keys()) if (!data.players.some((p) => p.id === id && p.alive)) remove(id)
    let focus =
      data.players.find((p) => p.id === me && p.alive) ||
      data.players.find((p) => p.id === following && p.alive) ||
      data.players.find((p) => p.alive)
    if (focus?.id !== following) cut = true
    following = focus?.id
    if (star) {
      star.object.visible = data.mode === 'brawl' && !focus?.star
      star.update(t)
    }
    for (const p of data.players) {
      if (!p.alive) continue
      let a = actors.get(p.id)
      if (a && (a.fighter !== p.fighter || a.costume !== p.costume || a.slot !== p.slot)) {
        remove(p.id)
        a = null
      }
      const range = terrain && focus ? Math.hypot(p.x - focus.x, p.z - focus.z) : 0
      if (range > 66) {
        if (a) {
          a.root.visible = false
          a.tag.hidden = true
        }
        continue
      }
      if (!a) a = add(p)
      a.root.visible = true
      a.range = range
      const local = p.id === me
      const { root, f, shadow, arc, ring, bubble } = a
      const delay = local ? 0 : Math.min(0.07, elapsed + 0.032)
      v.set(p.x + p.vx * delay, p.y + p.vy * delay, p.z + p.vz * delay)
      root.position.lerp(v, root.position.distanceTo(v) > 3 ? 1 : exp(local ? 42 : 30, dt))
      const pose = range < 22 || t - (a.posed ?? -1) > 0.08
      a.scale = a.native ? p.itemScale || 1 : 1
      if (a.native) fighters.update(a.native, p, pose)
      else {
        const yaw = p.yaw - f.object.rotation.y
        f.object.rotation.y += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * exp(26, dt)
        if (pose) f.pose(p.pose, p.time + delay, p.moveDir)
      }
      if (pose) a.posed = t
      const guard = !a.native && p.pose === 'shield'
      bubble.visible = guard || (p.invuln > 0.01 && p.pose !== 'dodge' && data.phase === 'live')
      if (bubble.visible) {
        bubble.scale.setScalar(guard ? 1.1 - 0.4 * p.time : a.scale)
        bubble.position.y = 0.91 * a.scale
        bubble.material.opacity = guard ? 0.43 : 0.15
      }
      const pos = root.position
      const ground = terrain
        ? Math.max(terrain.floor(pos.x, pos.y + 0.39, pos.z), terrain.water(pos.x, pos.z))
        : 0
      const onStage = terrain
        ? Number.isFinite(ground) && pos.y > ground - 1
        : Math.hypot(p.x, p.z) <= RADIUS + 0.1 && p.y >= -0.05
      shadow.visible = onStage
      ring.visible = onStage && local
      if (onStage) {
        shadow.position.y = ground + 0.032 - pos.y
        ring.position.y = ground + 0.046 - pos.y
        shadow.scale.setScalar(a.scale * Math.max(0.1, 1 - 0.09 * Math.max(0, pos.y - ground)))
        ring.scale.setScalar(a.scale)
      }
      const special = p.pose === 'special',
        u = p.time - (special ? 0.1 : 0)
      if (arc) arc.visible = (special || p.pose === 'attack') && u >= 0 && u < 0.24
      if (arc?.visible) {
        arc.material.color.set(special ? 0xffc721 : 0xfffced)
        arc.material.opacity = 1 - u * 3.8
        arc.scale.setScalar((special ? 1.28 : 0.89) + u * 1.1)
        if (Math.abs(p.moveDir) === 1) {
          arc.rotation.set(0, p.yaw + Math.PI / 2, p.moveDir * (Math.PI / 2 - 0.55 + u * 4), 'YXZ')
        } else arc.rotation.set(-Math.PI / 2, p.yaw - Math.PI / 2 + u * 6 - 0.6, 0, 'YXZ')
      }
      const title = shortTag(p.name)
      if (a.tag.textContent !== title) a.tag.textContent = title
      a.tag.classList.toggle('mine', local)
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      s.life -= dt
      if (s.life <= 0) {
        scene.remove(s.m)
        sparks.splice(i, 1)
        continue
      }
      s.m.position.addScaledVector(s.velocity, dt)
      s.velocity.y -= 12 * dt
      s.m.scale.set(s.life * 0.38, s.life * 0.38, s.life * 1.35)
    }
    cam.aspect = innerWidth / innerHeight
    cam.fov = terrain ? (cam.aspect < 1 ? 73 : 59) : cam.aspect < 1 ? 59 : 46
    cam.updateProjectionMatrix()
    const fp = actors.get(focus?.id)?.root.position || v.set(0, 0, 0)
    if (terrain) {
      const { yaw, pitch, zoom } = orbit
      const dist = zoom * (cam.aspect < 1 ? 1.23 : 1)
      const h = Math.cos(pitch) * dist
      const origin = new T.Vector3(fp.x, fp.y + 1.36 * (actors.get(following)?.scale || 1), fp.z)
      desired.set(fp.x + Math.sin(yaw) * h, origin.y + Math.sin(pitch) * dist, fp.z + Math.cos(yaw) * h)
      const corrected = terrain.camera(origin, desired)
      cam.position.copy(corrected)
      const gap = cam.position.distanceTo(origin)
      if (gap < 1.2) {
        const raised = terrain.camera(origin, {
          x: origin.x + Math.sin(yaw) * 0.45,
          y: origin.y + 3,
          z: origin.z + Math.cos(yaw) * 0.45,
        })
        if (origin.distanceTo(raised) > gap) cam.position.copy(raised)
      }
      // Trees are flat billboards. Cull only trees between the lens and player.
      ray.set(cam.position, origin)
      for (const tree of trees) {
        probe.copy(tree.position)
        probe.y += 3
        const along = ray.closestPointToPointParameter(probe, true)
        ray.at(along, nearest)
        tree.visible =
          along >= 0.99 ||
          Math.hypot(nearest.x - probe.x, nearest.z - probe.z) > 2.3 ||
          Math.abs(nearest.y - probe.y) > 3.25
      }
      look.copy(origin)
      look.y += Math.min(1.4, gap * 0.137)
    } else {
      const wide = data.phase === 'countdown'
      const bias = wide ? 0.22 : 0.76
      const x = fp.x * bias,
        z = fp.z * bias
      const spread = data.players
        .filter((p) => p.alive && p.id !== following)
        .reduce((n, p) => Math.min(n, Math.hypot(p.x - fp.x, p.z - fp.z)), 20)
      const distance =
        (wide ? 32 : 13.7 + Math.min(spread, 10) * 0.58) * Math.max(1, Math.min(1.45, 1.06 / cam.aspect))
      const y = Math.max(0, fp.y * 0.38)
      const a = cut ? 1 : exp(5, dt)
      look.lerp(desired.set(x, wide ? 4.9 : y + 1.12, z - 0.65), a)
      cam.position.lerp(desired.set(x, (wide ? 0.42 : 0.58) * distance + y, z + 0.83 * distance), a)
    }
    cut = false
    shake *= Math.exp(-14 * dt)
    cam.lookAt(look.x + shake * Math.cos(160 * t), look.y + shake * Math.sin(130 * t), look.z)
    if (terrain)
      for (const a of actors.values()) {
        if (!a.root.visible || a.id === following) continue
        v.copy(a.root.position)
        v.y += a.scale
        a.root.visible = v.distanceTo(cam.position) > 1.75 * a.scale
      }
    fighters?.drawItems(data.items || [], data.tick)
    renderer.render(scene, cam)
    const used = []
    const ordered = [...actors.values()].sort(
      (a, b) => Number(b.id === me) - Number(a.id === me) || a.range - b.range,
    )
    for (const a of ordered) {
      if (!a.root.visible || a.range > 23) {
        a.tag.hidden = true
        continue
      }
      v.copy(a.root.position)
      v.y += 2.16 * a.scale
      if (terrain && a.id !== me && t - (a.tagTime ?? -1) > 0.15) {
        a.tagTime = t
        const hit = terrain.camera(cam.position, v)
        a.occluded = v.distanceTo(hit) > 0.37
      }
      v.project(cam)
      const x = Math.round(((1 + v.x) * innerWidth) / 2)
      let y = Math.round(((1 - v.y) * innerHeight) / 2)
      a.tag.hidden = a.occluded || Math.abs(v.x) > 1.03 || Math.abs(v.y) > 1.05 || v.z > 1 || v.z < -1
      if (a.tag.hidden) continue
      if (terrain) {
        const overlap = () => used.some(([a, b]) => Math.abs(a - x) < 54 && Math.abs(b - y) < 21)
        if (overlap()) y -= 22
        if (overlap()) {
          a.tag.hidden = true
          continue
        }
        used.push([x, y])
      }
      a.tag.style.transform = 'translate(-50%,-100%) translate(' + x + 'px,' + y + 'px)'
    }
  }
  function reset() {
    for (const id of actors.keys()) remove(id)
    fighters?.dispose()
    fighters = null
    for (const s of sparks) scene.remove(s.m)
    sparks.length = 0
    cut = true
    following = null
  }
  return { update, effects, reset }
}
