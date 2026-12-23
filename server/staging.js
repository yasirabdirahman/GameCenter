import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { homedir } from 'node:os'

export const directory = join(
  process.env.LOCALAPPDATA || join(homedir(), '.config'),
  'GameCenter',
  'staging',
)
// Only runtime settings are made available to the web server and test clients.
const settings = parseEnv(readFileSync(join(directory, '.env'), 'utf8'))
const ref = settings.STAGING_PROJECT_REF
const pooler = settings.STAGING_POOLER_HOST
export const stage = {
  SUPABASE_URL: settings.SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: settings.SUPABASE_PUBLISHABLE_KEY,
  DATABASE_URL: settings.DATABASE_URL,
  DATABASE_CA: settings.DATABASE_CA,
  PIN_SECRET: settings.PIN_SECRET,
}
const address = new URL(stage.DATABASE_URL)
if (
  !/^[a-z0-9]{20}$/.test(ref || '') ||
  !/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(pooler || '') ||
  !['postgres:', 'postgresql:'].includes(address.protocol) ||
  !stage.PIN_SECRET ||
  stage.PIN_SECRET.length < 32 ||
  stage.SUPABASE_URL !== 'https://' + ref + '.supabase.co' ||
  address.username !== 'game_web.' + ref ||
  address.hostname !== pooler ||
  address.port !== '5432' ||
  address.pathname !== '/postgres' ||
  address.search ||
  address.hash ||
  !stage.DATABASE_CA ||
  !stage.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')
) {
  throw Error('Expected the dedicated Game Center staging project and session pooler.')
}

if (import.meta.main) {
  Object.assign(process.env, stage, { HOST: '127.0.0.1', PORT: '3000', GAME_CENTER_STAGING: '1' })
  await import('./index.js')
}
