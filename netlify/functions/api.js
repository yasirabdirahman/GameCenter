import { createApp } from '../../server/app.js'
import { database, verifyRuntime } from '../../server/db.js'
import { netlifyAdapter } from '../../server/netlify.js'

// Share startup checks and a small pool across requests on a warm instance.
let startup

async function initialize() {
  const env = process.env
  const url = env.SUPABASE_URL
  const key = env.SUPABASE_PUBLISHABLE_KEY
  if (
    !url ||
    !key?.startsWith('sb_publishable_') ||
    !env.DATABASE_URL ||
    !env.PIN_SECRET ||
    env.PIN_SECRET.length < 32
  ) {
    throw new Error('Incomplete runtime settings')
  }
  const db = await database({ url: env.DATABASE_URL, ca: env.DATABASE_CA, serverless: true })
  try {
    await db.tx(verifyRuntime)
    return netlifyAdapter(createApp(db, { url, key }))
  } catch (error) {
    await db.close()
    throw error
  }
}

export async function handler(event, context) {
  context.callbackWaitsForEmptyEventLoop = false
  startup ??= initialize().catch((error) => {
    startup = undefined
    console.error('Game Center startup failed', error.code || error.name)
    return null
  })
  const invoke = await startup
  if (invoke) return invoke(event, context)
  return {
    statusCode: 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ error: 'API unavailable. Check server settings and database access.' }),
  }
}
