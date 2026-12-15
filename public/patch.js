import { decodeDelta } from './vcdiff.js'
import { packOverlay, checksum } from './akaneia.js'
import { readDisc } from './import.js'

// Original 8 MiB window indices in Team Akaneia's v1.0.1 release.
// The first supplies the new filesystem table, the others the menus,
// fighter tables, effects, costumes and animations requested by packOverlay.
export const windowIds = [0, 82, 83, 84, 106, 115, 116, 117, 118, 119, 120, 121, 122]
const windowSize = 8388608
export const patchFile = 'akaneia-1.0.1-e9c162fc.vcdiff'
export const patchLength = 33074991
export const patchSHA256 = 'e9c162fc4c1f88e67db569c9c7ac1de77d4e674327f8e6a7b08b8834d07c2e60'

export async function applyPatch(file, delta, progress) {
  if (delta.byteLength !== patchLength || (await checksum(delta)) !== patchSHA256)
    throw Error('Akaneia download failed verification.')
  const data = await decodeDelta(file, delta, windowIds.length * windowSize, progress)
  // Present a sparse disc to the same parser that handles prepatched ISOs.
  // Never create a patched ISO or supply bytes from an omitted window.
  const { read } = await readDisc({
    size: file.size,
    slice(start, end) {
      const first = Math.floor(start / windowSize)
      const index = windowIds.indexOf(first)
      const last = Math.floor((end - 1) / windowSize)
      if (index < 0 || windowIds[index + last - first] !== last || end <= start)
        throw Error('File is outside the roster patch.')
      const shift = (index - first) * windowSize
      return { arrayBuffer: async () => data.buffer.slice(start + shift, end + shift) }
    },
  })
  return packOverlay(read)
}
