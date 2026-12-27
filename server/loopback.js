// Only offline mode and tests use this adapter. Always bind it to loopback.
import { createServer } from 'node:http'
import { createApi } from './app.js'

function loopback(api, render = null) {
  return createServer(async (req, res) => {
    if (render && !req.url.startsWith('/api/')) return render(req, res)
    const headers = new Headers()
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      headers.append(req.rawHeaders[i], req.rawHeaders[i + 1])
    const init = { method: req.method, headers }
    if (!['GET', 'HEAD'].includes(req.method)) Object.assign(init, { body: req, duplex: 'half' })
    const response = await api(new Request('http://127.0.0.1' + req.url, init))
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
}

export function createApp(db, config = {}) {
  return loopback(createApi(db, config))
}

export async function withPages(api, dev = false) {
  // Next installs process-level error handlers. Uncaught test failures must still fail CI.
  process.once('uncaughtExceptionMonitor', () => {
    process.exitCode = 1
  })
  const { default: next } = await import('next')
  const site = next({ dev, webpack: true, hostname: '127.0.0.1' })
  await site.prepare()
  const server = loopback(api, site.getRequestHandler())
  server.once('close', () => site.close())
  return server
}

export function createSite(db, dev = false) {
  return withPages(createApi(db), dev)
}
