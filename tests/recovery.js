import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'

const app = express()
const provider = 'https://auth.example.invalid'
app.get('/api/config', (_req, res) =>
  res.json({ url: provider, key: 'sb_publishable_fixture', name: 'Demo' }),
)
let requested = 0
app.post('/api/forgot-password', express.json(), (req, res) => {
  if (req.body.email === 'admin@example.test') requested++
  res.json({ ok: true })
})
app.use(express.static('dist'))
app.get('/reset-password', (_req, res) => res.sendFile('index.html', { root: 'dist' }))
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(10000)
  const password = crypto.randomUUID()
  const user = { id: crypto.randomUUID(), email: 'admin@example.test', aud: 'authenticated' }
  let updated = false
  await p.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === base) return route.continue()
    if (url.origin !== provider) return route.abort()
    if (url.pathname === '/auth/v1/user' && req.method() === 'PUT') {
      updated = req.postDataJSON().password === password
    }
    return route.fulfill({ json: user, headers: { 'access-control-allow-origin': base } })
  })
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base)
  await click('Forgot password?')
  await p.getByLabel('Email').fill(user.email)
  await click('Send reset link')
  await p.getByText(/check your inbox/).waitFor()
  assert.equal(requested, 1)
  await p.goto(base + '/reset-password#error=access_denied')
  await p.getByText(/invalid or expired/).waitFor()
  // Only the isolated mock above receives this test session.
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = [
    encode({ typ: 'JWT', alg: 'HS256' }),
    encode({ sub: user.id, exp: Math.ceil(Date.now() / 1000) + 3600 }),
    encode('fixture'),
  ].join('.')
  await p.goto(base + '/reset-password#type=recovery&access_token=' + token + '&refresh_token=fixture')
  await p.getByLabel('New password').fill(password)
  assert.equal(new URL(p.url()).hash, '')
  await p.getByLabel('Confirm password').fill(crypto.randomUUID())
  await click('Save password')
  await p.getByText('Passwords do not match.').waitFor()
  assert.equal(updated, false)
  await p.getByLabel('Confirm password').fill(password)
  await click('Save password')
  await p.getByText(/Password updated/).waitFor()
  assert.equal(updated, true)
  console.log('Mocked admin recovery, expired link, mismatch and password update passed. No mail sent.')
} finally {
  await browser.close()
  server.close()
}
