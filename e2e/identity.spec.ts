import { floorApi, identityApi, orderingApi } from '@mubinflow/contracts'
import { totpCode } from '../apps/api/src/platform/crypto.ts'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

test('an owner signs up, adds a waiter and the waiter signs in on a connected till', async ({
  page,
  browser,
}) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('link', { name: 'Create your company' }).click()
  await page.getByRole('button', { name: 'Create company' }).click()
  await expect(page.getByText('This is needed.').first()).toBeVisible()

  await page.getByLabel('Business name').fill('Palm Kitchen')
  await page.getByLabel('Branch name').fill('Marina')
  await page.getByLabel('Emirate').selectOption('DXB')
  await page.getByRole('button', { name: 'Café', exact: true }).click()
  await page.getByLabel('Your name').fill('Huda')
  await page.getByLabel('Email').fill(`owner-${Date.now()}@example.com`)
  await page.getByLabel('Password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Create company' }).click()
  await expect(page.getByRole('heading', { name: 'Hello Huda' })).toBeVisible()

  await openFromMenu(page, 'Settings', 'People')
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Sara')
  await page.getByLabel('PIN for tills').fill('12')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('4 to 6 digits').last()).toBeVisible()
  await page.getByLabel('PIN for tills').fill('2468')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Sara.*Waiter/ })).toBeVisible()

  await openFromMenu(page, 'Settings', 'Tills and screens')
  await page.getByRole('button', { name: 'Add screen' }).click()
  await page.getByLabel('Name').fill('Front till')
  await page.getByRole('button', { name: 'Next' }).click()
  const code = (await page.getByTestId('pairing-code').innerText()).trim()

  const till = await (await browser.newContext()).newPage()
  await till.goto('/device')
  await till.getByLabel('Pairing code').fill(code)
  await till.getByRole('button', { name: 'Connect' }).click()
  await till.getByRole('button', { name: 'Sara' }).click()
  for (const digit of '1111') await till.getByRole('button', { name: digit, exact: true }).click()
  await till.getByRole('button', { name: 'Confirm' }).click()
  await expect(till.getByText('Wrong PIN.')).toBeVisible()
  await till.keyboard.type('2468')
  await till.keyboard.press('Enter')
  // A waiter may take money, so a connected till shows them the till.
  await expect(till).toHaveURL(/\/pos\/till$/)
  await till.goto('/')
  await expect(till.getByRole('heading', { name: 'Hello Sara' })).toBeVisible()
  // A waiter has few pages and sees them all at once, without the office ones.
  await expect(till.getByRole('link', { name: 'Tables', exact: true })).toBeVisible()
  await expect(till.getByRole('link', { name: 'People' })).toHaveCount(0)
  await till.goto('/settings/people')
  await expect(till.getByText('You are not allowed to do this.')).toBeVisible()
})

test('the menu unfolds one group at a time and finds a page by its name', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings/company')
  const menu = page.getByRole('navigation', { name: 'Menu' })
  await expect(menu.getByRole('link', { name: 'People' })).toBeVisible()
  await expect(menu.getByRole('link', { name: 'Payroll' })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Team' }).click()
  await expect(menu.getByRole('link', { name: 'Payroll' })).toBeVisible()
  await expect(menu.getByRole('link', { name: 'People' })).toHaveCount(0)
  await menu.getByLabel('Find a page').fill('zzz')
  await expect(menu.getByText('No page with this name.')).toBeVisible()
  await menu.getByLabel('Find a page').fill('vat ret')
  await menu.getByRole('link', { name: 'VAT return' }).click()
  await expect(page).toHaveURL(/\/vat$/)
  await expect(menu.getByRole('button', { name: 'Money' })).toHaveAttribute('aria-expanded', 'true')
  await expectGoodPage(page)
})

