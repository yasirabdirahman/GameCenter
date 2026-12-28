import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { database } from '../server/db.js'
import { createSite } from '../server/loopback.js'
import { seedPreview } from './fixtures.js'
import { createRequire } from 'node:module'
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const db = await database({ local: true })
const accounts = await seedPreview(db)
const server = (await createSite(db)).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome' })
const problems = new Set(),
  links = new Set(),
  requests = new Set()
const check = (ok, note) => {
  if (!ok) problems.add(note)
}
async function pageFor(width) {
  const p = await browser.newPage({ viewport: { width, height: 850 } })
  p.setDefaultTimeout(8000)
  p.on('pageerror', (err) => problems.add(err.message))
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== base) {
      problems.add('Unexpected external request to ' + url.origin)
      return route.abort()
    }
    return route.continue()
  })
  await p.addInitScript({ path: axePath })
  return p
}
async function scan(p, label) {
  const results = await p.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return report.violations.map((rule) => [
      rule.id,
      [...new Set(rule.nodes.map((n) => n.failureSummary))].slice(0, 5),
      rule.nodes.slice(0, 2).map((n) => n.target),
    ])
  })
  for (const [rule, details, targets] of results) {
    const id = 'axe ' + rule + ' ' + details.join(' ')
    if (!problems.has(id)) console.log(label, targets)
    problems.add(id)
  }
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const heading = (p, name) => p.getByRole('heading', { name, exact: true }).first().waitFor()
const focus = (p) =>
  p.evaluate(
    () =>
      document.activeElement.getAttribute('aria-label') ||
      document.activeElement.name ||
      document.activeElement.textContent.trim().slice(0, 40),
  )
