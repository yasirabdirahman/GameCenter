import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database } from '../server/db.js'
import { createApp } from '../server/app.js'
import { provision } from '../server/auth.js'
import { netlifyAdapter } from '../server/netlify.js'

test('Netlify rewrite and direct function URLs share the protected API', async (t) => {
  const db = await database({ local: true })
  t.after(() => db.close())
  const owner = { email: 'owner@example.test', password: crypto.randomUUID() }
  await provision(db, { ...owner, role: 'owner', name: 'Test Owner' })
  const invoke = netlifyAdapter(createApp(db))
  const call = async (path, status, body = undefined, token = undefined, query = undefined) => {
    const result = await invoke(
      {
        path,
        httpMethod: body ? 'POST' : 'GET',
        headers: {
          'x-nf-client-connection-ip': '192.0.2.15',
          'x-forwarded-for': '198.51.100.1',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
          ...(body
            ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }
            : {}),
        },
        queryStringParameters: query,
        body: body ? Buffer.from(JSON.stringify(body)).toString('base64') : null,
        isBase64Encoded: !!body,
      },
      {},
    )
    assert.equal(result.statusCode, status, path)
    return JSON.parse(result.body)
  }
  assert.equal((await call('/api/health', 200)).ok, true)
  assert.equal((await call('/.netlify/functions/api/config', 200)).local, true)
  await call('/api/dashboard', 401)
  await call('/.netlify/functions/api/dashboard', 401)
  await call('/index.html', 404)
  const { token } = await call('/api/login', 200, owner)
  await call('/api/reports', 200, undefined, token, { from: '2026-01-01', to: '2026-01-02' })
  await call('/api/employees', 200, { name: 'Employee', pin: '071620' }, token)
  const employee = await call('/.netlify/functions/api/pin', 200, { pin: '071620' })
  await call('/api/employees', 403, { name: 'Other', pin: '817732' }, employee.token)
  const entry = await call('/api/waiting', 200, { kind: 'Pool', name: 'Test' }, employee.token)
  const dashboard = await call('/.netlify/functions/api/dashboard', 200, undefined, token)
  assert.equal(dashboard.waiting[0].id, entry.id)
  await call('/api/logout', 200, {}, employee.token)
  await call('/api/dashboard', 401, undefined, employee.token)
})
