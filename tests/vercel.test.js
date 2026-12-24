import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import backend from '../api/backend.js'
import { database } from '../server/db.js'
import { createApp } from '../server/app.js'
import { provision } from '../server/auth.js'
import { vercelHandler } from '../server/vercel.js'

async function serve(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  return async (path, status, body, token, ip = '192.0.2.15') => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'x-vercel-forwarded-for': ip,
        'x-forwarded-for': '198.51.100.77',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    assert.equal(res.status, status, path)
    assert.match(res.headers.get('cache-control'), /no-store/)
    return res.json()
  }
}

test('Vercel API routes precede the browser fallback and use one function', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.deepEqual(config.rewrites, [
    { source: '/api', destination: '/api/backend' },
    { source: '/api/(.*)', destination: '/api/backend' },
    { source: '/(.*)', destination: '/index.html' },
  ])
  assert.equal(typeof backend, 'function')
})

test('Vercel handler retries failed startup and shares the checked app across requests', async (t) => {
  const db = await database({ local: true })
  t.after(() => db.close())
  const owner = { email: 'owner@example.test', password: crypto.randomUUID() }
  await provision(db, { ...owner, role: 'owner', name: 'Test Owner' })
  let starts = 0
  const handler = vercelHandler(async () => {
    if (++starts === 1) throw Error('Simulated cold start failure')
    return createApp(db)
  })
  const call = await serve(t, handler)
  await call('/index.html', 404)
  assert.equal(starts, 0)
  assert.match((await call('/api/health', 503)).error, /API unavailable/)
  const [health, config] = await Promise.all([call('/api/health', 200), call('/api/config', 200)])
  assert.ok(health.ok && config.local)
  assert.equal(starts, 2)
  await call('/api/dashboard', 401)
  await call('/api/backend', 401)
  const { token } = await call('/api/login', 200, owner)
  await call('/api/reports?from=2026-01-01&to=2026-01-02', 200, undefined, token)
  const credentials = { email: 'teller@example.test', password: crypto.randomUUID() }
  await call('/api/employees', 200, { name: 'Employee', ...credentials }, token)
  const employee = await call('/api/login', 200, credentials)
  await call('/api/employees', 403, { name: 'Other', ...credentials }, employee.token)
  const entry = await call('/api/waiting', 200, { kind: 'Pool', name: 'Test' }, employee.token)
  const dashboard = await call('/api/dashboard', 200, undefined, token)
  assert.equal(dashboard.waiting[0].id, entry.id)
  await call('/api/logout', 200, {}, employee.token)
  await call('/api/dashboard', 401, undefined, employee.token)
  for (let i = 0; i < 10; i++) await call('/api/login', 401, { ...credentials, password: 'incorrect' })
  await call('/api/login', 429, { ...credentials, password: 'incorrect' })
  await call('/api/login', 401, { ...credentials, password: 'incorrect' }, undefined, '192.0.2.16')
  assert.equal(starts, 2)
})
