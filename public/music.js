// SPDX-License-Identifier: GPL-3.0-or-later
// Decode the selected disc's HALPST music in memory. The block and DSP-ADPCM
// layout follows Smash Royale's tools/melee3d/hps_to_wav.py.
export function decodeMusic(bytes, audioContext) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u = (p) => data.getUint32(p)
  const s = (p) => data.getInt16(p)
  function check(ok) {
    if (!ok) throw new Error('Unexpected Melee music format')
  }
  check(u(0) === 0x2048414c && u(4) === 0x50535400)
  const rate = u(8)
  check(rate === 32000 && u(12) === 2)
  const blocks = new Map()
  let p = 128,
    length = 0
  while (p && p !== 0xffffffff && !blocks.has(p)) {
    const size = u(p),
      last = u(p + 4)
    check(size > 0 && size % 16 === 0 && last < size && p + 32 + size <= bytes.length)
    const samples = Math.floor(last / 16) * 14 + Math.max(0, (last & 15) - 1)
    blocks.set(p, { start: length, samples, size })
    length += samples
    check(blocks.size <= 256 && length <= 32000 * 180)
    p = u(p + 8)
  }
  const loopStart = (blocks.get(p)?.start || 0) / rate
  const buffer = audioContext.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const out = buffer.getChannelData(channel)
    const table = 32 + 56 * channel
    for (const [addr, { start, samples, size }] of blocks) {
      let prev = s(addr + 14 + channel * 8),
        prev2 = s(addr + 16 + channel * 8)
      let offset = addr + 32 + (channel * size) / 2
      let dst = start
      while (dst < start + samples) {
        const header = bytes[offset++]
        check(header < 128)
        const coeff = table + (header >> 4) * 4
        const a = s(coeff),
          b = s(coeff + 2)
        const scale = 2 ** (header & 15)
        for (let i = 0; i < 14 && dst < start + samples; i++) {
          const value = bytes[offset + (i >> 1)]
          const residual = i & 1 ? (value << 28) >> 28 : (value << 24) >> 28
          const prediction = Math.floor((a * prev + b * prev2 + 1024) / 2048)
          prev2 = prev
          prev = Math.max(-32768, Math.min(32767, prediction + residual * scale))
          out[dst++] = prev / 32768
        }
        offset += 7
      }
    }
  }
  return { buffer, loopStart }
}
