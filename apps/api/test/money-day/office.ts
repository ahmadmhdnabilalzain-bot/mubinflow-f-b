import {
  catalogApi,
  guestsApi,
  identityApi,
  ledgerApi,
  paymentsApi,
  peopleApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { Client, type TestApp, type TestCompany } from '../harness.ts'
import type { SeededMenu } from '../menu-fixture.ts'
import type { Random } from './random.ts'

/** What happens behind the till on the same days: stock bought and paid for, offers, plans, and the staff's wages. */

export const COUPON = 'TREAT'
const KILO = 1_000_000

export interface Office {
  supplierId: string
  planId: string
  planFils: number
  planUses: number
  /** Dearer and cheaper things the kitchen is made from. */
  ingredients: string[]
  /** A waiter who clocks in on the paired till, and so shares the tips. */
  waiter: { userId: string; pin: string; deviceToken?: string }
}

export async function furnishOffice(
  t: TestApp,
  company: TestCompany,
  menu: SeededMenu,
  rng: Random,
): Promise<Office> {
  const owner = company.owner
  const dough = rng.id()
  const beans = rng.id()
  for (const [id, name, item, grams] of [
    [dough, 'Pizza dough', menu.items.margherita, 250],
    [beans, 'Coffee beans', menu.items.latte, 18],
  ] as const) {
    await owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, category: 'dry', baseUnit: 'g' },
    })
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: item },
      body: { outputQty: 1_000, lines: [{ ingredientId: id, qty: grams * 1_000 }] },
    })
  }
  const supplierId = rng.id()
  await owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Gulf Foods', trn: '100123456700003' },
  })
  await owner.call(catalogApi.savePromotion, {
    params: { id: rng.id() },
    body: {
      name: 'A treat',
      nameAr: 'هدية',
      kind: 'coupon',
      buyItemIds: [],
      buyQty: 1,
      getItemIds: [],
      getQty: 1,
      percentOff: rng.pick([1_000, 2_500]),
      amountOff: null,
      code: COUPON,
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
  const planId = rng.id()
  const planFils = rng.pick([9_000, 14_990])
  const planUses = 10
  await owner.call(guestsApi.saveMealPlan, {
    params: { id: planId },
    body: {
      name: 'Lattes for a month',
      priceFils: planFils,
      uses: planUses,
      menuItemIds: [menu.items.latte],
    },
  })
  const pin = '7531'
  const { userId } = await t.person(company, 'waiter', { name: 'Sara', pin })
  const staffId = rng.id()
  await owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name: 'Sara',
      job: 'waiter',
      userId,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2026-01-01',
    },
  })
  await owner.call(peopleApi.addPay, {
    params: { id: staffId },
    body: { fromDate: '2026-01-01', basicFils: 300_000, housingFils: 100_000 },
  })
  await owner.call(peopleApi.savePayrollSettings, {
    body: { tipsThroughPayroll: true, shareBy: 'equal' },
  })
  return {
    supplierId,
    planId,
    planFils,
    planUses,
    ingredients: [dough, beans],
    waiter: { userId, pin },
  }
}

/** What was bought, by the notebook. */
export interface Bought {
  netFils: number
  vatFils: number
}

export function officeDay(rng: Random, office: Office, till: Client, cloud: Client, bought: Bought) {
  const bills: string[] = []
  let numbers = 0

  /** A delivery with its bill. */
  const supplierBill = async (
    date: string,
    ingredientId = rng.pick(office.ingredients),
    kilos = rng.between(1, 5),
  ) => {
    const netFils = rng.between(2_000, 40_000)
    const vatFils = Math.round(netFils * 0.05)
    const bill = await till.call(purchasingApi.postBill, {
      body: {
        supplierId: office.supplierId,
        number: `GF-${++numbers}`,
        date,
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'Delivery',
            ingredientId,
            qty: kilos * KILO,
            netFils,
            vatFils,
          },
        ],
      },
    })
    bills.push(bill.id)
    bought.netFils += netFils
    bought.vatFils += vatFils
  }

  /** The supplier agrees the price was too high: nothing goes back, part of the money does. */
  const priceCredit = async (date: string) => {
    if (bills.length === 0) return
    const bill = await till.call(purchasingApi.bill, { params: { id: rng.pick(bills) } })
    const line = bill.lines[0]
    if (!line) return
    const netFils = rng.between(100, Math.max(100, Math.floor(line.netFils / 3)))
    const vatFils = Math.round(netFils * 0.05)
    try {
      await till.call(purchasingApi.creditBill, {
        params: { id: bill.id },
        body: {
          number: `GF-CN-${++numbers}`,
          date,
          reason: 'Wrong price',
          lines: [{ billLineId: line.id, netFils, vatFils }],
        },
      })
    } catch (error) {
      if ((error as { code: string }).code !== 'credit_too_much') throw error
      return
    }
    bought.netFils -= netFils
    bought.vatFils -= vatFils
  }

  const paySupplier = async (date: string) => {
    const open = (await cloud.call(ledgerApi.openBills)).filter((b) => b.openFils > 0)
    if (open.length === 0) return
    const bill = rng.pick(open)
    const amountFils = rng.chance(0.5) ? bill.openFils : rng.between(1, bill.openFils)
    await cloud.call(ledgerApi.pay, {
      body: { date, method: 'bank', reference: 'TRF', bills: [{ billId: bill.id, amountFils }] },
    })
  }

  /** A month of coffee for a new regular, paid at the till. */
  const subscribe = async (method: 'cash' | 'card') => {
    const guest = await till.call(guestsApi.create, {
      body: { name: 'Regular', phones: [`05${rng.between(10_000_000, 99_999_999)}`] },
    })
    const { code } = await till.call(paymentsApi.subscribe, {
      body: { paymentId: rng.id(), planId: office.planId, guestId: guest.id, method },
    })
    return code
  }

  return { supplierBill, priceCredit, paySupplier, subscribe }
}

/**
 * The waiter clocks in or out on the till, on the server that runs the branch. The tablet is paired there the first
 * time, by the owner signed in on that server.
 */
export async function clock(
  t: TestApp,
  till: Client,
  company: TestCompany,
  waiter: Office['waiter'],
  kind: 'in' | 'out',
) {
  if (!waiter.deviceToken) {
    const { pairingCode } = await till.call(identityApi.createDevice, {
      body: { name: 'Clock tablet', kind: 'till' },
    })
    const paired = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
    waiter.deviceToken = paired.deviceToken
  }
  const login = await new Client(t.app, { deviceToken: waiter.deviceToken }).call(identityApi.pinLogin, {
    body: { userId: waiter.userId, pin: waiter.pin },
  })
  const who = new Client(t.app, { token: login.token, branchId: company.branchId })
  await who.call(peopleApi.clock, { body: { kind } })
}
