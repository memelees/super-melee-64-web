// Run after building dist/. Inputs are exclusively Team Akaneia's public
// builder archive. No player files are read, and no installer is executed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { patchFile, patchLength, patchSHA256, windowIds } from '../public/patch.js'
import { windows } from '../public/vcdiff.js'

const release = 'https://github.com/akaneia/akaneia-build/releases/download/1.0.1/Akaneia.Builder.1.0.1.7z'
const archiveHash = '7d46ce47b27272a369150cb105f4cb3b046b2e7790d233595ff4537ef442919f'
const deltaHash = '005d5667dffa345bfba5f08e6849a4ff2965633584e8a3da74ceba7556204608'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const cwd = await mkdtemp(join(tmpdir(), 'roster-'))
const archive = process.env.AKANEIA_BUILDER ? resolve(process.env.AKANEIA_BUILDER) : join(cwd, 'builder.7z')
try {
  if (!process.env.AKANEIA_BUILDER)
    execFileSync(
      'curl',
      [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--proto',
        '=https',
        '--retry',
        '3',
        '--max-time',
        '240',
        '--max-filesize',
        '246177787',
        '-o',
        archive,
        release,
      ],
      { cwd },
    )
  assert.equal(sha(await readFile(archive)), archiveHash, 'Unexpected Akaneia Builder archive')
  execFileSync('7z', ['e', archive, 'Akaneia Builder/patch.xdelta'], { cwd })
  assert.equal(sha(await readFile(join(cwd, 'patch.xdelta'))), deltaHash, 'Unexpected release delta')
  // Recode only removes secondary compression. Keep the original VCDIFF
  // instructions and checksums for independent roster windows, no paths.
  execFileSync('xdelta3', ['-S', 'none', 'recode', 'patch.xdelta', 'raw.vcdiff'], { cwd })
  const raw = await readFile(join(cwd, 'raw.vcdiff'))
  const items = [...windows(raw)]
  const patch = Buffer.concat([Buffer.from([0xd6, 0xc3, 0xc4, 0, 0]), ...windowIds.map((i) => items[i].raw)])
  assert.equal(patch.length, patchLength)
  assert.equal(sha(patch), patchSHA256, 'Unexpected roster delta')
  await writeFile(new URL('../dist/' + patchFile, import.meta.url), patch)
  console.log('Verified roster patch', patchFile, patch.length, 'bytes')
} finally {
  await rm(cwd, { recursive: true, force: true })
}