test('a lost password is set again with a recovery code', async ({ page }) => {
  const { email } = await signUp(page)
  await page.goto('/account')
  await page.getByLabel('Password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Make new codes' }).click()
  const code = (await page.getByTestId('recovery-codes').locator('li').first().innerText()).trim()
  await api(page.request, identityApi.logout)

  await page.goto('/login')
  await page.getByRole('link', { name: 'Forgot your password?' }).click()
  await expect(page.getByRole('heading', { name: 'Get back in' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a link' }).click()
  await expect(page.getByRole('status')).toContainText('If that address has an account')
  await page.getByLabel('Recovery code').fill(code)
  await page.getByLabel('New password').fill('a brand new password')
  await page.getByRole('button', { name: 'Set the new password' }).click()
  await expect(page.getByText('The password is changed')).toBeVisible()

  await page.getByRole('link', { name: 'Back to sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a brand new password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible()
})

test('a paused branch says so on the till and takes no order', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, identityApi.updateBranch, {
    params: { id: branchId },
    body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'], status: 'paused' },
  })
  await page.goto('/pos/till')
  await expect(page.getByRole('status').filter({ hasText: 'This branch is paused' })).toBeVisible()
  await expect(
    api(page.request, orderingApi.openOrder, { body: { channel: 'counter' }, branchId }),
  ).rejects.toThrow('branch_paused')
})

test('company details are checked and saved', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings/company')
  await page.getByLabel('Tax registration number').fill('123')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('15 digits, starting with 1')).toBeVisible()
  await page.getByLabel('Tax registration number').fill('100000000000003')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  const me = await api(page.request, identityApi.me)
  expect(me.company.trn).toBe('100000000000003')

  await page.getByRole('button', { name: 'Add branch' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name', { exact: true }).fill('Al Majaz')
  await panel.getByLabel('Emirate').selectOption('SHJ')
  await expect(panel.getByText('Alcohol licence')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Bakery' }).click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Al Majaz.*Sharjah/ })).toBeVisible()
  await page.getByLabel('Branch').selectOption({ label: 'Al Majaz' })
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByText('Palm Kitchen, Al Majaz')).toBeVisible()
})

const PAGES = [
  '/',
  '/settings/company',
  '/settings/people',
  '/settings/devices',
  '/settings/activity',
  '/account',
]
for (const lang of ['en', 'ar'] as const) {
  test(`every screen is accessible and fits a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    for (const path of ['/login', '/sign-up', '/device', '/forgot-password', '/reset-password']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectGoodPage(page)
    }
    await signUp(page)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of PAGES) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr')
  })
}

test('a company that requires two-step sign-in leads a manager through setting it up', async ({
  page,
  browser,
}) => {
  await signUp(page)
  const enrol = await api(page.request, identityApi.startTwoStep)
  await api(page.request, identityApi.confirmTwoStep, {
    body: { secret: enrol.secret, code: totpCode(enrol.secret, new Date()) },
  })
  await api(page.request, identityApi.saveSecurity, { body: { twoStepRequired: true } })
  const email = `manager-${Date.now()}@example.com`
  await api(page.request, identityApi.createUser, {
    body: {
      name: 'Mona',
      email,
      password: 'correct horse battery',
      roles: [{ branchId: null, builtinRole: 'manager', roleId: null }],
    },
  })

  const manager = await (await browser.newContext()).newPage()
  await manager.request.post('/api/identity/login', { data: { email, password: 'correct horse battery' } })
  // Wherever they go, office screens and the floor alike, they are taken to set it up.
  for (const path of ['/', '/settings/people', '/pos']) {
    await manager.goto(path)
    await expect(manager.getByText('Your company requires two-step sign-in.')).toBeVisible()
  }
  await expectGoodPage(manager)
  await manager.getByRole('button', { name: 'Turn on', exact: true }).click()
  const secret = (await manager.locator('code').innerText()).trim()
  await manager.getByLabel('Code from your phone').fill(totpCode(secret, new Date()))
  await manager.getByRole('button', { name: 'Confirm' }).click()
  await expect(manager.getByText('Your company requires two-step sign-in.')).toHaveCount(0)
  await manager.goto('/settings/people')
  await expect(manager.getByRole('heading', { name: 'People' })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`signing in on a paired screen lands on that screen (${lang})`, async ({ page, browser }) => {
    const { branchId } = await signUp(page)
    const screens = [
      { kind: 'till', role: 'cashier', lands: /\/pos\/till$/ },
      { kind: 'waiter', role: 'waiter', lands: /\/pos$/ },
      { kind: 'kitchen', role: 'kitchen', lands: /\/pos\/kitchen$/ },
    ] as const
    for (const [i, screen] of screens.entries()) {
      const name = `${screen.role} ${i}`
      const pin = `246${i}`
      await api(page.request, identityApi.createUser, {
        body: { name, pin, language: 'en', roles: [{ branchId, builtinRole: screen.role, roleId: null }] },
      })
      const { pairingCode } = await api(page.request, identityApi.createDevice, {
        body: { name: screen.kind, kind: screen.kind },
        branchId,
      })
      const device = await (await browser.newContext()).newPage()
      if (lang === 'ar') await useArabic(device)
      await device.goto('/device')
      await device.getByLabel(lang === 'en' ? 'Pairing code' : 'رمز الربط').fill(pairingCode)
      await device.getByRole('button', { name: lang === 'en' ? 'Connect' : 'ربط' }).click()
      await device.getByRole('button', { name }).click()
      await device.keyboard.type(pin)
      await device.keyboard.press('Enter')
      await expect(device).toHaveURL(screen.lands)
      await device.context().close()
    }
  })
}

test('a waiter gets a card and signs in on the till with it, in both languages', async ({
  page,
  browser,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, identityApi.createUser, {
    body: { name: 'Sara', language: 'en', roles: [{ branchId, builtinRole: 'waiter', roleId: null }] },
  })
  await page.goto('/settings/people')
  await page.getByRole('row', { name: /Sara/ }).getByRole('button', { name: 'Sara' }).click()
  const panel = page.getByRole('dialog')
  // A card reader types the number and presses Enter.
  await panel.getByLabel('Tap the card on the reader now').pressSequentially('0012345678')
  await page.keyboard.press('Enter')
  await expect(panel.getByText('Card 1')).toBeVisible()
  await expectGoodPage(page)

  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Front till', kind: 'till' },
    branchId,
  })
  const till = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage()
  await till.goto('/device')
  await till.getByLabel('Pairing code').fill(pairingCode)
  await till.getByRole('button', { name: 'Connect' }).click()
  await expect(till.getByText('use your card or wristband')).toBeVisible()
  await expectGoodPage(till)
  await till.keyboard.type('5550001111')
  await till.keyboard.press('Enter')
  await expect(till.getByText('This card is not known here.')).toBeVisible()
  await till.keyboard.type('0012345678')
  await till.keyboard.press('Enter')
  await expect(till).toHaveURL(/\/pos\/till$/)

  await till.getByRole('button', { name: 'Switch person' }).click()
  await useArabic(till)
  await till.reload()
  await expect(till.getByText('أو استخدم بطاقتك')).toBeVisible()
  await expectGoodPage(till)
  await till.keyboard.type('0012345678')
  await till.keyboard.press('Enter')
  await expect(till).toHaveURL(/\/pos\/till$/)
  await till.context().close()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the owner limits how far back a person may look (${lang})`, async ({ page }) => {
    const company = await signUp(page)
    await api(page.request, identityApi.createUser, {
      body: {
        name: 'Omar',
        pin: '9753',
        language: 'en',
        roles: [{ branchId: company.branchId, builtinRole: 'manager', roleId: null }],
      },
    })
    const ar = lang === 'ar'
    if (ar) await useArabic(page)
    await page.goto('/settings/people')
    await page.getByText('Omar').click()
    const dialog = page.getByRole('dialog')
    const field = dialog.getByLabel(
      ar ? 'أقصى مدة يمكنه الرجوع إليها (بالأيام)' : 'How far back they may look (days)',
    )
    await field.fill('30')
    await expectGoodPage(page)
    await dialog.getByRole('button', { name: ar ? 'حفظ' : 'Save' }).click()
    await expect(dialog).toHaveCount(0)
    const omar = (await api(page.request, identityApi.listUsers)).find((u) => u.name === 'Omar')
    expect(omar?.reportDays).toBe(30)
  })
}

test('a waiter, a cashier and a cook who sign in with e-mail land on their work screen', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  // A venue with tables: without one the waiter's screen is the counter.
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Inside', count: 1, seats: 4 }] },
    branchId: company.branchId,
  })
  for (const [role, landing] of [
    ['waiter', /\/pos$/],
    ['cashier', /\/pos\/till$/],
    ['kitchen', /\/pos\/kitchen$/],
  ] as const) {
    const email = `${role}-${crypto.randomUUID().slice(-12)}@example.com`
    await api(page.request, identityApi.createUser, {
      body: {
        name: role,
        email,
        password: 'correct horse battery',
        roles: [{ branchId: null, builtinRole: role, roleId: null }],
      },
    })
    const theirs = await (await browser.newContext()).newPage()
    await theirs.goto('/login')
    await theirs.getByLabel('Email').fill(email)
    await theirs.getByLabel('Password').fill('correct horse battery')
    await theirs.getByRole('button', { name: 'Sign in' }).click()
    await expect(theirs, role).toHaveURL(landing)
    await expect(theirs.getByRole('heading').first()).toBeVisible()
    await theirs.context().close()
  }
})
