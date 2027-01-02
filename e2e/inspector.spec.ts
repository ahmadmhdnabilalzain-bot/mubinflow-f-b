/**
 * An inspector walks in and asks. On a phone, in English and Arabic, in three emirates: everything that can be asked at
 * the counter is in inspection mode, one tap on its topic away, and the taps and seconds to each are written down.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { complianceApi, type Emirate, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const PHONE = { width: 390, height: 844 }
const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)

async function venue(page: Page, emirate: Emirate) {
  const alcoholLicensed = emirate !== 'SHJ'
  const company = await signUp(page, { emirate, alcoholLicensed })
  const { menu } = await stockVenue(company)
  const { branchId } = company
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, complianceApi.saveEquipment, {
    branchId,
    params: { id: newId() },
    body: { kind: 'fridge', name: 'Walk-in' },
  })
  for (const kind of ['pest', 'grease_trap', 'water_tank'] as const) {
    await api(page.request, complianceApi.addContractorVisit, {
      branchId,
      body: { kind, contractor: `SafeHome ${kind}`, visitedOn: today() },
    })
  }
  await api(page.request, complianceApi.addIllness, {
    branchId,
    body: { person: 'Ravi', symptoms: 'Fever', reportedOn: today(), action: 'excluded' },
  })
  await api(page.request, complianceApi.startHaccp, { branchId, body: { language: 'en' } })
  await api(page.request, complianceApi.addVisit, {
    branchId,
    body: { visitedOn: today(), authority: 'Municipality', result: 'passed', grade: 'A' },
  })
  await api(page.request, paymentsApi.openShift, { branchId, body: { drawer: 'Till', floatFils: 0 } })
  const order = await api(page.request, orderingApi.openOrder, { branchId, body: { channel: 'counter' } })
  const full = await api(page.request, orderingApi.addLines, {
    branchId,
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  const check = full.checks[0]
  await api(page.request, paymentsApi.pay, {
    branchId,
    params: { id: check?.id ?? '' },
    body: { paymentId: newId(), method: 'cash', amountFils: check?.totals.totalFils ?? 0 },
  })
  return { alcoholLicensed }
}

/** What an inspector asks for (docs/research/02), and the topic that answers it. */
const ASKS = (licensed: boolean) =>
  [
    ['licences and permits', 'licences'],
    ['staff health cards and training', 'staff'],
    ['fridge temperatures', 'temperatures'],
    ['cleaning and other checks', 'checks'],
    ['pest control, grease trap, water tank', 'firms'],
    ['illness of food handlers', 'illness'],
    ['food safety (HACCP) plan', 'haccp'],
    ['allergens and calories', 'dishes'],
    ['deliveries and suppliers', 'suppliers'],
    ['approved suppliers', 'approved_suppliers'],
    ['ID checks', 'alcohol'],
    ...(licensed ? [['alcohol bought and in stock', 'drink_stock']] : []),
    ['tax invoices', 'invoices'],
    ['earlier inspections', 'visits'],
  ] as [string, string][]

for (const emirate of ['DXB', 'AUH', 'SHJ'] as const) {
  for (const lang of ['en', 'ar'] as const) {
    test(`an inspector in ${emirate} is shown everything on a phone (${lang})`, async ({ page }) => {
      test.setTimeout(120_000)
      const { alcoholLicensed } = await venue(page, emirate)
      if (lang === 'ar') await useArabic(page)
      await page.setViewportSize(PHONE)
      await page.goto('/')
      const word = (en: string, ar: string) => (lang === 'en' ? en : ar)
      const started = Date.now()
      // Menu, the group, the page, inspection mode: four taps from wherever the person is.
      await page.getByRole('button', { name: word('Menu', 'القائمة'), exact: true }).click()
      await page.getByRole('button', { name: word('Licences and safety', 'التراخيص والسلامة') }).click()
      await page.getByRole('link', { name: word('Inspections', 'التفتيش'), exact: true }).click()
      await page.getByRole('button', { name: word('Start inspection mode', 'بدء وضع التفتيش') }).click()
      const mode = page.getByTestId('inspection-mode')
      await expect(mode.locator('#visits')).toBeVisible()
      const opened = (Date.now() - started) / 1000
      const rows = [`| opening inspection mode | 4 | ${opened.toFixed(1)} |`]
      for (const [ask, topic] of ASKS(alcoholLicensed)) {
        const from = Date.now()
        await mode.locator(`nav a[href="#${topic}"]`).click()
        const section = mode.locator(`#${topic}`)
        await expect(section).toBeInViewport()
        // Something is there to show, not only a heading.
        if (
          ![
            'staff',
            'temperatures',
            'checks',
            'alcohol',
            'suppliers',
            'approved_suppliers',
            'drink_stock',
          ].includes(topic)
        )
          await expect(section.getByRole('row').nth(1)).toBeVisible()
        rows.push(`| ${ask} | 1 | ${((Date.now() - from) / 1000).toFixed(1)} |`)
      }
      expect(opened).toBeLessThan(30)
      await expectGoodPage(page)
      mkdirSync('.data/inspector', { recursive: true })
      writeFileSync(`.data/inspector/${emirate}-${lang}.md`, rows.join('\n'))
      await page.screenshot({ path: `.data/shots/inspector-${emirate}-${lang}.png` })
    })
  }
}
