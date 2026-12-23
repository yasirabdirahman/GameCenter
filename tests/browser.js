import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { once } from 'node:events'
import { database } from '../server/db.js'
import { createApp } from '../server/app.js'
import { seedPreview } from './fixtures.js'
import assert from 'node:assert/strict'
const db = await database({ local: true })
const accounts = await seedPreview(db)
const server = createApp(db).listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const base = 'http://127.0.0.1:' + server.address().port
await mkdir('test-results', { recursive: true })
try {
  for (const [width, height, role] of [
    [1440, 1060, 'owner'],
    [390, 844, 'owner'],
    [1280, 800, 'employee'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } })
    page.setDefaultTimeout(6500)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') console.log(e.text().slice(0, 180))
    })
    await page.goto(base)
    if (role === 'employee') {
      await page.getByRole('button', { name: 'Employee PIN' }).click()
      await page.getByLabel('6-digit PIN').fill(accounts.employee.pin)
    } else {
      await page.getByLabel('Email').fill(accounts[role].email)
      await page.getByLabel('Password').fill(accounts[role].password)
    }
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.station').first().waitFor()
    if (role === 'owner') {
      await page.locator('.hero img').evaluate((img) => img.decode())
      await page.screenshot({
        path: 'test-results/' + (width < 500 ? 'mobile' : 'desktop') + '.png',
        fullPage: true,
      })
    } else {
      assert.equal(await page.locator('nav a[href="/reports"]').count(), 0)
      assert.equal(await page.locator('.hero').count(), 1)
    }
    const check = async () =>
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Page overflow at ' + width + ' ' + page.url(),
      )
    await check()
    await page.getByRole('button', { name: 'New session' }).click()
    await page.getByText('Start session', { exact: true }).last().waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.station').first().click()
    await page.getByText('Add game', { exact: true }).first().waitFor()
    await page.locator('dialog .primary').last().click()
    await page.getByText('Register a new customer').waitFor()
    await check()
    await page.keyboard.press('Escape')
    for (const path of [
      'sessions',
      'waiting',
      'customers',
      'bills',
      ...(role === 'owner' ? ['cups', 'employees', 'reports', 'settings'] : []),
    ]) {
      await page.goto(base + '/' + path)
      await page.locator('main h1').waitFor()
      if (path === 'reports') await page.getByText('After expenses').waitFor()
      if (path === 'bills') {
        await page.locator('.ref:visible').first().click()
        await page.getByText('Payment history').waitFor()
        await page.keyboard.press('Escape')
      }
      if (path === 'customers') {
        await page.locator('input[type=search]').fill('not-a-customer')
        await page.getByText('No matching customers.').waitFor()
      }
      await check()
    }
    if (width < 500) await page.getByRole('button', { name: 'Open menu' }).click()
    await page.locator('.profile').click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.getByText('Staff sign in').waitFor()
    console.log(role, width, 'passed')
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
  await db.close()
}
