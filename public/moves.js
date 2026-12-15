// Adventure action numbers shared with the simulation. The first sixteen
// poses belong to CoopDX's own cutscenes, swimming and scripted actions.
export const POSE = Object.freeze({
  idle: 16,
  walk: 17,
  run: 18,
  dash: 19,
  brake: 20,
  jumpsquat: 21,
  jump: 22,
  doublejump: 23,
  fall: 24,
  land: 25,
  crouch: 26,
  jab: 27,
  jab2: 28,
  jab3: 29,
  dashattack: 30,
  tilt: 31,
  smash: 32,
  aerial: 33,
  special: 34,
  airspecial: 35,
  shield: 36,
  roll: 37,
  dodge: 38,
  airdodge: 39,
  hit: 40,
  tumble: 41,
  grab: 42,
  hold: 43,
  pummel: 44,
  throw: 45,
  held: 46,
  helpless: 47,
  walljump: 48,
  special2: 49,
  airspecial2: 50,
  special3: 51,
  airspecial3: 52,
})

// Names on the animation archives vary across fighters. Each column
// selects a neutral, side, up or down special. Within one column, name the
// available stages of the move in playback order. Try the airborne version
// first whenever the fighter has a separate one.
const specials = {
  Mr: ['N', 'S', 'Hi', 'Lw'],
  Gw: ['N', 'S', 'Hi', 'Lw LwCatch LwShoot'],
  Fx: ['NStart NLoop NEnd', 'SStart S SEnd', 'HiHold Hi HiFall', 'LwStart LwLoop LwEnd'],
  Ca: ['N', 'SStart S', 'Hi HiCatch HiThrow', 'Lw LwEnd'],
  Pk: ['N', 'SStart S SEnd', 'HiStart HiEnd', 'LwStart LwLoop LwEnd'],
  Lg: ['N', 'SStart S SEnd', 'Hi', 'Lw'],
  Dk: ['NStart NLoop N', 'S', 'Hi', 'LwStart LwLoop LwEnd'],
  Pr: ['NStartR N NEndR', 'S', 'HiR', 'LwR'],
  Kb: ['N NLoop NEnd', 'S', 'Hi1 Hi2 Hi4', 'Lw1 Lw2'],
  Kp: ['NStart N NEnd', 'SStart SHit SEndF', 'Hi', 'Lw LwLanding'],
  Lk: ['NStart NLoop NEnd', 'S1 S2', 'Hi', 'Lw'],
  Ms: ['NStart NLoop NEnd', 'S1 S2Hi S3S', 'Hi', 'Lw LwHit'],
  Mt: ['NStart NLoop NEnd', 'S', 'HiStart Hi', 'Lw'],
  Ns: ['NStart NHold NEnd', 'S', 'HiStart HiHold Hi', 'LwStart LwHold LwEnd'],
  Pe: ['N', 'SStart SJump SEnd', 'HiStart HiEnd', 'Lw LwHit'],
  Ss: ['NStart NHold N', 'S', 'Hi', 'Lw'],
  Ys: ['N1 N2', 'SStart SLoop SEnd', 'Hi', 'Lw LwLanding'],
  Zd: ['N', 'SStart SLoop SEnd', 'HiStart Hi', 'Lw Lw2'],
  Sk: ['NStart NLoop NEnd', 'SStart S SEnd', 'HiStart Hi', 'Lw Lw2'],
  Pp: ['N', 'S1 S2', 'HiStart HiThrow HiThrow2', 'Lw'],
  Wf: ['NStart', 'SStart S SEnd', 'HiHold Hi HiFall', 'LwStart LwLoop LwEnd'],
  Dd: ['NStart NCharge NShoot', 'SStart AirSJump AirSKick', 'HiStart HiCharge AirHiJump', 'Lw'],
  Lz: ['NStart N NEnd', 'SStart S SEnd', 'Hi', 'Lw'],
  Sn: ['NStart NSpin NHit', 'SHold S', 'Hi', 'LwStart LwHold LwEnd'],
  De: ['NStart NLoop NEnd', 'SStart', 'HiStartR HiJump HiLandingR', 'LwStart LwHold Lw'],
  Ts: ['N', 'SStart SLoop1 SEnd', 'HiEnter HiLoop HiExhaust', 'LwStart LwHold LwEnd'],
}
const family = { Dr: 'Mr', Fc: 'Fx', Gn: 'Ca', Pc: 'Pk', Cl: 'Lk', Fe: 'Ms', Lc: 'Ns' }

// The game sends anim_id, a script index, alongside the ordinary pose
// that the rest of the browser game uses for controls and interactions.
export const ANIMATION = 64
export function renderPose(state) {
  return Number.isInteger(state.animation) && state.animation >= 0 && state.animation < 512
    ? ANIMATION + state.animation
    : state.pose
}

