import assert from 'node:assert/strict'
import test from 'node:test'
import { runtimeSettings } from '../server/hosted.js'

const ref = 'a'.repeat(20)
const pooler = 'aws-0-eu-west-2.pooler.supabase.com'
const fixture = {
  STAGING_PROJECT_REF: ref,
  STAGING_POOLER_HOST: pooler,
  PRODUCTION_PROJECT_REF: ref,
  PRODUCTION_POOLER_HOST: pooler,
  SUPABASE_URL: 'https://' + ref + '.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  DATABASE_URL: 'postgresql://game_web.' + ref + '@' + pooler + ':5432/postgres',
  DATABASE_CA: 'fixture',
  PIN_SECRET: 'x'.repeat(32),
  STAFF_PASSWORD: 'fixture',
}

test('desktop production rejects an unrelated Supabase project', () => {
  assert.throws(() => runtimeSettings('production', fixture), /different Supabase projects/)
})

test('hosted QA is disabled by default and checks both Auth and database identity', () => {
  assert.throws(() => runtimeSettings('staging', fixture), /disabled/)
  const qa = { ...fixture, ALLOW_ISOLATED_QA: 'yes' }
  assert.equal('STAFF_PASSWORD' in runtimeSettings('staging', qa), false)
  for (const field of ['SUPABASE_URL', 'DATABASE_URL']) {
    const mismatched = { ...qa, [field]: qa[field].replace(ref, 'b'.repeat(20)) }
    assert.throws(() => runtimeSettings('staging', mismatched), /session pooler/)
  }
})
