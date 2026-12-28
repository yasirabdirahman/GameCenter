import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { directory, stage } from '../server/staging.js'
const accounts = JSON.parse(readFileSync(join(directory, 'accounts.json'), 'utf8'))
const browser = await chromium.launch({ channel: 'chrome' })
const employeeLogin = { email: randomUUID() + '@example.test', password: randomUUID() }
const name = 'QA temporary ' + randomUUID().slice(0, 10)
let ownerPage, employee
try {
  for (const [port, role] of [
    [5173, 'owner'],
    [3000, 'employee'],
  ]) {
    const base = 'http://127.0.0.1:' + port
    const cfg = await (await fetch(base + '/api/config')).json()
    assert.ok(cfg.url === stage.SUPABASE_URL && cfg.key === stage.SUPABASE_PUBLISHABLE_KEY)
    const p = await browser.newPage()
    const errors = []
    p.on('pageerror', () => errors.push('page error'))
    await p.route('**/*', (r) =>
      [base, stage.SUPABASE_URL].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
    )
    await p.goto(base)
    const heading = (name) =>
      p.getByRole('heading', { name, exact: true }).first().waitFor({ timeout: 20000 })
    const signIn = p.getByRole('button', { name: 'Sign in', exact: true })
    await signIn.waitFor()
    const creds = role === 'owner' ? accounts.owner : employeeLogin
    await p.getByLabel('Email').fill(creds.email)
    await p.getByLabel('Password').fill(creds.password)
    await p.keyboard.press('Enter')
    await heading('Dashboard')
    await p.reload()
    await heading('Dashboard')
    assert.equal(await p.getByRole('link', { name: 'Reports' }).count(), role === 'owner' ? 1 : 0)
    if (role === 'owner') {
      ownerPage = p
      await p.locator('nav a[href="/employees"]').click()
      await p.getByRole('button', { name: 'Add employee' }).click()
      await p.getByLabel('Employee name').fill(name)
      await p.getByLabel('Employee email').fill(employeeLogin.email)
      await p.getByLabel('Employee password').fill(employeeLogin.password)
      await p.getByRole('button', { name: 'Save employee' }).click()
      employee = p.getByRole('button', { name: 'Delete ' + name, exact: true })
      await employee.waitFor({ timeout: 20000 })
      assert.deepEqual(errors, [])
      continue
    }
    await p.locator('.profile').click()
    await p.getByRole('button', { name: 'Sign out', exact: true }).click()
    await signIn.waitFor()
    await p.reload()
    await signIn.waitFor()
    assert.deepEqual(errors, [])
    await p.close()
    console.log(port, role, 'login, dashboard, reload, navigation, logout and reload passed')
  }
} finally {
  try {
    if (ownerPage && (await employee?.isVisible())) {
      await employee.click()
      await ownerPage.getByRole('button', { name: 'Delete account' }).click()
      await employee.waitFor({ state: 'detached', timeout: 20000 })
      await ownerPage.locator('.profile').click()
      await ownerPage.getByRole('button', { name: 'Sign out', exact: true }).click()
      await ownerPage.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
      console.log('Owner login, reload, temporary employee account creation, deletion and logout passed')
    }
  } finally {
    await browser.close()
  }
}
