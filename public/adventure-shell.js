// The same-origin frame owns a fresh Emscripten instance for each outing.
// Only the parent supplies the checked cartridge. This shell accepts no URL inputs.
'use strict'
var adventureOptions = parent.__sm64Launch?.(window)
if (!adventureOptions) throw Error('Start Free Roam from the fighter picker.')

function adventureSize() {
  const scale = Math.min(devicePixelRatio, 1600 / innerWidth, 1000 / innerHeight)
  return [Math.max(1, Math.round(innerWidth * scale)), Math.max(1, Math.round(innerHeight * scale))]
}

function adventureError(message) {
  adventureOptions.error(message)
}

function adventureSave(data) {
  if (PeerNetwork.isHost && atob(data).length === 512) adventureOptions.save(data)
}

function adventureReport(host, players, level, area, act, stars) {
  adventureOptions.report({ host: !!host, players, level, area, act, stars })
}

var Module = {
  canvas: document.querySelector('#canvas'),
  locateFile: (name) => new URL('engine/' + name, location.href).href,
  print: () => {},
  printErr: (text) => console.warn(text),
  onAbort: () => adventureError('Free Roam could not start. Reload the game and try again.'),
  preRun: [
    () => {
      const fs = Module.FS
      for (const folder of ['/sm64coopdx', '/sm64coopdx/mods', '/sm64coopdx/.tmp']) fs.mkdirTree(folder)
      fs.writeFile('/sm64coopdx/baserom.us.z64', new Uint8Array(adventureOptions.rom))
      if (adventureOptions.saved) {
        const save = Uint8Array.from(atob(adventureOptions.saved), (c) => c.charCodeAt(0))
        if (save.length === 512) fs.writeFile('/sm64coopdx/sm64_save_file.bin', save)
      }
    },
  ],
  onRuntimeInitialized: () => {
    adventureOptions.loading()
    window.addEventListener('resize', () => Module._adventure_resize(...adventureSize()))
  },
}
window.addEventListener('pagehide', () => PeerNetwork.shutdown())
const script = document.createElement('script')
script.src = 'engine/sm64coopdx.js'
script.onerror = () => adventureError('Free Roam could not load. Check your connection and reload the page.')
document.body.append(script)
