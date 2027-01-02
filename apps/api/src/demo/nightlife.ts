import { catalogApi, floorApi, nightlifeApi } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { DemoVenue } from './venue.ts'

const GUESTS = [
  { name: 'Layla Haddad', plusOnes: 3, arrived: 4 },
  { name: 'Omar Nasser', plusOnes: 1, arrived: 2 },
  { name: 'Sara Khalil', plusOnes: 5, arrived: 2 },
  { name: 'Yousef Amin', plusOnes: 0, arrived: 0 },
  { name: 'Mariam Saleh', plusOnes: 2, arrived: 0 },
]

/** A lounge night as it looks mid-evening: the list at the door, VIP tables, shisha, coats and a kept bottle. */
export async function holdTonight(venue: DemoVenue, now: Date): Promise<void> {
  // Only ever forwards: what an earlier step raised a moment later must still fall due.
  if (venue.clock.now() < now) venue.clock.moveTo(now)
  const owner = venue.owner
  // The closing hour of a new branch is before dawn, so the night of "now" is the business day of "now".
  const date = businessDay(now, 5)
  await owner.call(nightlifeApi.saveSettings, {
    body: { shishaSeats: 24, flavours: ['Mint', 'Double apple', 'Grape', 'Lemon mint'] },
  })
  const { id } = await owner.call(nightlifeApi.createEvent, {
    body: {
      date,
      name: 'Rooftop Evening',
      nameAr: 'أمسية السطح',
      doorsAt: '20:00',
      capacity: 90,
      entertainment: false,
      special: false,
      ticketed: false,
      coverFils: 0,
      creditFils: 0,
      feeFils: 150_000,
      promoFils: 60_000,
    },
  })
  await owner.call(nightlifeApi.publishEvent, { params: { id } })
  const { id: promoterId } = await owner.call(nightlifeApi.savePromoter, {
    body: { name: 'Rami', kind: 'promoter', perGuestFils: 2_000, spendBp: 500, active: true },
  })
  for (const guest of GUESTS) {
    const { id: entryId } = await owner.call(nightlifeApi.addEntry, {
      params: { id },
      body: { kind: 'guest', name: guest.name, plusOnes: guest.plusOnes, promoterId },
    })
    if (guest.arrived > 0) {
      await owner.call(nightlifeApi.admit, {
        params: { id },
        body: { admissionId: crypto.randomUUID(), entryId, people: guest.arrived },
      })
    }
  }
  await owner.call(nightlifeApi.refuse, { params: { id }, body: { people: 1, reason: 'dress_code' } })

  const tables = (await owner.call(floorApi.listTables)).slice(0, 4)
  await owner.call(nightlifeApi.saveTablePrices, {
    params: { id },
    body: {
      prices: tables.map((table, i) => ({
        tableId: table.id,
        minSpendFils: i === 0 ? 30_000 : 150_000,
        perPerson: i === 0,
      })),
    },
  })
  for (const [i, name] of ['Khalid', 'Noor'].entries()) {
    await owner.call(nightlifeApi.bookTable, {
      body: { eventId: id, tableId: tables[i + 1]?.id as string, name, covers: 6 - i * 2, promoterId },
    })
  }
  for (const session of [
    { label: 'Terrace 2', flavour: 'Mint', seats: 3 },
    { label: 'Terrace 5', flavour: 'Double apple', seats: 2 },
  ]) {
    await owner.call(nightlifeApi.startShisha, { body: { ...session, ageChecked: true } })
  }
  // A few tabs at the bar, each with a drink that needs no choices.
  const menu = await owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const drink = menu.items.find((i) => i.type === 'drink' && i.soldBy === 'portion' && i.groups.length === 0)
  for (const name of ['Sam', 'Hala']) {
    const tab = await owner.call(nightlifeApi.openTab, { body: { name } })
    if (!drink) continue
    await owner.call(nightlifeApi.addDrink, { params: { id: tab.id }, body: { menuItemId: drink.id } })
    await owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
  }
  await owner.call(nightlifeApi.takeCoat, { body: { items: 2, note: 'Black jacket' } })
  await owner.call(nightlifeApi.takeCoat, { body: { items: 1 } })
  await owner.call(nightlifeApi.found, { body: { description: 'Sunglasses', place: 'Terrace' } })
  await owner.call(nightlifeApi.storeBottle, {
    body: { guestName: 'Khalid', itemName: 'Rose syrup bottle', levelPct: 60, place: 'Bar shelf 2' },
  })
  await venue.deliver()
}
