import { isIP } from 'node:net'

// One checked pool per warm Vercel instance, including overlapping cold requests.
/** @param {() => Promise<import('express').Express>} initialize */
export function vercelHandler(initialize) {
  let startup
  async function start() {
    const app = await initialize()
    app.set('trust proxy', 1)
    return app
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!/^\/api(?:\/|\?|$)/.test(req.url)) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: 'API route not found.' }))
    }

    // Only Vercel's single client IP may feed the per-IP employee PIN limiter.
    const ip = req.headers['x-vercel-forwarded-for']
    delete req.headers.forwarded
    delete req.headers['x-forwarded-for']
    if (typeof ip === 'string' && isIP(ip)) req.headers['x-forwarded-for'] = ip

    startup ??= start().catch((error) => {
      startup = undefined
      console.error('Game Center startup failed', error.code || error.name)
      return null
    })
    const app = await startup
    if (app) return app(req, res)
    res.writeHead(503, { 'Content-Type': 'application/json' })
    return res.end(
      JSON.stringify({ error: 'API unavailable. Check server settings and database access.' }),
    )
  }
}
