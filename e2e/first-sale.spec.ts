import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'

/**
 * From the sign-up form to the first paid bill, for every kind of venue, counting what the person taps and types.
 * The estimate assumes the seconds below: nobody has been timed. The target is ten minutes without help.
 */
const SECONDS = { tap: 6, field: 20, screen: 45 }

function counter(page: Page) {
  const count = { taps: 0, fields: 0, screens: 0 }
  return {
    count,
    tap: async (target: Locator) => {
      count.taps += 1
      await target.click()
    },
    type: async (target: Locator, text: string) => {
      count.fields += 1
      await target.fill(text)
    },
    screen: () => {
      count.screens += 1
    },
    button: (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }),
    link: (name: string) => page.getByRole('link', { name, exact: true }),
  }
}
type Walk = ReturnType<typeof counter>

async function signUpByHand(page: Page, w: Walk, branch: string, venue: string, licensed: boolean) {
  w.screen()
  await page.goto('/sign-up')
  await w.type(page.getByLabel('Business name'), 'Palm Kitchen')
  await w.type(page.getByLabel('Branch name'), branch)
  await page.getByLabel('Emirate').selectOption('DXB')
  w.count.fields += 1
  await w.tap(w.button(venue))
  if (licensed) await w.tap(page.getByRole('switch', { name: /alcohol/i }))
  await w.type(page.getByLabel('Your name'), 'Huda')
  await w.type(page.getByLabel('Email'), `walk-${crypto.randomUUID().slice(0, 8)}@example.com`)
  await w.type(page.getByLabel('Password'), 'correct horse battery')
  await w.tap(w.button('Create company'))
  // Going to another page before the answer is back would leave the person signed out.
  await expect(page).not.toHaveURL(/sign-up/)
}

/** The two things a sale needs: the charges looked at and a menu. */
async function getReady(w: Walk) {
  w.screen()
  await w.tap(w.link('Open the guide'))
  await w.tap(w.button('Check VAT and charges'))
  await w.tap(w.button('These are right'))
  await w.tap(w.button('Take the sample menu'))
  await w.tap(w.button('The warnings are right, publish'))
}

/** A licensed venue is asked for its licence on the guide, and then sells a drink with alcohol. */
async function recordLicence(page: Page, w: Walk) {
  await expect(page.getByText('Drinks with alcohol cannot be sold until')).toBeVisible()
  await w.type(page.getByLabel('Valid until'), '2028-12-31')
  await w.tap(w.button('Record the licence'))
  await expect(page.getByText('Drinks with alcohol cannot be sold until')).toHaveCount(0)
}

/** One dish over the counter, paid in cash. */
/** A dish on the order screen: its button ends with the price. */
const A_DISH = /\d\.\d{2}$/

async function sellOne(w: Walk, drink?: RegExp) {
  w.screen()
  await w.tap(w.link('Sell the first bill'))
  if (drink) {
    await w.tap(w.button('Bar'))
    await w.tap(w.button(drink))
    await w.tap(w.button('Take payment'))
    // The law asks the age of whoever buys it.
    await w.tap(w.button('Emirates ID'))
  } else {
    await w.tap(w.button(A_DISH).first())
    await w.tap(w.button('Take payment'))
  }
  await w.tap(w.link('Open shift'))
  await w.tap(w.button('Open shift'))
  await w.tap(w.button('Exact amount'))
  await expect(w.link('Back to the till')).toBeVisible()
}

function finish(name: string, { count }: Walk) {
  const minutes =
    (count.taps * SECONDS.tap + count.fields * SECONDS.field + count.screens * SECONDS.screen) / 60
  process.stdout.write(`First sale, ${name}: ${JSON.stringify(count)}, about ${minutes.toFixed(1)} minutes\n`)
  expect(minutes).toBeLessThan(10)
}

/** The kinds of venue a stranger may pick at sign-up, and whether they serve alcohol. */
const KINDS = [
  { name: 'cafeteria', venue: 'Restaurant', licensed: false },
  { name: 'café', venue: 'Café', licensed: false },
  { name: 'fine dining', venue: 'Restaurant', licensed: true },
  { name: 'bar', venue: 'Bar', licensed: true, drinks: true },
  { name: 'nightclub', venue: 'Nightclub', licensed: true, drinks: true },
  { name: 'bakery', venue: 'Bakery', licensed: false },
  { name: 'cloud kitchen', venue: 'Cloud kitchen', licensed: false },
]

for (const kind of KINDS) {
  test(`a ${kind.name} sells its first bill`, async ({ page }) => {
    const w = counter(page)
    await signUpByHand(page, w, 'Deira', kind.venue, kind.licensed)
    await getReady(w)
    if (kind.licensed) await recordLicence(page, w)
    await sellOne(w, kind.drinks ? /^House lager/ : undefined)
    finish(kind.name, w)
  })
}

test('a hotel with three outlets sells its first bill', async ({ page }) => {
  const w = counter(page)
  await signUpByHand(page, w, 'Lobby café', 'Hotel outlet', false)
  w.screen()
  await page.goto('/settings/company')
  w.count.taps += 2
  for (const outlet of ['Pool bar', 'All-day dining']) {
    await w.tap(w.button('Add branch'))
    const panel = page.getByRole('dialog')
    await w.type(panel.getByLabel('Name', { exact: true }), outlet)
    // The emirate of the first outlet is filled in already.
    await expect(panel.getByLabel('Emirate')).toHaveValue('DXB')
    await w.tap(panel.getByRole('button', { name: 'Hotel outlet', exact: true }))
    await w.tap(panel.getByRole('button', { name: 'Save' }))
    await expect(panel).toHaveCount(0)
  }
  await page.goto('/')
  w.count.taps += 1
  await getReady(w)
  await sellOne(w)
  finish('hotel', w)
})
