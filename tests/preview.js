import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { database, one } from '../server/db.js'
import { seedPreview } from './fixtures.js'
import { createSite } from '../server/loopback.js'

if (process.env.NODE_ENV === 'production') throw Error('Preview is local only')
await mkdir('.local', { recursive: true })
const db = await database({ local: true, path: resolve('.local/preview') })
if (!(await db.tx((c) => one(c, 'select id from app.staff limit 1')))) {
  const accounts = await seedPreview(db)
  await writeFile('.local/preview-accounts.json', JSON.stringify(accounts, null, 2), { mode: 0o600 })
}
const server = (await createSite(db)).listen(4173, '127.0.0.1', () =>
  console.log('Preview at http://127.0.0.1:4173'),
)
process.once('SIGINT', () =>
  server.close(async () => {
    await db.close()
    process.exit()
  }),
)
