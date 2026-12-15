import { fightingData } from './subactions.js'
import { fighterControls, sound } from './controls.js'
import { makeDuel } from './duel.js'
import { controller } from './fighter-step.js'
import { article } from './articles.js'

export function adventureCombat(factories, cache, damage, identity, transform, battle) {
  let fighter, current, costume
  const duel = makeDuel(factories, cache)
  const local = (slot) => (slot ? duel.remote(slot) : current?.state)
  window.__sm64Effects = (slot) => local(slot)?.effects || []
  window.__sm64Pose = (slot) => {
    const state = local(slot)
    return state?.active === false ? null : state
  }
  window.__sm64Fight = (view, strike, floorAt, nearest, blocked) => {
    const mine = identity()
    if (mine.fighter !== fighter || (battle && mine.costume !== costume)) {
      costume = mine.costume
      fighter = mine.fighter
      const previous = current?.state
      const percent = previous?.percent || 0
      current = controller(
        fighter,
        factories[fighter],
        fightingData(cache.get('Pl' + fighter + '.dat')),
        sound,
        battle?.(fighter),
        costume,
      )
      current.state.percent = percent
      if (previous?.swapped) {
        current.state.swappedIn = true
        current.state.sparks = previous.sparks
      }
      current.state.targets = () => {
        const others = []
        for (let slot = 1; slot <= 15; slot++) {
          const remote = duel.remote(slot)
          if (remote) others.push({ ...remote, slot })
        }
        const enemy = nearest?.(current.state.yaw)
        if (enemy) others.push(enemy)
        return others
      }
      current.state.track = (target) => (target?.slot ? duel.remote(target.slot) : target)
      current.state.item = (kind, charge) =>
        article(cache.get('Pl' + fighter + '.dat'), fighter, kind, charge)
    }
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
      duel.dispose()
      delete window.__sm64Fight
      delete window.__sm64Effects
      delete window.__sm64Pose
      delete window.__sm64Camera
    },
  }
}
