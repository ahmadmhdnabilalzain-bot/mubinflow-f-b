import { type Channel, catalogApi, purchasingApi, type ReceiptInput, stockApi } from '@mubinflow/contracts'
import { addDays, daysBetween, newId } from '@mubinflow/core'
import { Client } from '../platform/local-client.ts'
import type { DemoDish } from './menu.ts'
import {
  BOXES,
  type DemoSupplier,
  INGREDIENTS,
  type Ingredient,
  OPTION_RECIPES,
  RECIPES,
  SUPPLIERS,
} from './pantry.ts'
import type { House, Moment } from './service.ts'
import { at } from './venue.ts'

/** How many of 1,000 guests have something of a course, and how many guests a day brings. */
const APPETITE: Record<DemoDish['course'], number> = {
  starter: 450,
  main: 900,
  dessert: 250,
  drink: 850,
  shisha: 60,
}
const GUESTS_A_DAY = 75
/** What the team eats every afternoon. */
const TEAM_MEAL = { dish: 'Chicken Biryani', portions: 5 }
const AWAY: Channel[] = ['takeaway', 'own_delivery']

const MILLI = 1_000
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

interface Truck {
  supplier: DemoSupplier
  orderId: string | null
  lines: { id: string | null; item: Ingredient; packs: number; aed: number }[]
}

/** The longest the kitchen waits for this supplier. */
function daysToNextTruck(item: Ingredient): number {
  const days = [...(SUPPLIERS.find((s) => s.key === item.supplier)?.days ?? [1])].sort((a, b) => a - b)
  const gaps = days.map((day, i) => (days[i + 1] ?? (days[0] ?? 0) + 7) - day)
  return Math.max(...gaps)
}

/** The store room: what the kitchen cooks with, who sells it, and what comes in, goes missing and is counted. */
export class StoreRoom {
  readonly #house: House
  readonly #ids = new Map<string, string>()
  readonly #suppliers = new Map<string, string>()
  readonly #today: string
  readonly #first: string
  /** Ordered and not delivered yet, by supplier. */
  readonly #coming = new Map<string, Truck>()
  #bills = 0

  private constructor(house: House, first: string, today: string) {
    this.#house = house
    this.#first = first
    this.#today = today
  }

  static async open(house: House, first: string, today: string): Promise<StoreRoom> {
    const room = new StoreRoom(house, first, today)
    await room.#fillShelves()
    await room.#writeRecipes()
    await room.#meetSuppliers()
    await room.#keepContainers([...room.#suppliers.values()][0] as string)
    await room.#dealWithSuppliers()
    return room
  }

