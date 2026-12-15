import { fightingData } from './subactions.js'
import { fighterControls, sound } from './controls.js'
import { campaignCrowd } from './crowd.js'
import { makeDuel } from './duel.js'
import { controller } from './fighter-step.js'
import { article } from './articles.js'

export function adventureCombat(factories, cache, damage, identity, transform, battle) {
  let fighter,
    current,
    costume,
    scene,
    lastRecovery = -Infinity
  const crowd = campaignCrowd(!!factories.Sn)
  window.__sm64Crowd = () => (scene?.crowd && !scene.networkFailed ? crowd.crowd : null)
  const duel = makeDuel(factories, cache)
  const local = (slot) => (slot ? duel.remote(slot) : current?.state)
  window.__sm64Effects = (slot) => local(slot)?.effects || []
  window.__sm64Pose = (slot) => {
    const state = local(slot)
    return state?.active === false ? null : state
  }
  window.__sm64Fight = (view, strike, floorAt, nearest, blocked) => {
    const mine = identity()
    // A fatal actor callback invalidates the entire WebAssembly match.
    // Keep the course, room, health and last CPU poses. Retry once, then
    // stay on the compatibility controller if the same problem recurs.
    const recover = scene?.crowd && scene.networkFailed && performance.now() - lastRecovery > 30000
    if (mine.fighter !== fighter || (battle && mine.costume !== costume) || recover) {
      if (recover) lastRecovery = performance.now()
      costume = mine.costume
      fighter = mine.fighter
      const previous = current?.state
      const percent = previous?.percent || 0
      // The native scene has already transformed. Starting a fresh match
      // would treat a held down special as a second button press.
      const transformed =
        !!scene &&
        !scene.networkFailed &&
        previous?.swapped &&
        previous.motion != null &&
        ((previous.id === 'Zd' && fighter === 'Sk') || (previous.id === 'Sk' && fighter === 'Zd'))
      if (!transformed) {
        scene = battle?.(fighter, true)
        if (scene?._campaignInit) crowd.attach(scene)
      }
      current = controller(
        fighter,
        factories[fighter],
        fightingData(cache.get('Pl' + fighter + '.dat')),
        sound,
        scene,
        costume,
      )
      current.state.percent = percent
      if (previous?.swapped) {
        current.state.swappedIn = transformed || !scene
        current.state.sparks = previous.sparks
      }
      current.state.targets = () => {
        const others = []
        for (let slot = 1; slot <= 15; slot++) {
          const remote = duel.remote(slot)
          if (remote) others.push({ ...remote, slot })
        }
        for (const p of window.__sm64Crowd()?.players || []) others.push(p)
        const enemy = nearest?.(current.state.yaw)
        if (enemy) others.push(enemy)
        return others
      }
      current.state.track = (target) => (target?.slot && !target.choice ? duel.remote(target.slot) : target)
      current.state.item = (kind, charge) =>
        article(cache.get('Pl' + fighter + '.dat'), fighter, kind, charge)
    }
    if (scene?.crowd) crowd.course(view, document.getElementById('adventure')?.contentWindow?.PeerNetwork)
    current.state.blocked = blocked
    current.state.floorAt = floorAt
    current.update(view, fighterControls, duel, strike)
    damage(null, { ...mine, damage: current.state.percent })
    if (current.state.transform) {
      current.state.transform = false
      current.state.swapped = true
      transform(fighter === 'Zd' ? 'Sk' : 'Zd')
    }
  }
  return {
    dispose() {
      crowd.dispose()
      delete window.__sm64Crowd
      duel.dispose()
      delete window.__sm64Fight
      delete window.__sm64Effects
      delete window.__sm64Pose
      delete window.__sm64Camera
    },
  }
}
