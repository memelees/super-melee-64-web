import { patchFile, patchLength, applyPatch } from './patch.js'

let last
function report(action, fraction) {
  const label = action + ' · ' + Math.floor(100 * fraction) + '%'
  if (label !== last) self.postMessage({ label })
  last = label
}

async function download() {
  report('Get Akaneia', 0)
  const response = await fetch(new URL(patchFile, import.meta.url), {
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  if (response.status !== 200) throw Error('Akaneia download unavailable.')
  const patch = new Uint8Array(patchLength)
  const reader = response.body.getReader()
  let offset = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (value.length > patchLength - offset) throw Error('Unexpected patch size.')
    patch.set(value, offset)
    offset += value.length
    report('Get Akaneia', offset / patchLength)
  }
  if (offset !== patchLength) throw Error('Incomplete download.')
  return patch
}

self.onmessage = async ({ data: file }) => {
  try {
    const delta = await download()
    const progress = (n) => report('Apply Akaneia', n)
    progress(0)
    const bytes = await applyPatch(file, delta, progress)
    self.postMessage({ bytes }, [bytes])
  } catch (error) {
    self.postMessage({ error: error.message || 'Patch failed.' })
  }
}
