import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readDisc } from '../public/import.js'
import { loadFighter, roster, extraRoster } from '../public/fighter.js'
import { fightingData } from '../public/subactions.js'
import { article } from '../public/articles.js'
import { controller } from '../public/fighter-step.js'
import { POSE as P } from '../public/moves.js'

// Flat test floor. Only world integration is mocked, with two fighter
// samples taken by the actual Adventure controller on every update.
function stage(id, model, data, raw, air = false) {
  const f = controller(id, model, data)
  const m = f.state
  m.item = (kind, q) => article(raw, id, kind, q)
  const view = new Float32Array([
    0,
    air ? 3300 : 0,
    0,
    0,
    0,
    0,
    air ? 0 : 1,
    0,
    0,
    0,
    1,
    16,
    1,
    0,
    4,
    2176,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ])
  const hits = [],
    shots = new Set(),
    poses = new Set()
  let peak = 0
  const duel = {
    tick(m, active) {
      hits.push(...active)
      poses.add(m.pose)
      for (const shot of m.shots) shots.add(shot.kind)
    },
  }
  function step(buttons = {}, mag = 0, yaw = 0) {
    view[4] = yaw
    view[5] = mag
    view[18]++
    f.update(view, buttons, duel, () => 0)
    assert(view.every(Number.isFinite), id + ' invalid position or speed')
    view[0] += view[7]
    view[1] += view[8]
    view[2] += view[9]
    peak = Math.max(peak, view[1])
    if (view[1] <= 0) {
      view[6] = 1
      view[1] = 0
      view[8] = 0
    }
  }
  return {
    m,
    view,
    hits,
    shots,
    poses,
    step,
    get peak() {
      return peak
    },
  }
}

test('two ticks per step, a phase-zero projectile, and a launch that survives hitlag', () => {
  const attrs = { friction: 0.1, gravity: 0.2, terminal: 2, fast: 3, drag: 0.01, land: 4 }
  const model = { move: (pose) => ({ duration: pose === P.special ? 2 : 10, index: pose }) }
  const data = {
    attributes: attrs,
    script: () => ({ events: [], vars: [{ frame: 0, value: 1 }], releases: [] }),
  }
  const s = stage('Fx', model, data)
  s.step({ special: true })
  assert.equal(s.m.pose, P.special2)
  assert.equal(s.m.frame, 0)
  s.step()
  assert(s.shots.has('laser'))
  assert.equal(s.hits.length, 1)
  Object.assign(s.m, { hitlag: 2, stun: 8, vy: 52, pose: P.hit })
  s.step()
  s.step()
  assert.equal(s.view[1], 0)
  s.step()
  assert(s.view[1] > 40)
  assert.equal(s.m.pose, P.hit)
})

const file = process.env.AKANEIA_ISO || process.env.MELEE_ISO
test(
  'local disc scripts drive fighter movement, hit frames, charging and directional actions',
  { skip: !file },
  async () => {
    const { read } = await readDisc(await openAsBlob(file))
    const expanded = (await read('MnSlChr.usd')).length === 2312578
    const list = [...roster, ...(expanded ? extraRoster : []), { id: 'Sk' }]
    for (const { id } of list) {
      const model = await loadFighter(read, id)
      const raw = await read('Pl' + id + '.dat')
      const data = fightingData(raw)
      const script = (p, d = 0) => data.script(model.move(p, d).index)
      const make = (air) => stage(id, model, data, raw, air)
      try {
        if (id === 'Fx') {
          assert.equal(data.attributes.squat, 3)
          assert(Math.abs(data.attributes.run - 2.2) < 0.001)
          assert.equal(script(P.jab).events[0].damage, 4)
          assert.equal(script(P.grab).start, 6)
          assert.equal(script(P.throw, 1).throwFrame, 8)
          assert.equal(article(raw, id, 'laser').damage, 3)
          const s = make()
          s.step({ jump: true })
          assert.equal(s.m.pose, P.jumpsquat)
          s.step({ jump: true })
          assert.equal(s.m.pose, P.jump)
          s.step()
          s.step({ jump: true })
          assert.equal(s.m.pose, P.doublejump)
          assert.equal(s.m.jumps, 2)
        }
        if (id === 'Pr') assert.equal(data.attributes.jumps, 6)
        if (id === 'Mr') {
          assert.deepEqual([script(P.jab).start, script(P.jab).last], [2, 4])
          assert.equal(script(P.special).releases[0], 14)
          const s = make()
          s.step({ attack: true }, 1)
          for (let j = 0; j < 20; j++) s.step({ attack: true })
          assert.equal(s.m.pose, P.smash)
          assert.equal(s.m.frame, script(P.smash, 2).charge.frame)
          assert.equal(s.hits.length, 0)
          for (let j = 0; j < 10; j++) s.step()
          assert(s.hits.some((h) => h.damage > 18))
        }
        for (const air of [false, true])
          for (const key of ['attack', 'special']) {
            for (const dir of [0, 1, -1, 2, ...(air && key === 'attack' ? [-2] : [])]) {
              const s = make(air)
              const label = [id, air ? 'air' : 'ground', key, dir].join(' ')
              s.step(
                { [key]: true, up: dir === 1, down: dir === -1 },
                Math.abs(dir) === 2 ? 1 : 0,
                dir === -2 ? Math.PI : 0,
              )
              assert.equal(s.m.direction, dir, label)
              for (let n = 1; n < 210; n++) s.step({ [key]: n < 14 })
              assert.equal(s.m.pose, P.idle, label + ' still locked')
              if (key === 'attack')
                assert(
                  s.hits.some((h) => h.damage > 0),
                  label + ' missing hit',
                )
              for (const h of s.hits)
                assert(
                  [h.ax, h.ay, h.az, h.bx, h.by, h.bz, h.radius, h.damage, h.angle, h.growth, h.base].every(
                    Number.isFinite,
                  ),
                  label,
                )
              if (key === 'special' && dir === 0) {
                const shot = {
                  Fx: 'laser',
                  Mr: 'fire',
                  Pk: 'electric',
                  Sk: 'needle',
                  Ss: 'charge',
                  Lk: 'arrow',
                  Mt: 'shadow',
                }[id]
                if (shot) assert(s.shots.has(shot), label + ' missing ' + shot)
              }
              if (key === 'special' && dir === 1 && !air && !['Ys', 'Pr'].includes(id))
                assert(s.peak > 100, label + ' failed to rise')
            }
          }
      } finally {
        model.dispose()
      }
    }
  },
)

test('3D aim respects the cone and occlusion, steering preserves speed, and DI rotates the launch', async () => {
  const { candidate, guide, influence } = await import('../public/aim.js')
  const targets = [
    { x: 120, y: 0, z: -50 },
    { x: 90, y: 0, z: 245 },
  ]
  const m = { x: 0, y: 0, z: 0, yaw: 0, targets: () => targets }
  assert.equal(candidate(m), targets[1])
  m.blocked = () => 1
  assert.equal(candidate(m), null)
  m.blocked = () => 0
  const shot = { x: 0, y: 80, z: 0, vx: 0, vz: 140, age: 0 }
  guide(m, shot)
  assert(shot.vx > 0 && shot.vx < 20)
  assert(Math.abs(Math.hypot(shot.vx, shot.vz) - 140) < 0.001)
  Object.assign(m, { vx: 0, vy: 60, vz: 0, launchYaw: 0 })
  influence(m, { x: 0, z: 1, mod: 0, mag: 1 })
  assert(m.vz > 18 && m.vz < 19)
  assert(Math.abs(Math.hypot(m.vy, m.vz) - 60) < 0.001)
})
