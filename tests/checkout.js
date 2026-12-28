import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { database } from '../server/db.js'
import { provision } from '../server/auth.js'
import { createSite } from '../server/loopback.js'

const db = await database({ local: true })
const account = {
  email: 'test@example.com',
  password: crypto.randomUUID(),
  name: 'Test Owner',
  role: 'owner',
}
await provision(db, account)
const server = (await createSite(db)).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => console.error(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const dlg = page.locator('dialog')
  const fill = (label, value) => dlg.getByLabel(label, { exact: true }).fill(value)
  const submit = async () => {
    await dlg.locator('form button.primary').last().click()
    await dlg.waitFor({ state: 'hidden' })
  }
  const go = async (path) => {
    await page.goto(base + path)
    await page.locator('main h1').waitFor()
  }
  await page.goto(base)
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await click('Sign in')
  await page.getByText('No stations here yet.', { exact: false }).waitFor()
  for (const [index, game] of ['PS5', 'Pool 1v1', 'Pool 2v2'].entries()) {
    await page.setViewportSize(index === 1 ? { width: 1440, height: 900 } : { width: 390, height: 844 })
    await go('/settings')
    if (!index) {
      await page.getByLabel('Center name').fill('Hargeisa Arena')
      await click('Save changes')
      await page.locator('.logo').first().getByText('Hargeisa Arena').waitFor({ state: 'attached' })
      await go('/settings')
      assert.ok((await page.title()).includes('Hargeisa Arena'))
    }
    await click('Add station')
    await fill('Station name', 'Station ' + index)
    if (index) await dlg.getByLabel('Type').selectOption('Pool')
    await submit()
    if (!index) {
      await go('/customers')
      for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
        await click('Add customer')
        await fill('Name', name)
        await submit()
      }
    }
    await go('/')
    await page.locator('.station').nth(index).click()
    if (!index) {
      await click('Start session')
      await click('Cancel session')
      await click('Confirm cancellation')
      await dlg.waitFor({ state: 'hidden' })
      await page.locator('.station').first().click()
    }
    if (index) await dlg.getByRole('button', { name: 'Pool', exact: true }).click()
    await dlg.getByRole('button', { name: game, exact: true }).click()
    await click('Start session')
    for (let i = 0; i < (index ? 1 : 4); i++) {
      await click('Add game')
      await dlg.getByText('Matches (' + (i + 1) + ')').waitFor()
    }
    if (!index) {
      await dlg.getByText('Free', { exact: true }).waitFor()
      await dlg.getByRole('button', { name: 'Remove match' }).first().click()
      await fill('Reason', 'Duplicate game')
      await click('Confirm removal')
      await dlg.waitFor({ state: 'hidden' })
      await go('/reports')
      const history = page.locator('.correction').filter({ hasText: 'Match removed' })
      await history.locator('summary').click()
      const text = await history.innerText()
      for (const item of ['PS5', 'Station 0', 'Game 1', 'Test Owner', 'Duplicate game', '4 → 3'])
        assert.ok(text.includes(item), item)
      assert.equal(await history.getByText('0 SLSH', { exact: true }).count(), 1)
      assert.doesNotMatch(text, /[{}]|[a-f0-9]{8}-[a-f0-9]{4}-|session_id|removed_at/)
      assert.equal(
        await page.locator('.summary .card').filter({ hasText: 'Matches' }).locator('h2').innerText(),
        '3',
      )
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await go('/')
      await page.locator('.station').first().click()
      await click('Add game')
      await dlg.getByText('Matches (4)').waitFor()
      console.log('Removed game report, free-game repricing and mobile layout passed')
    }
    await dlg.locator('.primary').last().click()
    const picks = dlg.getByLabel('Select customer')
    assert.equal(await picks.count(), 1)
    if (!index) await picks.first().selectOption({ index: 1 })
    else {
      assert.equal(await picks.first().inputValue(), '')
      assert.equal(await picks.first().getAttribute('required'), null)
    }
    await click('+ Add payment')
    if (!index) {
      await fill('Amount · SLSH', '4000')
      await click('+ Add payment')
      await dlg.getByLabel('Method').nth(1).selectOption('Cash')
    }
    await dlg.getByText('Confirm checkout', { exact: false }).click()
    await dlg.getByText('Session closed', { exact: true }).waitFor()
    if (index) await dlg.getByText('Walk-in', { exact: false }).first().waitFor()
    await click('Done')
    console.log(game, 'checkout passed')
  }
  await go('/customers')
  const alpha = page.locator('button.listrow').filter({ hasText: 'Alpha' })
  await go('/cups')
  await click('Create Cup')
  await fill('Cup name', 'Winter Cup')
  await fill('Number of players', '3')
  await fill('Entry fee · SLSH', '10000')
  await submit()
  await click('Register')
  await dlg.getByLabel('Select customer').selectOption({ index: 1 })
  await click('Register and create bill')
  await dlg.getByText('Payment history').waitFor()
  await click('Record payment')
  await fill('Amount · SLSH', '9000')
  await click('Record payment')
  await dlg.getByText('1,000 SLSH', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await go('/reports')
  await page.getByText('After expenses').waitFor()
  const removal = page.locator('.correction').filter({ hasText: 'Match removed' })
  await removal.locator('summary').click()
  await removal.getByText('4 → 3', { exact: true }).waitFor()
  assert.ok((await page.locator('.summary').textContent()).includes('25,000 SLSH'))
  console.log('Cup registration, partial payment and owner totals passed')
  await go('/cups')
  for (const index of [2, 3]) {
    await click('Register')
    await dlg.getByLabel('Select customer').selectOption({ index })
    await click('Register and create bill')
    await dlg.getByText('Payment history').waitFor()
    await page.keyboard.press('Escape')
  }
  await click('Start Cup')
  await page.getByText('Round 1', { exact: true }).first().waitFor()
  await click('Eliminate')
  await click('Confirm result')
  await page.getByText('Final', { exact: true }).waitFor()
  await click('Winner')
  await click('Confirm result')
  await dlg.waitFor({ state: 'hidden' })
  await go('/cups')
  await page
    .getByText(/Champion · /)
    .first()
    .waitFor()
  for (const kind of ['Pool', 'PS5']) {
    await go('/waiting')
    const queue = page.getByRole('region', { name: kind + ' queue' })
    await queue.getByLabel(kind + ' player name').fill('Alpha')
    await queue.getByRole('button', { name: 'Add', exact: true }).click()
    await queue.getByRole('button', { name: 'Start', exact: true }).click()
    await click('Start session')
    await click('Add game')
    await dlg.getByText('Matches (1)').waitFor()
    await dlg.locator('.primary').last().click()
    await dlg.getByLabel('Select customer').selectOption({ index: 1 })
    await dlg.getByText('Confirm checkout', { exact: false }).click()
    await click('Done')
  }
  await go('/customers')
  await alpha.click()
  assert.ok(await dlg.getByRole('button', { name: 'Delete customer' }).isDisabled())
  await dlg.getByText(/Cannot delete this customer. Outstanding balance: 7,000 SLSH/).waitFor()
  await click('Pay all outstanding bills')
  assert.equal(await dlg.locator('input:checked').count(), 3)
  await dlg.getByRole('button', { name: /Mark paid/ }).click()
  await dlg.waitFor({ state: 'hidden' })
  await alpha.click()
  await dlg.getByText('Outstanding · 0 SLSH').waitFor()
  await click('Delete customer')
  await click('Confirm deletion')
  await dlg.waitFor({ state: 'hidden' })
  await go('/customers')
  await page.getByText('Bravo', { exact: true }).first().waitFor()
  assert.equal(await alpha.count(), 0)
  await go('/cups')
  await page.getByText('Deleted player', { exact: true }).waitFor()
  await go('/bills')
  const retained = page.getByRole('row').filter({ hasText: 'Deleted customer' })
  await retained.first().waitFor()
  assert.equal(await retained.filter({ hasText: 'Paid' }).count(), 4)
  await click('Pay multiple bills')
  assert.equal(await dlg.locator('input:checked').count(), 0)
  await page.keyboard.press('Escape')
  console.log('Manual Cup to final, combined payment and walk-in selection passed')
  await go('/waiting')
  for (const kind of ['Pool', 'PS5']) {
    const queue = page.getByRole('region', { name: kind + ' queue' })
    await queue.getByLabel(kind + ' player name').fill(kind + ' player')
    await queue.getByRole('button', { name: 'Add', exact: true }).click()
    await queue.getByText(kind + ' player', { exact: true }).waitFor()
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('Start')
  await click('Start session')
  await click('Cancel session')
  await click('Confirm cancellation')
  await dlg.waitFor({ state: 'hidden' })
  await page.getByText('No one waiting for Pool.').waitFor()
  await click('Remove PS5 player')
  await click('Remove')
  await page.getByText('No one waiting for PS5.').waitFor()
  await go('/employees')
  await click('Add employee')
  await fill('Employee name', 'Desk')
  const deskEmail = 'desk@example.test',
    deskPassword = crypto.randomUUID()
  await fill('Employee email', deskEmail)
  await fill('Employee password', crypto.randomUUID())
  await submit()
  await click('Reset password')
  await fill('Employee password', deskPassword)
  await submit()
  await page.setViewportSize({ width: 1280, height: 900 })
  const cashier = await browser.newPage()
  cashier.setDefaultTimeout(8000)
  await cashier.goto(base)
  await cashier.getByLabel('Email').fill(deskEmail)
  await cashier.getByLabel('Password').fill(deskPassword)
  await cashier.keyboard.press('Enter')
  await cashier.locator('main h1').waitFor()
  await cashier.reload()
  await cashier.locator('main h1').waitFor()
  assert.equal(await cashier.locator('nav a[href="/employees"]').count(), 0)
  await click('Delete Desk')
  await click('Delete account')
  await dlg.waitFor({ state: 'hidden' })
  await cashier.reload()
  await cashier.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  console.log('Queues, start from waiting, employee email login, reset, reload and deletion passed')
} catch (e) {
  const page = browser.contexts()[0]?.pages()[0]
  if (page) console.error((await page.locator('body').innerText()).slice(-700))
  throw e
} finally {
  await browser.close()
  server.close()
  await db.close()
}
