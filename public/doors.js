// Trigger positions are in world coordinates at foot level. Doors never move
// the player automatically, including when entering Bob at the return point.
const portals = {
  castle: [{ map: 'lobby', label: 'Enter castle', x: 0, y: 8.03, z: -30.9, radius: 3.2 }],
  lobby: [
    { map: 'castle', label: 'Exit to Castle Grounds', x: -10.23, y: 0, z: 21.45, radius: 2.9 },
    { map: 'whomp', label: "Enter Whomp's Fortress", x: 2.56, y: -3.06, z: -44.4, radius: 3.45 },
    { map: 'bob', label: 'Enter Bob-omb Battlefield', x: -51.5, y: 3.07, z: -4.6, radius: 3.45 },
  ],
  whomp: [{ map: 'lobby', label: 'Return to castle', x: 25.6, y: 2.56, z: 51.2, radius: 3.4 }],
  bob: [{ map: 'lobby', label: 'Return to castle', x: -65.58, y: 0, z: 64.64, radius: 3.4 }],
}

export function doors(mapId) {
  return Object.hasOwn(portals, mapId) ? portals[mapId] : []
}

export function nearDoor(mapId, player) {
  if (!player || player.alive === false || player.queued) return null
  for (const { map, label, x, y, z, radius } of doors(mapId)) {
    if (Math.abs(player.y - y) <= 3 && Math.hypot(player.x - x, player.z - z) <= radius) {
      return { map, label }
    }
  }
  return null
}
