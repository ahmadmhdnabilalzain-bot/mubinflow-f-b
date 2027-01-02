import { complianceApi, containersApi, energyApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { DemoVenue } from './venue.ts'

/**
 * Fills the pages of price shock, trays and pots, repair or replace and energy: a supplier who raised a price, pots
 * out with guests, a fryer that keeps breaking and last month's electricity bill. Meter readings are in office.ts,
 * because they are taken at their own hour.
 */
export async function showExtras(venue: DemoVenue, today: string): Promise<void> {
  await dearerSupplier(venue, today)
  await lendPots(venue, today)
  await breakFryer(venue, today)
  await venue.owner.call(energyApi.saveBill, {
    params: { id: newId() },
    body: {
      utility: 'electricity',
      from: addDays(today, -30),
      to: addDays(today, -1),
      unitsMilli: 14_200_000,
      costFils: 681_600,
    },
  })
}

/** Raises what weighs most in the dish that is nearest its cost target, so that it passes it. */
export async function dearerSupplier({ owner }: DemoVenue, today: string) {
  const stock = new Map((await owner.call(stockApi.list)).map((i) => [i.id, i]))
  const { targetCostBp } = await owner.call(stockApi.costing)
  const near = (await owner.call(stockApi.dishes))
    .filter((d) => d.costBp !== null && d.costBp <= targetCostBp && !d.incomplete)
    .sort((a, b) => (b.costBp ?? 0) - (a.costBp ?? 0))
  const sellers = await owner.call(purchasingApi.priceComparison)
  for (const dish of near) {
    const recipe = await owner.call(stockApi.recipe, { params: { kind: 'item', id: dish.menuItemId } })
    const [main] = recipe.lines
      .flatMap((line) => {
        const bought = stock.get(line.ingredientId)
        return bought?.kind === 'bought' && bought.unitCostMicro
          ? [{ ...bought, unitCostMicro: bought.unitCostMicro, worth: line.qty * bought.unitCostMicro }]
          : []
      })
      .sort((a, b) => b.worth - a.worth)
    const seller = sellers.find((s) => s.ingredientId === main?.id)?.offers[0]
    if (!main || !seller) continue
    await owner.call(purchasingApi.postBill, {
      body: {
        supplierId: seller.supplierId,
        number: 'PS-118',
        date: today,
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: main.name,
            ingredientId: main.id,
            // Ten thousand of its base unit at twice what it usually costs.
            qty: 10_000_000,
            netFils: Math.round(main.unitCostMicro * 2),
            vatFils: 0,
          },
        ],
      },
    })
    return
  }
}

async function lendPots({ owner }: DemoVenue, today: string) {
  const pot = newId()
  await owner.call(containersApi.save, {
    params: { id: pot },
    body: { name: 'Harees pot', nameAr: 'قدر هريس', depositFils: 15_000, owned: 6 },
  })
  await owner.call(containersApi.save, {
    params: { id: newId() },
    body: { name: 'Serving tray', nameAr: 'صينية تقديم', depositFils: 5_000, owned: 20 },
  })
  await owner.call(containersApi.lend, {
    params: { id: newId() },
    body: {
      containerId: pot,
      qty: 2,
      holderName: 'Umm Ahmed',
      holderPhone: '0500000101',
      dueOn: addDays(today, 2),
      deposit: { paymentId: newId(), method: 'card', amountFils: 30_000 },
    },
  })
  await owner.call(containersApi.lend, {
    params: { id: newId() },
    body: { containerId: pot, qty: 1, holderName: 'Abu Saeed', dueOn: addDays(today, -1) },
  })
}

async function breakFryer({ owner }: DemoVenue, today: string) {
  const fryer = (await owner.call(complianceApi.equipment)).find((e) => e.kind === 'fryer')
  if (!fryer) return
  await owner.call(complianceApi.saveEquipment, {
    params: { id: fryer.id },
    body: {
      kind: 'fryer',
      name: fryer.name,
      location: fryer.location,
      boughtOn: addDays(today, -9 * 365),
      newPriceFils: 850_000,
      lifeYears: 8,
    },
  })
  for (const [daysAgo, costFils, daysOut, note] of [
    [140, 120_000, 4, 'Thermostat replaced'],
    [25, 185_000, 6, 'Element burnt out'],
  ] as const) {
    await owner.call(complianceApi.addEquipmentEvent, {
      params: { id: fryer.id },
      body: { kind: 'repair', onDate: addDays(today, -daysAgo), costFils, daysOut, note },
    })
  }
}
