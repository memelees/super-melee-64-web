// Optional loopback-only launcher feature. Never accept a filename, URL,
// offset or range from the request, even on the local machine.
import { isAbsolute } from 'node:path'
import { openAsBlob } from 'node:fs'
import { createHash } from 'node:crypto'
import { readDisc } from './public/import.js'
import { overlayNames, overlayLength, overlaySHA256 } from './public/akaneia.js'

function permitted(request) {
  const { headers, socket } = request
  const loopback = ['127.0.0.1', '::ffff:127.0.0.1', '::1']
  const hosts = ['127.0.0.1', 'localhost', '[::1]'].map((name) => name + ':' + socket.localPort)
  return (
    request.method === 'GET' &&
    request.url === '/local-akaneia' &&
    loopback.includes(socket.localAddress) &&
    loopback.includes(socket.remoteAddress) &&
    hosts.includes(headers.host) &&
    headers['sec-fetch-site'] === 'same-origin' &&
    headers['sec-fetch-mode'] === 'same-origin' &&
    headers['x-arena-local'] === '1' &&
    (!headers.origin || headers.origin === 'http://' + headers.host) &&
    !headers.range &&
    !Object.keys(headers).some((key) => key === 'forwarded' || key.startsWith('x-forwarded-'))
  )
}

async function prepare(path) {
  const file = await openAsBlob(path)
  if (file.size !== 1459978240) return
  const { read } = await readDisc(file)
  const data = Buffer.alloc(overlayLength)
  let offset = overlayNames.length * 4
  for (const [i, name] of overlayNames.entries()) {
    const bytes = await read(name)
    data.writeUInt32BE(bytes.length, i * 4)
    data.set(bytes, offset)
    offset += bytes.length
  }
  if (offset !== data.length || createHash('sha256').update(data).digest('hex') !== overlaySHA256) return
  return data
}

// Multiple local players can open tabs together. Share only the in-flight
// read, dropping our reference to the bytes as soon as it finishes.
let loading
export async function serveAkaneia(request, response) {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  const path = process.env.AKANEIA_ISO
  if (!permitted(request)) return response.writeHead(404).end()
  if (!path || !isAbsolute(path)) return response.writeHead(204).end()
  try {
    loading ??= prepare(path).finally(() => {
      loading = undefined
    })
    const data = await loading
    if (!data) return response.writeHead(204).end()
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length })
    response.end(data)
  } catch {
    response.writeHead(204).end()
  }
}