async function login(p, role) {
  await p.getByLabel('Email').fill(accounts[role].email)
  await p.getByLabel('Password').fill(accounts[role].password)
  await p.keyboard.press('Enter')
  await heading(p, 'Dashboard')
}
async function inspect(p, title) {
  const result = await p.evaluate(() => ({
    title: document.title,
    lang: document.documentElement.lang,
    description: document.querySelector('meta[name=description]')?.content,
    viewport: document.querySelector('meta[name=viewport]')?.content,
    overflow: document.documentElement.scrollWidth > innerWidth,
    links: [...document.links].map((x) => x.href),
    assets: [...document.querySelectorAll('script[src],link[href],img[src]')].map(
      (x) => x.src || x.href,
    ),
    unnamed: [...document.querySelectorAll('input,select')].filter(
      (x) => !x.labels?.length && !x.getAttribute('aria-label'),
    ).length,
  }))
  check(
    result.lang === 'en' && result.viewport?.includes('device-width') && result.description,
    'Missing metadata',
  )
  check(result.title.includes(title), 'Missing route title: ' + title)
  check(!result.overflow, 'Horizontal overflow: ' + title)
  check(!result.unnamed, 'Unlabelled control: ' + title)
  result.links.forEach((l) => links.add(l))
  result.assets.forEach((l) => requests.add(l))
}
try {
  const p = await pageFor(1440)
  let release
  const gate = new Promise((r) => {
    release = r
  })
  await p.route(
    '**/api/config',
    async (route) => {
      await gate
      await route.fulfill({ status: 503, json: { error: 'Test outage' } })
    },
    { times: 1 },
  )
  await p.goto(base, { waitUntil: 'domcontentloaded' })
  await p.getByRole('status').waitFor()
  release()
  await p.getByText('Test outage').waitFor()
  await button(p, 'Try again').click()
  await button(p, 'Sign in').waitFor()
  assert.equal(await p.locator('form h1.logo').count(), 1)
  assert.doesNotMatch(await p.locator('form').innerText(), /Staff sign in|Admins and employees use/)
  await inspect(p, 'Sign in')
  await scan(p, 'Login')
  await p.getByLabel('Email').focus()
  await p.keyboard.press('Tab')
  check((await focus(p)) === 'password', 'Password not reachable from email')
  await p.getByLabel('Email').fill(accounts.owner.email)
  await p.getByLabel('Password').fill('incorrect')
  await p.keyboard.press('Enter')
  await p.locator('form').getByRole('alert').waitFor()
  assert.match(await p.locator('form').getByRole('alert').innerText(), /invalid/i)
  // An explicit comparison keeps this check independent of the time of day.
  await p.route(
    '**/api/dashboard',
    async (route) => {
      const response = await route.fetch()
      const payload = await response.json()
      await route.fulfill({ response, json: { ...payload, previous: 20000, collected: 10000 } })
    },
    { times: 1 },
  )
  await login(p, 'owner')
  assert.match(await p.locator('.compare').innerText(), /-50%/)
  assert.equal(await p.locator('.compare .lucide-trending-down').count(), 1)
  console.log('Boot loading, error, retry, wrong password and keyboard login passed')
  await p.keyboard.press('Control+k')
  await p.getByRole('dialog').waitFor()
  check(
    (await focus(p)) === 'Customers, bills or active sessions',
    'Search shortcut does not focus search',
  )
  await p.locator('dialog input').fill('no-such-entry')
  await p.getByText('No results found.').waitFor()
  // Chromium uses Escape to clear a non-empty search field before closing the dialog.
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('dialog input').inputValue(), '')
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({ state: 'detached' })
  const launch = button(p, 'New session')
  await launch.focus()
  assert.equal(await launch.evaluate((el) => document.activeElement === el), true)
  await p.keyboard.press('Enter')
  await p.getByRole('dialog', { name: 'New session' }).waitFor()
  await scan(p, 'New session')
  for (let i = 0; i < 6; i++) {
    await p.keyboard.press('Tab')
    check(
      await p.evaluate(
        () => !!document.activeElement.closest('dialog') || document.activeElement === document.body,
      ),
      'Tab escaped modal',
    )
  }
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({ state: 'detached' })
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
  check(
    await launch.evaluate((el) => document.activeElement === el),
    'Focus not returned to dialog opener: ' + (await focus(p)),
  )
  await button(p, 'Pool').click()
  assert.equal(await p.locator('.station').count(), 3)
  await button(p, 'All').click()
  assert.equal(await p.locator('.station').count(), 8)
  await p.locator('.station').first().click()
  await p.locator('dialog .primary').last().click()
  await heading(p, 'Checkout')
  await p.getByText('Register a new customer').click()
  await p.locator('dialog input[name=name]').fill('QA Customer')
  await button(p, 'Save customer').click()
  await p.getByText('Register a new customer').waitFor()
  await p.locator('dialog select').first().selectOption({ label: 'QA Customer' })
  await scan(p, 'Checkout')
  await p.keyboard.press('Escape')
  for (const name of [
    'Dashboard',
    'Sessions',
    'Waiting List',
    'Employees',
    'Customers',
    'Bills',
    'Cups',
    'Reports',
    'Settings',
  ]) {
    const link = p.locator('nav a[title="' + name + '"]')
    await link.focus()
    await p.keyboard.press('Enter')
    await heading(p, name)
    if (name === 'Reports') await p.getByText('After expenses').waitFor()
    if (name === 'Customers') {
      await button(p, 'Add customer').click()
      await button(p, 'Save').click()
      assert.equal(await p.locator('dialog input:invalid').count(), 1)
      await p.getByLabel('Name', { exact: true }).fill('Keyboard Test')
      await p.keyboard.press('Enter')
      await p
        .getByRole('status')
        .getByText('Customer registered')
        .or(p.getByText('Customer registered', { exact: true }))
        .first()
        .waitFor()
      await p.locator('input[type=search]').fill('Keyboard Test')
      assert.equal(await p.locator('button.listrow').count(), 1)
      await p.locator('button.listrow').click()
      await p.getByText('No bills to show.').waitFor()
      await p.keyboard.press('Escape')
    }
    if (name === 'Bills') {
      await button(p, 'Outstanding').click()
      await p.locator('.tabs .selected', { hasText: 'Outstanding' }).waitFor()
      assert.ok((await p.locator('tbody tr').count()) > 0)
      assert.equal(await p.locator('tbody .green').count(), 0)
      await p.locator('.ref:visible').first().click()
      await p.getByText('Payment history').waitFor()
      await scan(p, 'Bill')
      await p.keyboard.press('Escape')
    }
    await inspect(p, name)
    await scan(p, name)
  }
  const paths = [
    '/',
    '/sessions',
    '/waiting',
    '/employees',
    '/customers',
    '/bills',
    '/cups',
    '/reports',
    '/settings',
  ]
  for (const href of [...links, ...requests]) {
    const u = new URL(href)
    assert.equal(u.origin, base)
    const res = await p.request.get(href)
    assert.equal(res.status(), 200, href)
    if (links.has(href)) assert.ok(paths.includes(u.pathname), href)
    else assert.doesNotMatch(res.headers()['content-type'], /text\/html/, href)
  }
  console.log(
    'Navigation, filters, registration, empty state, success toast and links:',
    links.size,
    'URLs and',
    requests.size,
    'assets',
  )
  const phone = await pageFor(360)
  await phone.goto(base)
  await login(phone, 'employee')
  await phone.keyboard.press('Tab')
  check((await focus(phone)) === 'Open menu', 'Closed mobile menu receives keyboard focus')
  await button(phone, 'Open menu').click()
  check((await focus(phone)) === 'Close menu', 'Mobile menu did not receive focus')
  await phone.keyboard.press('Escape')
  check((await focus(phone)) === 'Open menu', 'Focus lost after closing mobile menu')
  await inspect(phone, 'Dashboard')
  await scan(phone, 'Phone')
  for (const path of ['/settings', '/reports', '/cups', '/employees']) {
    await phone.goto(base + path)
    await heading(phone, 'Dashboard')
    assert.equal(new URL(phone.url()).pathname, '/')
  }
  await phone.locator('.station').first().click()
  await button(phone, 'Add game').click()
  await phone.getByText('Matches (6)').waitFor()
  await p.goto(base)
  await heading(p, 'Dashboard')
  await p.locator('.station').first().getByText('6 matches').waitFor()
  await phone.keyboard.press('Escape')
  // Both users choose the same station before either commits.
  for (const page of [p, phone]) {
    await page.locator('.station').filter({ hasText: 'PS5 02' }).click()
    await heading(page, 'New session')
  }
  await p.locator('dialog').getByRole('button', { name: 'Start session' }).click()
  await p.locator('dialog').getByText('Matches (0)').waitFor()
  const start = phone.locator('dialog').getByRole('button', { name: 'Start session' })
  if (await start.isEnabled()) {
    const result = phone.waitForResponse(
      (r) => r.url() === base + '/api/sessions' && r.request().method() === 'POST',
    )
    await start.click()
    assert.equal((await result).status(), 409)
    await phone.getByRole('dialog').getByRole('alert').waitFor()
  }
  await phone.getByText('Select another available station').waitFor({ state: 'attached' })
  assert.equal(await start.isDisabled(), true)
  await button(phone, 'PS5 05').click()
  assert.equal(await start.isEnabled(), true)
  await phone.keyboard.press('Escape')
  await phone.locator('.station').filter({ hasText: 'PS5 02' }).getByText('Active').waitFor()
  console.log('Conflicting station selection and recovery passed')
  await button(phone, 'Open menu').click()
  await phone.locator('.profile').click()
  await button(phone, 'Sign out').click()
  await button(phone, 'Sign in').waitFor()
  await phone.reload()
  await button(phone, 'Sign in').waitFor()
  console.log('Protected redirects, cross-device refresh and logout passed')
  if (problems.size) console.log([...problems].join('\n'))
  assert.equal(problems.size, 0, 'Accessibility, metadata, routing or layout findings')
  console.log('Keyboard, metadata, axe and layout assertions passed')
} finally {
  await browser.close()
  server.close()
  await db.close()
}
