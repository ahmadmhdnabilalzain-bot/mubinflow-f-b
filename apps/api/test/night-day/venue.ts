import {
  complianceApi,
  floorApi,
  nightlifeApi,
  paymentsApi,
  stockApi,
  ticketsApi,
} from '@mubinflow/contracts'
import type { TestApp } from '../harness.ts'
import type { Random } from '../money-day/random.ts'
import { eventBody, seedNightMenu, setUpNights } from '../night-fixture.ts'
import { giveTrn, useTestGateway } from '../payments-fixture.ts'

/** A club with everything a night can be made of, its figures different for every seed. */
export async function openClub(t: TestApp, rng: Random) {
  t.clock.set('2027-01-01T06:00:00Z')
  const company = await t.company({ venueTypes: ['nightclub'], alcoholLicensed: true })
  const menu = await seedNightMenu(t, company)
  const { owner } = company
  await giveTrn(company)
  await useTestGateway(company)

  // One bottle on the shelf count for each one served.
  const bottleStock = rng.id()
  await owner.call(stockApi.saveIngredient, {
    params: { id: bottleStock },
    body: { name: 'House bottle', category: 'dry', baseUnit: 'pc' },
  })
  await owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.bottle },
    body: { outputQty: 1_000, lines: [{ ingredientId: bottleStock, qty: 1_000 }] },
  })

  const compLimitFils = rng.pick([10_000, 50_000, 200_000])
  const licensedInside = rng.pick([0, 40, 80])
  await setUpNights(company, menu.items, {
    compLimitFils,
    licensedInside,
    packageItemIds: [menu.items.bottle],
    tokenLimit: 20,
    tokenMaxFils: 10_000,
  })
  const till = (await owner.call(paymentsApi.till)).settings
  await owner.call(paymentsApi.saveTillSettings, {
    body: { ...till, coinFils: rng.pick([1, 25, 50, 100]) },
  })

  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Floor', count: 8, seats: 8 }] } })
  const tables = (await owner.call(floorApi.listTables)).map((x) => x.id)

  const promoters: Promoter[] = []
  for (const name of ['Nadia', 'Omar']) {
    const terms = { perGuestFils: rng.pick([0, 500, 2_000]), spendBp: rng.pick([0, 500, 1_000]) }
    const { id } = await owner.call(nightlifeApi.savePromoter, {
      body: { name, kind: 'promoter', active: true, ...terms },
    })
    promoters.push({ id, name, ...terms })
  }

  const event = eventBody({
    ticketed: true,
    capacity: 120,
    coverFils: rng.pick([5_000, 10_000, 15_000]),
    creditFils: rng.pick([0, 3_000, 5_000]),
  })
  const { id: eventId } = await owner.call(nightlifeApi.createEvent, { body: event })
  await owner.call(complianceApi.saveAnswers, { body: { answers: { events: true } } })
  const permit = await owner.call(complianceApi.addItem, {
    body: { ruleKey: 'ticketing_permit', holderName: event.name },
  })
  await owner.call(complianceApi.addRecord, { params: { id: permit.id }, body: { expiresOn: '2027-01-01' } })
  await owner.call(nightlifeApi.publishEvent, { params: { id: eventId } })
  const tierId = rng.id()
  const tierFils = rng.pick([5_000, 12_000])
  await owner.call(ticketsApi.saveSale, {
    params: { id: eventId },
    body: {
      online: true,
      tiers: [{ id: tierId, name: 'Entry', nameAr: 'دخول', priceFils: tierFils, places: 60 }],
    },
  })

  // Three tables have a minimum: by the table or by the head.
  const minimums = tables.slice(0, 3).map((tableId) => ({
    tableId,
    minSpendFils: rng.pick([30_000, 90_000, 200_000]),
    perPerson: false,
  }))
  const perHead = minimums[2]
  if (perHead) Object.assign(perHead, { perPerson: true, minSpendFils: rng.pick([10_000, 25_000]) })
  await owner.call(nightlifeApi.saveTablePrices, { params: { id: eventId }, body: { prices: minimums } })

  return {
    company,
    menu,
    eventId,
    event,
    tierId,
    tierFils,
    tables,
    minimums,
    promoters,
    bottleStock,
    compLimitFils,
    allowedInside: licensedInside > 0 ? Math.min(licensedInside, event.capacity) : event.capacity,
  }
}

export interface Promoter {
  id: string
  name: string
  perGuestFils: number
  spendBp: number
}
export type Club = Awaited<ReturnType<typeof openClub>>
