// The static release is built from an exact allowlist. Player imports and
// optional local server files are deliberately outside the site.
import { mkdir, copyFile, writeFile, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const to = root + 'dist/'
await rm(to, { recursive: true, force: true })
await mkdir(to + 'vendor', { recursive: true })
const files = [
  'akaneia',
  'adventure',
  'adventure-actors',
  'crowd',
  'adventure-net',
  'adventure-shell',
  'aim',
  'articles',
  'fighter-step',
  'adventure-effects',
  'moves',
  'subactions',
  'duel',
  'melee',
  'environment',
  'native-network',
  'companion',
  'item-models',
  'items',
  'native-battle',
  'native-runtime',
  'specials',
  'bob',
  'controls',
  'costumes',
  'damage',
  'doors',
  'fighter',
  'host-worker',
  'import',
  'interior',
  'main',
  'music',
  'pages',
  'patch',
  'patch-worker',
  'vcdiff',
  'protocol',
  'sim',
  'stage',
  'star',
  'terrain',
  'whomp',
  'wire',
  'world',
  'world-actors',
  'world-battle',
].map((id) => id + '.js')
files.push(
  'style.css',
  'adventure.html',
  'damage.css',
  'logo.png',
  'text.woff2',
  'display.woff2',
  'Nunito-LICENSE.txt',
  'Barlow-LICENSE.txt',
  'Three-LICENSE.txt',
  'ws-LICENSE.txt',
)
for (const file of files) await copyFile(root + 'public/' + file, to + file)
for (const file of ['LICENSE', 'NOTICES.md', 'LICENSING.md']) await copyFile(root + file, to + file)
for (const name of ['three.module.js', 'three.core.js'])
  await copyFile(root + 'node_modules/three/build/' + name, to + 'vendor/' + name)
await copyFile(root + 'node_modules/peerjs/dist/peerjs.min.js', to + 'vendor/peerjs.min.js')
await copyFile(root + 'node_modules/peerjs/LICENSE', to + 'vendor/PeerJS-LICENSE.txt')
for (const file of [
  'eventemitter3/LICENSE',
  'peerjs-js-binarypack/LICENSE',
  'webrtc-adapter/LICENSE.md',
  'sdp/LICENSE',
  '@msgpack/msgpack/LICENSE',
]) {
  await copyFile(root + 'node_modules/' + file, to + 'vendor/' + file.split('/').at(-2) + '-LICENSE.txt')
}
const patch = process.argv.includes('--akaneia')
if (patch) await import('./roster-patch.mjs')
const adventure = process.env.ADVENTURE_BUILD
if (adventure) {
  const script = await readFile(adventure + '/sm64coopdx.js', 'utf8')
  const resources = [...script.matchAll(/filename:"([^"]+)"/g)].map((m) => m[1])
  if (!resources.length || resources.some((name) => !/^\/sm64coopdx\/lang\/[A-Za-z]+\.ini$/.test(name)))
    throw Error('Unexpected resources in Adventure package')
  if (
    !script.includes('_adventure_set_fighter') ||
    !script.includes('_adventure_blocked') ||
    !script.includes('__sm64Transmit') ||
    script.includes('_dev_probe')
  )
    throw Error('Expected the release build of Adventure')
  if (!WebAssembly.validate(await readFile(adventure + '/sm64coopdx.wasm')))
    throw Error('Invalid WebAssembly engine')
  await mkdir(to + 'engine')
  await copyFile(root + 'engine/THIRD-PARTY-NOTICES.txt', to + 'engine/THIRD-PARTY-NOTICES.txt')
  for (const ext of ['js', 'wasm', 'data']) {
    const file = 'sm64coopdx.' + ext
    await copyFile(adventure + '/' + file, to + 'engine/' + file)
  }
}
const melee = process.env.MELEE_BUILD
if (melee) {
  if (!adventure) await mkdir(to + 'engine')
  const code = await readFile(melee + '/battle.js', 'utf8')
  const wasm = await readFile(melee + '/battle.wasm')
  if (
    !code.includes('_battleStep') ||
    !code.includes('_worldStep') ||
    (adventure && !code.includes('_campaignInit')) ||
    !WebAssembly.validate(wasm)
  )
    throw Error('Rebuild Melee with native world support')
  await writeFile(to + 'engine/battle.js', code + '\nexport default MeleeRuntime\n')
  await writeFile(to + 'engine/battle.wasm', wasm)
  await mkdir(to + 'melee')
  for (const name of ['NOTICES.txt', 'GPL-2.0.txt', 'README.md'])
    await copyFile(root + 'melee/' + name, to + 'melee/' + name)
}
const html = (await readFile(root + 'public/index.html', 'utf8'))
  .replace(
    '<html lang="en">',
    '<html lang="en" data-host="pages"' +
      (patch ? ' data-akaneia' : '') +
      (adventure ? ' data-adventure' : '') +
      (melee ? ' data-native' : '') +
      '>',
  )
  .replace(
    '<script type="module" src="main.js">',
    '<script src="./vendor/peerjs.min.js"></script>\n<script type="module" src="main.js">',
  )
if (!html.includes('data-host="pages"') || !html.includes('peerjs.min'))
  throw Error('Static entry point missing')
await writeFile(to + 'index.html', html)
await writeFile(to + '.nojekyll', '')
console.log('Static client assembled in dist/')
