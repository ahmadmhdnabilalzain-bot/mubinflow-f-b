import { catalogApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { isDrinkOffer } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('drink offers', () => {
  it('are free drinks or several drinks for one price', () => {
    const offer = { buysAlcohol: false, getsAlcohol: true, percentOff: 10_000, amountOff: null }
    expect(isDrinkOffer(offer)).toBe(true)
    expect(isDrinkOffer({ ...offer, percentOff: 2_000 })).toBe(false)
    expect(isDrinkOffer({ ...offer, percentOff: 2_000, buysAlcohol: true })).toBe(true)
    expect(isDrinkOffer({ ...offer, getsAlcohol: false })).toBe(false)
  })

  for (const emirate of ['AUH', 'DXB'] as const) {
    it(`${emirate === 'AUH' ? 'cannot be saved' : 'may be saved'} in ${emirate}`, async () => {
      t.clock.set('2027-01-01T12:00:00+04:00')
      const company = await t.company({ emirate, alcoholLicensed: true })
      const seeded = await seedMenu(t, company)
      const mojito = seeded.items.mojito as string
      const save = (buyItemIds: string[], getItemIds: string[], percentOff: number) =>
        company.owner.call(catalogApi.savePromotion, {
          params: { id: newId() },
          body: {
            name: 'Ladies night',
            nameAr: null,
            kind: 'buy_get',
            buyItemIds,
            buyQty: 1,
            getItemIds,
            getQty: 1,
            percentOff,
            amountOff: null,
            code: null,
            maxPerOrder: null,
            maxPerDay: null,
            maxTotal: null,
            stackable: false,
            priority: 0,
            branchIds: null,
            channels: [],
            schedule: null,
          },
        })
      const twoForOne = () => save([mojito], [mojito], 10_000)
      const food = await save([seeded.items.margherita as string], [seeded.items.latte as string], 10_000)
      expect(food).toEqual({ ok: true })
      if (emirate === 'AUH') await expect(twoForOne()).rejects.toMatchObject({ code: 'alcohol_offer' })
      else expect(await twoForOne()).toEqual({ ok: true })
    })
  }
})

describe('Abu Dhabi: drinks given away through other doors', () => {
  for (const emirate of ['AUH', 'DXB'] as const) {
    it(`${emirate === 'AUH' ? 'sells no pack' : 'sells a pack'} of alcoholic drinks for one price in ${emirate}`, async () => {
      t.clock.set('2027-01-01T12:00:00+04:00')
      const company = await t.company({ emirate, alcoholLicensed: true })
      const seeded = await seedMenu(t, company)
      const sell = (item: string) =>
        company.owner.call(paymentsApi.sellValue, {
          body: {
            paymentId: newId(),
            kind: 'pass',
            method: 'card',
            amountFils: 20_000,
            uses: 5,
            menuItemIds: [item],
            label: 'Five for four',
          },
        })
      // Coffee passes are no concern of the rule.
      await sell(seeded.items.latte as string)
      const drinks = sell(seeded.items.mojito as string)
      if (emirate === 'AUH') await expect(drinks).rejects.toMatchObject({ code: 'alcohol_offer' })
      else await drinks
    })
  }
})