export function makeMoves({ root, u, b }, bank, id) {
  // Each 24-byte entry in ftData.xC links an AJ offset to a command
  // stream. Multiple states can use one animation with different scripts.
  const table = u(root + 12)
  const byName = new Map(),
    byIndex = []
  for (let i = 0, p = table; i < 512 && p + 24 <= b.length; ++i, p += 24) {
    if (!u(p) || !u(p + 8)) continue
    const animation = bank.get(u(p + 4))
    if (!animation) continue
    const { clip, duration } = animation
    const move = { clip, duration, index: i }
    byIndex[i] = move
    if (!byName.has(clip)) byName.set(clip, move)
  }
  // Common actions use fixed script slots. Knee bend, landing, and hard
  // landing all point at the same Landing animation, for instance.
  const P = POSE
  const fixed = {
    [P.idle]: 2,
    [P.walk]: 8,
    [P.run]: 13,
    [P.dash]: 12,
    [P.brake]: 14,
    [P.jumpsquat]: 15,
    [P.fall]: 20,
    [P.land]: 36,
    [P.crouch]: 30,
    [P.jab]: 46,
    [P.jab2]: 47,
    [P.jab3]: 48,
    [P.dashattack]: 52,
    [P.shield]: 37,
    [P.dodge]: 41,
    [P.airdodge]: 44,
    [P.hit]: 169,
    [P.tumble]: 29,
    [P.grab]: 242,
    [P.hold]: 244,
    [P.pummel]: 245,
    [P.held]: 252,
    [P.helpless]: 26,
    [P.walljump]: 203,
  }
  const moves = new Map()
  const columns = specials[family[id] || id]
  for (const dir of [0, 1, -1, 2, -2]) {
    const up = dir === 1,
      down = dir === -1,
      back = dir === -2
    const entries = Object.fromEntries(Object.entries(fixed).map(([key, index]) => [key, byIndex[index]]))
    entries[P.jump] = byIndex[back ? 17 : 16]
    entries[P.doublejump] = (back && byIndex[19]) || byIndex[18] || byName.get('JumpAerialF1')
    entries[P.roll] = byIndex[back ? 43 : 42]
    entries[P.tilt] = byIndex[up ? 58 : down ? 59 : 55]
    // Peach's standard smash and Ganondorf's extra jab are empty
    // placeholder scripts. Use Peach's golf club variant consistently.
    entries[P.smash] = byIndex[up ? 66 : down ? 67 : id === 'Pe' ? 298 : 62]
    if (id === 'Gn') entries[P.jab2] = null
    entries[P.aerial] = byIndex[up ? 71 : down ? 72 : back ? 70 : dir === 2 ? 69 : 68]
    entries[P.throw] = byIndex[up ? 249 : down ? 250 : back ? 248 : 247]
    const column = up ? 2 : down ? 3 : dir === 0 ? 0 : 1
    for (const air of [false, true]) {
      let phases = columns[column]
      if (air && column === 0 && id === 'Wf') phases = specials.Fx[0]
      if (air && column === 0 && id === 'Ss') phases = 'NStart N'
      if (air && column === 1 && id === 'Sn') phases = 'S'
      if (air && column === 1 && id === 'Pe') phases = 'SStart SEnd'
      const poses = air ? [P.airspecial, P.airspecial2, P.airspecial3] : [P.special, P.special2, P.special3]
      phases.split(' ').forEach((name, index) => {
        const airborne = air && (byName.get('SpecialAir' + name) || byName.get('Special' + name + 'Air'))
        entries[poses[index]] = airborne || byName.get('Special' + name)
      })
    }
    // The earlier identically named Samus animations are bomb jumps.
    if (id === 'Ss' && down) {
      entries[P.special] = byIndex[309]
      entries[P.airspecial] = byIndex[310]
    }
    moves.set(dir, entries)
  }
  function move(pose, direction = 0) {
    if (pose >= ANIMATION) return byIndex[pose - ANIMATION] || null
    return (moves.get(direction) || moves.get(0))[pose] || null
  }
  // Guard is a bank of shield tilt angles, not a 370-frame animation.
  // Hold the centred pose after GuardOn. Crouch settles into SquatWait.
  function sample(pose, direction, frame) {
    let motion = move(pose, direction) || move(P.idle)
    if (frame >= motion.duration && pose === P.shield && byIndex[38]) {
      motion = byIndex[38]
      frame = 0
    } else if (frame >= motion.duration && pose === P.crouch && byIndex[31]) {
      frame = (frame - motion.duration) % byIndex[31].duration
      motion = byIndex[31]
    } else if (
      pose === P.idle ||
      pose === P.walk ||
      pose === P.run ||
      pose === P.fall ||
      pose === P.hold ||
      pose === P.held ||
      pose === P.tumble ||
      pose === P.helpless
    )
      frame %= motion.duration
    return { motion, frame: Math.max(0, Math.min(frame, motion.duration)) }
  }
  return { move, sample, animation: (index) => byIndex[index] || null }
}
