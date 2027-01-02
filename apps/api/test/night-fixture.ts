import { complianceApi, nightlifeApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import type { Client, TestApp, TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** A menu for a night venue: the test menu, plus a bottle and the two open-price dishes nights are charged as. */
export async function seedNightMenu(t: TestApp, company: TestCompany) {
  const menu = await seedMenu(t, company)
  const extra = await t.as(company, async (ctx) => {
    const { companyId } = ctx
    const item = async (
      name: string,
      nameAr: string,
      priceFils: number,
      more: { soldBy?: 'open'; type?: 'alcohol' | 'service' | 'shisha'; prepArea?: 'none' | 'bar' },
    ) => {
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.item')
        .values({
          id,
          companyId,
          brandId: menu.brandId,
          name,
          nameAr,
          priceFils,
          allergensConfirmed: true,
          ...more,
        })
        .execute()
      await ctx.tx
        .insertInto('catalog.sectionItem')
        .values({ id: ctx.newId(), companyId, sectionId: menu.sectionId, itemId: id, position: 20 })
        .execute()
      return id
    }
    return {
      shisha: await item('Mint pipe', 'شيشة نعناع', 8_000, { type: 'shisha', prepArea: 'bar' }),
      bottle: await item('Bottle of house', 'زجاجة المكان', 80_000, { type: 'alcohol', prepArea: 'bar' }),
      entry: await item('Entry', 'رسم الدخول', 0, { soldBy: 'open', type: 'service', prepArea: 'none' }),
      shortfall: await item('Minimum spend top-up', 'استكمال الحد الأدنى', 0, {
        soldBy: 'open',
        type: 'service',
        prepArea: 'none',
      }),
    }
  })
  return { ...menu, items: { ...menu.items, ...extra } }
}

/** The owner chooses what entry charges and shortfalls are sold as. */
export async function setUpNights(
  company: TestCompany,
  items: { entry: string; shortfall: string },
  more: Record<string, unknown> = {},
) {
  await company.owner.call(nightlifeApi.saveSettings, {
    body: { entryItemId: items.entry, shortfallItemId: items.shortfall, ...more },
  })
}

/** Holds the papers a night with a DJ needs: trade licence, entertainment permit and, for a special night, its own. */
export async function givePermits(company: TestCompany, date: string, eventName?: string) {
  const owner = company.owner
  await owner.call(complianceApi.saveAnswers, { body: { answers: { entertainment: true, events: true } } })
  const give = (id: string) =>
    owner.call(complianceApi.addRecord, { params: { id }, body: { expiresOn: date } })
  const { items } = await owner.call(complianceApi.overview)
  for (const key of ['trade_licence_dxb', 'entertainment_dxb']) {
    const item = items.find((i) => i.ruleKey === key)
    if (!item) throw new Error(`no ${key}`)
    await give(item.id)
  }
  if (eventName) {
    const added = await owner.call(complianceApi.addItem, {
      body: { ruleKey: 'event_permit_dxb', holderName: eventName },
    })
    await give(added.id)
  }
}

export const eventBody = (more: Record<string, unknown> = {}) => ({
  date: '2027-01-01',
  name: 'Friday Night',
  doorsAt: '21:00',
  capacity: 100,
  entertainment: false,
  special: false,
  ticketed: false,
  coverFils: 10_000,
  creditFils: 6_000,
  feeFils: 200_000,
  promoFils: 50_000,
  ...more,
})

/** Pays all that is open on a bill by card. */
export async function payByCard(who: Client, orderId: string, checkId: string) {
  const order = await who.call(orderingApi.order, { params: { id: orderId } })
  const check = order.checks.find((c) => c.id === checkId)
  if (!check) throw new Error('no check')
  const paymentId = crypto.randomUUID()
  await who.call(paymentsApi.startCard, {
    params: { id: checkId },
    body: { paymentId, amountFils: check.openFils, tipFils: 0 },
  })
  await who.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
}
