import AxeBuilder from '@axe-core/playwright'
import type { BodyInput, Endpoint, QueryInput, ResponseOf, SignUpInput } from '@mubinflow/contracts'
import { complianceApi, identityApi } from '@mubinflow/contracts'
import { type APIRequestContext, test as base, expect, type Page } from '@playwright/test'

export { expect }

const unique = () => crypto.randomUUID().slice(0, 13)

/**
 * Every test's owner signs up from an address of their own, as real owners do. Without it the whole suite looks like one
 * visitor, and the limit on new companies from one address stops it. The test servers sit behind "one proxy".
 */
const visitorAddress = () => `10.${[...crypto.getRandomValues(new Uint8Array(3))].join('.')}`

/** Calls the API as whoever is signed in on the page. Use it to prepare data, not to replace clicking. */
export async function api<E extends Endpoint>(
  request: APIRequestContext,
  endpoint: E,
  options: {
    params?: Record<string, string>
    query?: QueryInput<E>
    body?: BodyInput<E>
    branchId?: string
    headers?: Record<string, string>
  } = {},
): Promise<ResponseOf<E>> {
  const path = endpoint.path.replace(/:(\w+)/g, (_, name: string) => options.params?.[name] ?? '')
  const response = await request.fetch(`/api${path}`, {
    method: endpoint.method,
    ...(options.query ? { params: options.query as Record<string, string> } : {}),
    ...(options.body === undefined ? {} : { data: options.body }),
    headers: { ...options.headers, ...(options.branchId ? { 'x-branch-id': options.branchId } : {}) },
  })
  if (!response.ok())
    throw new Error(`${endpoint.method} ${path}: ${response.status()} ${await response.text()}`)
  return (await response.json()) as ResponseOf<E>
}

export interface SignedUp {
  companyId: string
  branchId: string
  email: string
  password: string
}

/** Creates a fresh company and signs its owner in on this page. */
export async function signUp(page: Page, branch: Partial<SignUpInput['branch']> = {}): Promise<SignedUp> {
  const email = `owner-${unique()}@example.com`
  const password = 'correct horse battery'
  await api(page.request, identityApi.signUp, {
    headers: { 'x-forwarded-for': visitorAddress() },
    body: {
      companyName: 'Palm Kitchen',
      ownerName: 'Huda',
      email,
      password,
      branch: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'], ...branch },
    },
  })
  const me = await api(page.request, identityApi.me)
  const branchId = me.branches[0]?.id ?? ''
  // A licensed venue has its alcohol licence on file: without it nothing alcoholic is sold.
  if (branch.alcoholLicensed && branch.emirate !== 'SHJ') await recordAlcoholLicence(page, branchId)
  return { companyId: me.company.id, branchId, email, password }
}

async function recordAlcoholLicence(page: Page, branchId: string) {
  let id: string | undefined
  await expect
    .poll(async () => {
      const { items } = await api(page.request, complianceApi.overview, { branchId })
      id = items.find((i) => i.ruleKey?.startsWith('alcohol_licence_'))?.id
      return id
    })
    .toBeDefined()
  await api(page.request, complianceApi.addRecord, {
    branchId,
    params: { id: id as string },
    body: { expiresOn: '2099-12-31' },
  })
}

/** Switches the whole interface to Arabic before the page loads. */
export const useArabic = (page: Page) => page.addInitScript(() => localStorage.setItem('mf.lang', 'ar'))

/** Opens a page from the side menu, as an owner does: unfold the group, then choose the page. */
export async function openFromMenu(page: Page, group: string, name: string) {
  const heading = page.getByRole('button', { name: group, exact: true })
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click()
  await page.getByRole('link', { name, exact: true }).click()
}

/** No accessibility violations, nothing wider than the screen. Run it on every new page in both languages. */
export async function expectGoodPage(page: Page) {
  // A colour halfway through its change is nobody's contrast. Endless movements, such as a spinner, are not waited for.
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY)
        .map((a) => a.finished),
    ),
  )
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

/** What WebKit logs for a request or a piece of the app still on its way when the page is left. */
const LEFT_BEHIND = /due to access control checks|Importing a module script failed/

/** Fails a test when the page logs an error, which includes every missing text. */
export const test = base.extend<{ noConsoleErrors: undefined; ownScreens: undefined }>({
  /**
   * The screens a journey opens beside its own are closed with it. Left open they go on asking the server for news
   * until the last test, slow everything after them, and turn up in the pictures of a later failure.
   */
  ownScreens: [
    async ({ browser }, use, info) => {
      const before = new Set(browser.contexts())
      await use(undefined)
      // After a failure they stay until Playwright has taken its pictures. It then starts a new browser by itself.
      if (info.status !== info.expectedStatus) return
      await Promise.all(
        browser
          .contexts()
          .filter((c) => !before.has(c))
          .map((c) => c.close()),
      )
    },
    { auto: true },
  ],
  noConsoleErrors: [
    async ({ page, browserName }, use) => {
      const errors: string[] = []
      page.on('console', (message) => {
        // The browser logs every 4xx answer by itself. Those are checked by the tests, not here.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
          errors.push(message.text())
      })
      page.on('pageerror', (error) => errors.push(String(error)))
      await use(undefined)
      expect(errors.filter((e) => !(browserName === 'webkit' && LEFT_BEHIND.test(e)))).toEqual([])
    },
    { auto: true },
  ],
})
