import { createApp } from '../server/app.js'
import { database, verifyRuntime } from '../server/db.js'
import { vercelHandler } from '../server/vercel.js'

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
    return createApp(db, { url, key })
  } catch (error) {
    await db.close()
    throw error
  }
}

export default vercelHandler(initialize)
