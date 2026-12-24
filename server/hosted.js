import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { homedir } from 'node:os'

// Pin the live project independently of the private files. Even a copied .env must
// never turn a hosted QA command into a production writer.
const liveProject = 'a2cf62db880342d579bea9f67a70908993222fcd369fb1c739dfca43704c3a7b'

export function hostedDirectory(profile) {
  return join(process.env.LOCALAPPDATA || join(homedir(), '.config'), 'GameCenter', profile)
}

export function readHosted(profile) {
  return runtimeSettings(profile, parseEnv(readFileSync(join(hostedDirectory(profile), '.env'), 'utf8')))
}

/** @param {'production'|'staging'} profile @param {Record<string,string>} settings */
export function runtimeSettings(profile, settings) {
  const production = profile === 'production'
  const ref = production ? settings.PRODUCTION_PROJECT_REF : settings.STAGING_PROJECT_REF
  const pooler = production ? settings.PRODUCTION_POOLER_HOST : settings.STAGING_POOLER_HOST
  const live =
    createHash('sha256')
      .update(ref || '')
      .digest('hex') === liveProject
  if (live !== production) throw Error('Production and QA must use different Supabase projects.')
  if (!production && settings.ALLOW_ISOLATED_QA !== 'yes') throw Error('Hosted QA is disabled.')
  const runtime = {
    SUPABASE_URL: settings.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: settings.SUPABASE_PUBLISHABLE_KEY,
    DATABASE_URL: settings.DATABASE_URL,
    DATABASE_CA: settings.DATABASE_CA,
    PIN_SECRET: settings.PIN_SECRET,
  }
  const address = new URL(runtime.DATABASE_URL)
  if (
    !/^[a-z0-9]{20}$/.test(ref || '') ||
    !/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(pooler || '') ||
    !['postgres:', 'postgresql:'].includes(address.protocol) ||
    !runtime.PIN_SECRET ||
    runtime.PIN_SECRET.length < 32 ||
    runtime.SUPABASE_URL !== 'https://' + ref + '.supabase.co' ||
    address.username !== 'game_web.' + ref ||
    address.hostname !== pooler ||
    address.port !== '5432' ||
    address.pathname !== '/postgres' ||
    address.search ||
    address.hash ||
    !runtime.DATABASE_CA ||
    !runtime.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')
  ) {
    throw Error('Expected the configured Game Center project and session pooler.')
  }
  return runtime
}