  #id(name: string): string {
    const id = this.#ids.get(name)
    if (!id) throw new Error(`The demo pantry has no ${name}`)
    return id
  }

  #item(name: string): Ingredient {
    const item = INGREDIENTS.find((i) => i.name === name)
    if (!item) throw new Error(`The demo pantry has no ${name}`)
    return item
  }

  async #fillShelves(): Promise<void> {
    const { owner } = this.#house.venue
    for (const item of INGREDIENTS) {
      const id = newId()
      this.#ids.set(item.name, id)
      await owner.call(stockApi.saveIngredient, {
        params: { id },
        body: {
          name: item.name,
          nameAr: item.nameAr,
          category: item.category,
          baseUnit: item.unit,
          storage: item.storage ?? 'ambient',
          usableBp: (item.usable ?? 100) * 100,
          allergens: item.allergens ?? [],
          shelfLifeDays: item.keepsDays ?? null,
          packs: [{ name: item.pack[0], qty: item.pack[1] * MILLI }],
        },
      })
      // Enough to reach the next truck with two days to spare, and never less than half a pack.
      const level = Math.max(this.#dailyUse(item.name) * (daysToNextTruck(item) + 2), item.pack[1] / 2)
      await owner.call(stockApi.saveLevel, {
        params: { id },
        body: { reorderQty: Math.round(level) * MILLI },
      })
    }
  }

  /** What a normal day takes from the shelf, in grams, millilitres or pieces. */
  #dailyUse(name: string): number {
    const { dishes } = this.#house
    const used = dishes.reduce(
      (sum, dish) => {
        const all = dishes.filter((d) => d.course === dish.course).reduce((s, d) => s + d.weight, 0)
        const portions = (GUESTS_A_DAY * APPETITE[dish.course] * dish.weight) / all / 1_000
        return sum + portions * (RECIPES[dish.name]?.[name] ?? 0)
      },
      TEAM_MEAL.portions * (RECIPES[TEAM_MEAL.dish]?.[name] ?? 0),
    )
    const usable = INGREDIENTS.find((i) => i.name === name)?.usable ?? 100
    return (used * 100) / usable
  }

  async #writeRecipes(): Promise<void> {
    const { venue, dishes } = this.#house
    const { owner } = venue
    const line = (name: string, qty: number, channels: Channel[] = []) => ({
      ingredientId: this.#id(name),
      qty: qty * MILLI,
      channels,
    })
    for (const dish of dishes) {
      const parts = Object.entries(RECIPES[dish.name] ?? {}).map(([name, qty]) => line(name, qty))
      if (dish.course !== 'drink' && dish.course !== 'shisha') parts.push(line(BOXES, 1, AWAY))
      await owner.call(stockApi.saveRecipe, {
        params: { kind: 'item', id: dish.id },
        body: { outputQty: MILLI, lines: parts },
      })
    }
    for (const group of await owner.call(catalogApi.listGroups)) {
      for (const option of group.options) {
        const recipe = OPTION_RECIPES[option.name]
        if (!recipe) continue
        const lines = Object.entries(recipe.add).map(([name, qty]) => line(name, qty))
        await owner.call(stockApi.saveRecipe, {
          params: { kind: 'option', id: option.id },
          body: {
            outputQty: MILLI,
            lines: recipe.without
              ? [...lines, { ingredientId: this.#id(recipe.without), qty: 0, mode: 'remove' }]
              : lines,
          },
        })
      }
    }
  }

  /** Gas bottles and crates that go back: a few are here, with no deposit on a bill. */
  async #keepContainers(supplierId: string): Promise<void> {
    const { owner } = this.#house.venue
    for (const [name, nameAr, kind, qty] of [
      ['Gas bottle 25 kg', 'أسطوانة غاز 25 كجم', 'gas', 2],
      ['Delivery crate', 'صندوق التوريد', 'crate', 6],
    ] as const) {
      const returnableId = newId()
      await owner.call(purchasingApi.saveReturnable, {
        params: { id: returnableId },
        body: { supplierId, name, nameAr, kind, depositFils: 0, returnDays: 30 },
      })
      await owner.call(purchasingApi.receiveReturnables, { body: { moveId: newId(), returnableId, qty } })
    }
  }

  /** A rebate, a stand-in for when something runs out, and a supplier who answers from their own page. */
  async #dealWithSuppliers(): Promise<void> {
    const { owner, app } = this.#house.venue
    const supplierId = this.#suppliers.get('dairy') ?? ([...this.#suppliers.values()][0] as string)
    await owner.call(purchasingApi.addRebate, {
      body: { supplierId, rateBp: 300, fromDate: this.#first, note: 'Paid as a credit note each quarter' },
    })
    // Written down, not in use: somebody starts it when the butter runs out.
    await owner.call(stockApi.saveSubstitute, {
      params: { id: newId() },
      body: { ingredientId: this.#id('Olive oil'), substituteId: this.#id('Cream'), ratioBp: 10_000 },
    })
    const { url } = await owner.call(purchasingApi.makeSupplierLink, { params: { id: supplierId } })
    const item = INGREDIENTS.find((i) => i.name === 'Butter') as Ingredient
    const [packName, holds, aed] = item.pack
    await new Client(app).call(purchasingApi.portalPrices, {
      params: { token: url.split('/supplier/')[1] ?? '' },
      body: {
        lines: [
          {
            ingredientId: this.#id(item.name),
            packName,
            packQty: holds * MILLI,
            priceFils: aed * 100 + 150,
          },
        ],
        note: 'From next month',
      },
    })
  }

  async #meetSuppliers(): Promise<void> {
    const { owner } = this.#house.venue
    for (const [i, { key, ...supplier }] of SUPPLIERS.entries()) {
      const id = newId()
      this.#suppliers.set(key, id)
      await owner.call(purchasingApi.saveSupplier, {
        params: { id },
        body: {
          name: supplier.name,
          nameAr: supplier.nameAr,
          trn: supplier.trn,
          contactName: supplier.contactName,
          phone: `0455000${10 + i}`,
          termsDays: supplier.termsDays,
          deliveryDays: supplier.days,
          leadDays: 1,
          licenceNo: `${700_100 + i * 37}`,
          // One has to send its new licence soon.
          licenceExpiresOn: addDays(this.#today, i === 3 ? 19 : 120 + i * 45),
        },
      })
      for (const item of INGREDIENTS.filter((each) => each.supplier === key)) {
        const [packName, holds, aed] = item.pack
        await owner.call(purchasingApi.savePrice, {
          params: { id },
          body: {
            ingredientId: this.#id(item.name),
            packName,
            packQty: holds * MILLI,
            priceFils: aed * 100,
          },
        })
      }
    }
  }

  /** Prices move a little with every delivery, and chicken has become a good deal dearer. */
  #price(item: Ingredient, day: string): number {
    const { dice } = this.#house.venue
    const [, , aed] = item.pack
    const rise = item.name === 'Chicken thigh' && daysBetween(day, this.#today) < 16 ? 1.17 : 1
    return Math.round(aed * rise * (0.98 + dice.next() * 0.05) * 4) / 4
  }

  #manager() {
    return this.#house.crew.signIn(this.#house.crew.pick('manager'))
  }

  plan(day: string): Moment[] {
    const { venue } = this.#house
    const { dice } = venue
    const story: Moment[] = []
    if (day === this.#first) {
      story.push({ when: at(day, '08:10'), happens: () => this.#stockUp(day) })
    }
    for (const supplier of SUPPLIERS) {
      if (supplier.days.includes(weekday(day))) {
        const when = at(day, `8:${dice.between(20, 55)}`)
        story.push({ when, happens: () => this.#takeIn(supplier, day) })
      }
    }
    story.push(
      { when: at(day, '11:40'), happens: () => this.#order(day) },
      { when: at(day, '16:30'), happens: () => this.#feedTheTeam() },
    )
    if (dice.chance(0.6)) story.push({ when: at(day, '22:45'), happens: () => this.#throwAway() })
    // Every second Sunday after closing, and always the last one before today.
    if (weekday(day) === 0 && Math.floor(daysBetween(day, this.#today) / 7) % 2 === 0) {
      story.push({ when: at(day, '26:10'), happens: () => this.#count() })
    }
    return story
  }

  /** The first morning: a week of everything. */
  async #stockUp(day: string): Promise<void> {
    for (const supplier of SUPPLIERS) {
      const lines = INGREDIENTS.filter((i) => i.supplier === supplier.key).map((item) => {
        const packs = Math.max(1, Math.ceil((this.#dailyUse(item.name) * 7) / item.pack[1]))
        return { id: null, item, packs, aed: item.pack[2] }
      })
      await this.#receive({ supplier, orderId: null, lines }, day)
    }
  }

  /** The manager orders the day before the truck comes, so that everything running low by then is on it. */
  async #order(day: string): Promise<void> {
    const manager = await this.#manager()
    for (const suggestion of await manager.call(purchasingApi.suggestions)) {
      const supplier = SUPPLIERS.find((s) => this.#suppliers.get(s.key) === suggestion.supplier?.id)
      if (!supplier?.days.includes(weekday(addDays(day, 1)))) continue
      const order = await manager.call(purchasingApi.createOrder, {
        body: {
          supplierId: suggestion.supplier?.id ?? '',
          lines: suggestion.lines.map(({ ingredientId, packName, packQty, packs, priceFils }) => ({
            ingredientId,
            packName,
            packQty,
            packs,
            priceFils,
          })),
        },
      })
      await manager.call(purchasingApi.moveOrder, { params: { id: order.id }, body: { action: 'sent' } })
      this.#coming.set(supplier.key, {
        supplier,
        orderId: order.id,
        lines: order.lines.map((l) => ({
          id: l.id,
          item: this.#item(l.ingredientName),
          packs: l.packs / MILLI,
          aed: l.priceFils / 100,
        })),
      })
    }
  }

  async #takeIn(supplier: DemoSupplier, day: string): Promise<void> {
    const truck = this.#coming.get(supplier.key)
    if (!truck) return
    this.#coming.delete(supplier.key)
    await this.#receive(truck, day)
  }

  async #receive({ supplier, orderId, lines }: Truck, day: string): Promise<void> {
    const { venue, crew } = this.#house
    const { dice } = venue
    const supplierId = this.#suppliers.get(supplier.key) ?? ''
    const chef = await crew.signIn(crew.pick('kitchen'))
    const body: ReceiptInput = {
      supplierId,
      orderId,
      reference: `DN-${dice.between(10_000, 99_999)}`,
      lines: lines.map(({ id, item, packs, aed }) => {
        // Now and then a box was out of the cold too long and goes straight back.
        const warm = item.storage === 'chilled' && dice.chance(0.01)
        return {
          ingredientId: this.#id(item.name),
          orderLineId: id,
          packName: item.pack[0],
          packQty: item.pack[1] * MILLI,
          packs: warm ? 0 : packs * MILLI,
          priceFils: aed * 100,
          ...(item.keepsDays
            ? {
                batchCode: `${supplier.key.toUpperCase().slice(0, 2)}${day.slice(5).replace('-', '')}`,
                expiresOn: addDays(day, item.keepsDays),
              }
            : {}),
          ...(item.storage
            ? {
                temperatureTenthC: item.storage === 'frozen' ? -dice.between(182, 210) : dice.between(18, 44),
              }
            : {}),
          ...(warm
            ? { refusedPacks: packs * MILLI, refuseReason: 'Arrived too warm', temperatureTenthC: 91 }
            : {}),
        }
      }),
    }
    if (body.lines.some((l) => l.refusedPacks)) body.note = 'Too warm, sent back with the driver'
    const { id } = await chef.call(purchasingApi.receive, { body })
    const receipt = (await (await this.#manager()).call(purchasingApi.receipts)).find((r) => r.id === id)
    await this.#bill(supplierId, supplier, day, receipt?.lines ?? [])
  }

  /** The bill comes with the goods, at the price of the day. */
  async #bill(
    supplierId: string,
    supplier: DemoSupplier,
    day: string,
    goods: { id: string; ingredientId: string; ingredientName: string; packQty: number; packs: number }[],
  ): Promise<void> {
    const lines = goods.flatMap((l) => {
      if (l.packs === 0) return []
      const item = this.#item(l.ingredientName)
      const netFils = Math.round((this.#price(item, day) * 100 * l.packs) / MILLI)
      return [
        {
          account: 'stock' as const,
          description: l.ingredientName,
          ingredientId: l.ingredientId,
          qty: Math.round((l.packQty * l.packs) / MILLI),
          netFils,
          vatFils: Math.round(netFils / 20),
          receiptLineId: l.id,
        },
      ]
    })
    if (lines.length === 0) return
    this.#bills += 1
    const manager = await this.#manager()
    const bill = await manager.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: `${supplier.key.toUpperCase().slice(0, 2)}-${4_200 + this.#bills}`,
        date: day,
        lines,
      },
    })
    // One crate of the twentieth delivery was spoiled inside. The supplier gives a part of the money back.
    if (this.#bills !== 20) return
    const [first] = (await manager.call(purchasingApi.bill, { params: { id: bill.id } })).lines
    if (!first?.qty) return
    await manager.call(purchasingApi.creditBill, {
      params: { id: bill.id },
      body: {
        number: 'CN-118',
        date: day,
        reason: 'Spoiled inside the box',
        lines: [
          {
            billLineId: first.id,
            netFils: Math.round(first.netFils / 4),
            vatFils: Math.round(first.vatFils / 4),
            returnedQty: Math.round(first.qty / 4),
          },
        ],
      },
    })
  }

  async #feedTheTeam(): Promise<void> {
    const { crew, dishes } = this.#house
    const meal = dishes.find((d) => d.name === TEAM_MEAL.dish)
    if (!meal) return
    const chef = await crew.signIn(crew.pick('kitchen'))
    await chef.call(stockApi.recordUsage, {
      body: { kind: 'staff_meal', menuItemId: meal.id, qty: TEAM_MEAL.portions * MILLI },
    })
  }

  async #throwAway(): Promise<void> {
    const { venue, crew, dishes } = this.#house
    const { dice } = venue
    const chef = await crew.signIn(crew.pick('kitchen'))
    if (dice.chance(0.4)) {
      const dish = dice.pick(dishes.filter((d) => d.course === 'main'))
      await chef.call(stockApi.recordUsage, {
        body: { kind: 'waste', menuItemId: dish.id, qty: MILLI, reason: 'kitchen_mistake' },
      })
      return
    }
    const item = dice.pick(INGREDIENTS.filter((i) => (i.keepsDays ?? 99) < 8))
    await chef.call(stockApi.recordUsage, {
      body: {
        kind: 'waste',
        ingredientId: this.#id(item.name),
        qty: Math.max(1, Math.round(this.#dailyUse(item.name) * dice.between(5, 20) * 0.01)) * MILLI,
        reason: dice.pick(['expired', 'spoiled', 'dropped'] as const),
      },
    })
  }

  /** The chef counts, the manager looks at what is missing and agrees. Steaks go missing more than they should. */
  async #count(): Promise<void> {
    const { venue, crew } = this.#house
    const { dice } = venue
    const chef = await crew.signIn(crew.pick('kitchen'))
    const { id } = await chef.call(stockApi.startCount, { body: { kind: 'full' } })
    const params = { id }
    const onHand = new Map((await chef.call(stockApi.list)).map((s) => [s.id, s]))
    const { lines } = await chef.call(stockApi.countSheet, { params })
    for (const line of lines) {
      const expected = Math.max(0, onHand.get(line.ingredientId)?.onHandQty ?? 0)
      const missing = line.name === 'Ribeye' ? 0.07 : dice.chance(0.3) ? dice.next() * 0.02 : 0
      const qty = Math.round((expected * (1 - missing)) / MILLI) * MILLI
      const { ingredientId, placeId } = line
      await chef.call(stockApi.countLine, { params, body: { ingredientId, placeId, qty } })
    }
    await chef.call(stockApi.submitCount, { params })
    await (await this.#manager()).call(stockApi.closeCount, { params, body: { action: 'approve' } })
  }
}
