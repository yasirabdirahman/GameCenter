import { database } from './db.js'
import { createSite } from './loopback.js'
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
  if (!local) throw Error('Use npm start for hosted mode.')
  const app = await createSite(db, process.argv.includes('--dev'))
  const port = Number(env.PORT || 3000)
  const server = app.listen(port, '127.0.0.1', () => console.log('Game Center running on port', port))
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, () =>
      server.close(async () => {
        await db.close()
        process.exit()
      }),
    )
}
