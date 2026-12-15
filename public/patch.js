import { decodeDelta } from './vcdiff.js'
import { packOverlay, checksum } from './akaneia.js'
import { readDisc } from './import.js'

// Original 8 MiB window indices in Team Akaneia's v1.0.1 release.
// The first supplies the new filesystem table, the others the menus,
// additional costumes, fighters and animations requested by packOverlay.
export const windowIds = [0, 82, 83, 115, 116, 117, 118, 119, 120, 121, 122]
const windowSize = 8388608
export const patchFile = 'akaneia-1.0.1-dc6f7c9e.vcdiff'
export const patchLength = 25230809
export const patchSHA256 = 'dc6f7c9ea38d8079ea76d824fe48f77246e7925ecd2a38f2b6b90f3145010c8c'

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
