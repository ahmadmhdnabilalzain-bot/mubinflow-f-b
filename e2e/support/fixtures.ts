import AxeBuilder from '@axe-core/playwright'
import type { BodyInput, Endpoint, QueryInput, ResponseOf, SignUpInput } from '@mubinflow/contracts'
import { identityApi } from '@mubinflow/contracts'
import { type APIRequestContext, test as base, expect, type Page } from '@playwright/test'

export { expect }

const unique = () => crypto.randomUUID().slice(0, 13)

/** Calls the API as whoever is signed in on the page. Use it to prepare data, not to replace clicking. */
export async function api<E extends Endpoint>(
  request: APIRequestContext,
  endpoint: E,
  options: {
    params?: Record<string, string>
    query?: QueryInput<E>
    body?: BodyInput<E>
    branchId?: string
    /** The internet address the request comes from, as a proxy in front of the server would report it. */
    from?: string
  } = {},
): Promise<ResponseOf<E>> {
  const path = endpoint.path.replace(/:(\w+)/g, (_, name: string) => options.params?.[name] ?? '')
  const response = await request.fetch(`/api${path}`, {
    method: endpoint.method,
    ...(options.query ? { params: options.query as Record<string, string> } : {}),
    ...(options.body === undefined ? {} : { data: options.body }),
    headers: {
      ...(options.branchId ? { 'x-branch-id': options.branchId } : {}),
      ...(options.from ? { 'x-forwarded-for': options.from } : {}),
    },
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
    // Every test is another customer. From one address, the whole suite would reach the limit on new companies.
    from: `10.${crypto.getRandomValues(new Uint8Array(3)).join('.')}`,
    body: {
      companyName: 'Palm Kitchen',
      ownerName: 'Huda',
      email,
      password,
      branch: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'], ...branch },
    },
  })
  const me = await api(page.request, identityApi.me)
  return { companyId: me.company.id, branchId: me.branches[0]?.id ?? '', email, password }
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
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

/** Fails a test when the page logs an error, which includes every missing text. */
export const test = base.extend<{ noConsoleErrors: undefined }>({
  noConsoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (message) => {
        // The browser logs every 4xx answer by itself. Those are checked by the tests, not here.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
          errors.push(message.text())
      })
      page.on('pageerror', (error) => errors.push(String(error)))
      await use(undefined)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})
