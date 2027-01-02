import { identityApi, setupApi } from '@mubinflow/contracts'
import type { Locator } from '@playwright/test'
import { api, expect, test } from './support/fixtures.ts'

/**
 * Can somebody without training open a restaurant in under 30 minutes? The whole way, from the sign-up form to going
 * live with a practice sale on the way, counting what the person has to tap and type. The limits fail the test when
 * the way gets longer. How long a person takes has not been measured: the estimate below says what it assumes.
 */
const SECONDS = { tap: 6, field: 20, screen: 45 }

test('a restaurant is opened from nothing, and the way is short', async ({ page }) => {
  test.setTimeout(90_000)
  const count = { taps: 0, fields: 0, screens: 0 }
  const tap = async (target: Locator) => {
    count.taps += 1
    await target.click()
  }
  const type = async (target: Locator, text: string) => {
    count.fields += 1
    await target.fill(text)
  }
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' })
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  const screen = () => {
    count.screens += 1
  }

  // Sign up.
  screen()
  await page.goto('/sign-up')
  await type(page.getByLabel('Business name'), 'Palm Kitchen')
  await type(page.getByLabel('Branch name'), 'Marina')
  await page.getByLabel('Emirate').selectOption('DXB')
  count.fields += 1
  await tap(button('Restaurant'))
  await type(page.getByLabel('Your name'), 'Huda')
  await type(page.getByLabel('Email'), `opening-${crypto.randomUUID().slice(0, 8)}@example.com`)
  await type(page.getByLabel('Password'), 'correct horse battery')
  await tap(button('Create company'))

  // The guide: the business, hours, charges, tables, kitchen.
  screen()
  await tap(link('Open the guide'))
  await type(page.getByLabel('Trade licence number'), 'CN-1234567')
  await type(page.getByLabel('Tax registration number (TRN)'), '100123456700003')
  await type(page.getByLabel('Address'), 'Marina Walk, Dubai')
  await tap(button('Save'))
  await expect(page.getByLabel('Open from')).toHaveValue('12:00')
  await tap(button('Save'))
  await tap(button('These are right'))
  await tap(button('Make the tables'))
  await tap(button('One screen for everything'))

  // A menu of their own from the dish library: twelve dishes, one price for most.
  screen()
  await tap(link('Pick from the dish library'))
  const dishes = [
    'Hummus',
    'Mutabal',
    'Fattoush',
    'Tabbouleh',
    'Lentil soup',
    'Chicken shawarma plate',
    'Mixed grill',
    'Chicken biryani',
    'Margherita pizza',
    'Karak tea',
    'Fresh orange juice',
    'Umm Ali',
  ]
  const search = page.getByLabel('Search dishes and drinks')
  for (const dish of dishes) {
    await type(search, dish)
    await tap(button(new RegExp(`^${dish}`)).first())
  }
  await tap(button('Set prices'))
  screen()
  await type(page.getByLabel('One price for the rest (AED)'), '32')
  await tap(button('Fill empty prices'))
  await tap(page.getByLabel('I have checked the allergens, pork, alcohol and calories of these dishes'))
  await tap(button(`Add ${dishes.length} dishes`))
  await tap(link('Open the menu'))
  await tap(button('Publish'))
  // Publishing shows what guests will see and asks once more.
  await tap(page.getByRole('dialog').getByRole('button', { name: 'Publish' }))
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)

  // Somebody to serve, then one practice sale through till, kitchen and payment.
  screen()
  await tap(link('Setup guide'))
  await tap(page.locator('#step-team'))
  await type(page.getByLabel('Name', { exact: true }), 'Sara')
  await type(page.getByLabel('PIN', { exact: true }), '2468')
  await tap(button('Add person'))
  await tap(page.locator('#step-practice'))
  await tap(link('Open practise mode'))
  screen()
  await tap(button('Start practising'))
  await tap(link('Go to the tables'))
  await tap(link('Till'))
  await tap(link('Counter sale'))
  await tap(button(/^Hummus/))
  await tap(button('Take payment'))
  await tap(button('Exact amount'))
  await expect(page.getByText('Practice only: no money was taken and no invoice was made.')).toBeVisible()
  await tap(link('End'))
  await tap(button('End practising'))

  // Go live.
  screen()
  await tap(link('Back office'))
  await tap(link('Setup guide'))
  await tap(button('Go live'))
  await expect(page.getByText(/has been selling with the system since/)).toBeVisible()

  const status = await api(page.request, setupApi.status, {
    branchId: (await api(page.request, identityApi.me)).branches[0]?.id ?? '',
  })
  expect(status.missing).toEqual([])

  const minutes =
    (count.taps * SECONDS.tap + count.fields * SECONDS.field + count.screens * SECONDS.screen) / 60
  test.info().annotations.push({
    type: 'opening',
    description: `${JSON.stringify(count)}, about ${Math.round(minutes)} minutes`,
  })
  process.stdout.write(
    `Opening a restaurant: ${JSON.stringify(count)}, about ${Math.round(minutes)} minutes\n`,
  )
  expect(count.taps).toBeLessThanOrEqual(50)
  expect(count.fields).toBeLessThanOrEqual(25)
  expect(minutes).toBeLessThan(30)
})
