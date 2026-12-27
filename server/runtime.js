import { isIP } from 'node:net'
import { createApi, json } from './app.js'
import { database, verifyRuntime } from './db.js'

async function initialize() {
  const {
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: key,
    DATABASE_URL,
    DATABASE_CA,
    PIN_SECRET,
  } = process.env
  if (
    !url ||
    !key?.startsWith('sb_publishable_') ||
    !DATABASE_URL ||
    !PIN_SECRET ||
    PIN_SECRET.length < 32
  )
    throw Error('Incomplete runtime settings')

  const db = await database({ url: DATABASE_URL, ca: DATABASE_CA, serverless: true })
  try {
    await db.tx(verifyRuntime)
    return createApi(db, { url, key })
  } catch (error) {
    await db.close()
    throw error
  }
}

// Overlapping cold starts share one checked pool. A failed check can retry on the next request.
export function createHandler(start, vercel = process.env.VERCEL === '1') {
  let startup
  return async function route(request) {
    if (!new URL(request.url).pathname.startsWith('/api/'))
      return json({ error: 'API route not found.' }, 404)
    startup ??= start().catch((error) => {
      startup = undefined
      console.error('Game Center startup failed', error.code || error.name)
      return null
    })
    const api = await startup
    if (!api) return json({ error: 'API unavailable. Check server settings and database access.' }, 503)
    const ip = vercel && request.headers.get('x-vercel-forwarded-for')
    return api(request, ip && isIP(ip) ? ip : 'local')
  }
}

export const handler = createHandler(initialize)
