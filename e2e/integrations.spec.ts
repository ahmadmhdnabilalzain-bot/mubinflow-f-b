import { integrationsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'

const PHONE = { width: 390, height: 844 }

test('an owner gives the website a key, adds a webhook and stops the key', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Integrations')
  await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()

  await page.getByLabel('What it is for').fill('Our website')
  await page.getByLabel('Read the menu').click()
  await page.getByRole('button', { name: 'Make a key' }).click()
  const key = (await page.locator('code', { hasText: /^mfk_live_[\w-]{40,}$/ }).innerText()).trim()
  const answer = await page.request.get('/api/v1/menu', { headers: { authorization: `Bearer ${key}` } })
  expect(answer.status()).toBe(200)
  await page.getByRole('button', { name: 'I have copied it' }).click()
  await expect(page.getByText(key)).toHaveCount(0)

  // The same key connects an assistant at the address shown, and gives it only what the key may read.
  const address = (await page.locator('code', { hasText: /\/api\/mcp$/ }).innerText()).trim()
  const listed = await page.request.post(address, {
    headers: { authorization: `Bearer ${key}` },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  const tools = (await listed.json()).result.tools.map((tool: { name: string }) => tool.name)
  expect(tools).toEqual(['key', 'menu'])

  await page.getByLabel('Address to tell').fill('https://example.com/hooks')
  await page.getByLabel('An invoice is issued').click()
  await page.getByRole('button', { name: 'Add address' }).click()
  await expect(page.getByText('https://example.com/hooks')).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('button', { name: 'Stop key' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Stop key' }).click()
  await expect(page.getByText('Stopped', { exact: true })).toBeVisible()
  const after = await page.request.get('/api/v1/menu', { headers: { authorization: `Bearer ${key}` } })
  expect(after.status()).toBe(401)
})

test('integrations are accessible and fit a phone, in both languages', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, integrationsApi.createKey, {
    body: { name: 'Our website', branchId, scopes: ['menu.read', 'orders.write'], expiresAt: null },
  })
  await page.setViewportSize(PHONE)
  await page.goto('/settings/integrations')
  await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'الربط مع البرامج' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'مساعد الذكاء الاصطناعي الخاص بكم' })).toBeVisible()
  await expectGoodPage(page)
})
