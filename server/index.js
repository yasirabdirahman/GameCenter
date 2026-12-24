import { database, verifyRuntime } from './db.js'
import { createApp } from './app.js'
import { authClient, provision } from './auth.js'
import { resolve } from 'node:path'
const env = process.env,
  local = process.argv.includes('--local')
if (local && env.NODE_ENV === 'production') throw Error('Local mode is disabled in production.')
const setup = process.argv.includes('--staff')
const db = await database({
  local,
  path: resolve('.local/postgres'),
  url: setup ? env.ADMIN_DATABASE_URL : env.DATABASE_URL,
  ca: env.DATABASE_CA,
})
if (setup) {
  try {
    const admin = local ? null : authClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
    const user = await provision(
      db,
      {
        email: env.STAFF_EMAIL,
        password: env.STAFF_PASSWORD,
        role: env.STAFF_ROLE,
        name: env.STAFF_NAME,
      },
      admin,
    )
    console.log('Registered', user.role, user.name)
  } catch (e) {
    console.error(
      'Registration failed. Check credentials, unique role, email, and password length.',
      e.code || '',
    )
    process.exitCode = 1
  } finally {
    await db.close()
  }
} else {
  if (!local && !/^(sb_publishable_)/.test(env.SUPABASE_PUBLISHABLE_KEY || ''))
    throw Error('A Supabase publishable key is required.')
  if (!local) {
    while (true) {
      try {
        await db.tx(verifyRuntime)
        break
      } catch (error) {
        if (
          env.GAME_CENTER_RETRY_CONNECT === '1' &&
          (['ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'ECONNREFUSED'].includes(error.code) ||
            error.message?.includes('connection timeout'))
        ) {
          console.error('Waiting for the Supabase connection. Retrying in 10 seconds.')
          await new Promise((resolve) => setTimeout(resolve, 10000))
          continue
        }
        await db.close()
        console.error(
          'Database startup check failed.',
          error.code || 'Verify the restricted login and RLS.',
        )
        process.exit(1)
      }
    }
  }
  const app = createApp(db, { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY })
  const port = Number(env.PORT || 3000)
  const server = app.listen(port, local ? '127.0.0.1' : env.HOST || '0.0.0.0', () =>
    console.log('Game Center running on port', port),
  )
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, () =>
      server.close(async () => {
        await db.close()
        process.exit()
      }),
    )
}
