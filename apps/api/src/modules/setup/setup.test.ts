import {
  catalogApi,
  guestsApi,
  type ImportInput,
  identityApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  peopleApi,
  purchasingApi,
  setupApi,
  stockApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { books, giveTrn } from '../../../test/payments-fixture.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

type Rows = Record<string, string>[]
const bring = (company: TestCompany, kind: ImportInput['kind'], rows: Rows, apply = true) =>
  company.owner.call(setupApi.runImport, { body: { kind, rows, apply, fileName: `${kind}.csv` } })
const undo = (company: TestCompany, runId: string | null) =>
  company.owner.call(setupApi.undoImport, { params: { id: runId as string } })
const step = (status: { steps: { key: string; state: string; count: number | null }[] }, key: string) =>
  status.steps.find((s) => s.key === key)

/** One paid bill of one dish, the way ordering hands it to tax. */
async function sell(
  ctx: Parameters<typeof issueInvoice>[0],
  branchId: string,
  name: string,
  nameAr: string,
  count: number,
  fils: number,
  method: 'cash' | 'card',
) {
  await issueInvoice(ctx, {
    checkId: ctx.newId(),
    orderId: null,
    orderNumber: null,
    channel: 'waiter',
    guestId: null,
    staffId: null,
    tableName: null,
    covers: 1,
    buyer: null,
    feeProfile: await feeProfile(ctx.inBranch(branchId), { channel: 'waiter' }),
    lines: [
      {
        lineId: ctx.newId(),
        menuItemId: null,
        name,
        nameAr,
        type: 'food',
        qty: count * 1000,
        soldBy: 'portion',
        unitPriceFils: fils,
        options: [],
        grossFils: fils * count,
        discountFils: 0,
        amountFils: fils * count,
        vatCategory: 'S',
        chargeable: true,
      },
    ],
    payments: [{ paymentId: ctx.newId(), method, amountFils: fils * count, tipFils: 0 }],
  })
}

const FLOUR = { name: 'Flour', unit: 'kg', openingQty: '10', openingPrice: '4', reorderLevel: '2' }

describe('the guide', () => {
  it('says what is missing, takes a sample menu as a whole and goes live', async () => {
    const company = await t.company({ venueTypes: ['cafe'] })
    const owner = company.owner
    const first = await owner.call(setupApi.status)
    expect(first.missing).toEqual(['charges', 'menu'])
    await expect(owner.call(setupApi.goLive)).rejects.toMatchObject({ code: 'not_ready' })

    const taken = await owner.call(setupApi.takeSample)
    expect(taken.sample).toMatchObject({ published: false, type: 'cafe' })
    const again = await owner.call(setupApi.takeSample)
    expect(again.sample?.runId).toBe(taken.sample?.runId)
    expect((await owner.call(catalogApi.listItems)).length).toBe(taken.sample?.items)

    const live = await owner.call(setupApi.publishSample)
    expect(live.sample?.published).toBe(true)
    expect(step(live, 'menu')).toMatchObject({ state: 'done', count: taken.sample?.items })
    await owner.call(setupApi.markStep, { params: { key: 'charges' }, body: { mark: 'done' } })
    const skipped = await owner.call(setupApi.markStep, {
      params: { key: 'stock' },
      body: { mark: 'skipped' },
    })
    expect(step(skipped, 'stock')?.state).toBe('skipped')
    await owner.call(orderingApi.startPractice, { body: {} })
    await expect(owner.call(setupApi.goLive)).rejects.toMatchObject({ code: 'still_practising' })
    await owner.call(orderingApi.stopPractice, { body: {} })
    const done = await owner.call(setupApi.goLive)
    expect(done.liveAt).not.toBeNull()
    expect((await owner.call(identityApi.me)).company.setupCompletedAt).not.toBeNull()
  })

  it('throws the sample menu away as a whole', async () => {
    const company = await t.company()
    const taken = await company.owner.call(setupApi.takeSample)
    const result = await undo(company, taken.sample?.runId ?? null)
    expect(result).toMatchObject({ removed: taken.sample?.items, kept: [] })
    expect((await company.owner.call(setupApi.status)).sample).toBeNull()
    const items = await company.owner.call(catalogApi.listItems)
    expect(items.every((i) => i.status === 'archived')).toBe(true)
    // It can be taken again afterwards.
    expect((await company.owner.call(setupApi.takeSample)).sample).not.toBeNull()
  })

  it('is for managers, and one company never sees another', async () => {
    const company = await t.company()
    const other = await t.company()
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(setupApi.status)).rejects.toMatchObject({ code: 'forbidden' })
    const run = await bring(company, 'suppliers', [{ name: 'Gulf Foods' }])
    await expect(undo(other, run.runId)).rejects.toMatchObject({ code: 'not_found' })
    expect(await other.owner.call(setupApi.listImports)).toEqual([])
  })
})

describe('the new parts in the guide', () => {
  it('asks a night venue for its door items and makes them once', async () => {
    const company = await t.company({ venueTypes: ['nightclub'] })
    const owner = company.owner
    expect(step(await owner.call(setupApi.status), 'extras')?.state).toBe('not_needed')
    await expect(owner.call(setupApi.makeDoorItems)).rejects.toMatchObject({ code: 'menu_first' })
    await owner.call(setupApi.takeSample)
    const done = await owner.call(setupApi.makeDoorItems)
    expect(step(done, 'night')?.state).toBe('done')
    await owner.call(setupApi.makeDoorItems)
    const items = await owner.call(catalogApi.listItems)
    expect(items.filter((i) => i.name === 'Entry')).toHaveLength(1)
    const settings = (await owner.call(nightlifeApi.settings)).settings
    expect(settings.entryItemId).toBe(items.find((i) => i.name === 'Entry')?.id)
    expect(settings.shortfallItemId).not.toBeNull()
  })

  it('counts practising as done only when an order went to the kitchen and was paid', async () => {
    const company = await t.company({ venueTypes: ['cafe'] })
    const owner = company.owner
    await owner.call(setupApi.takeSample)
    await owner.call(setupApi.publishSample)
    expect(step(await owner.call(setupApi.status), 'night')?.state).toBe('not_needed')
    await owner.call(orderingApi.startPractice, { body: {} })
    const dish = (await owner.call(catalogApi.listItems)).find((i) => i.name === 'Espresso')
    const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const full = await owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: dish?.id ?? '', qty: 1_000 }], send: true },
    })
    expect(step(await owner.call(setupApi.status), 'practice')?.state).toBe('todo')
    const checkId = full.checks[0]?.id ?? ''
    const due = (await owner.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due },
    })
    expect(step(await owner.call(setupApi.status), 'practice')?.state).toBe('done')
  })
})

describe('imports', () => {
  it('names each problem by row, changes nothing when only checking, and takes the good rows', async () => {
    const company = await t.company()
    const rows: Rows = [
      FLOUR,
      { name: '', unit: 'kg' },
      { name: 'Oil', unit: 'barrel' },
      { name: 'Sugar', unit: 'kg', openingQty: 'lots' },
      { name: 'flour', unit: 'kg' },
    ]
    const checked = await bring(company, 'ingredients', rows, false)
    expect(checked.runId).toBeNull()
    expect(checked.rows.map((r) => [r.row, r.action, r.problems[0]?.code ?? null])).toEqual([
      [1, 'create', null],
      [2, 'skip', 'needed'],
      [3, 'skip', 'unknown_value'],
      [4, 'skip', 'not_a_number'],
      [5, 'skip', 'twice_in_file'],
    ])
    expect(await company.owner.call(stockApi.list)).toEqual([])
    const done = await bring(company, 'ingredients', rows)
    expect(done.rows).toEqual(checked.rows)
    expect((await company.owner.call(stockApi.list)).map((i) => [i.name, i.onHandQty])).toEqual([
      ['Flour', 10_000_000],
    ])
  })

  it('takes opening stock back out, to the fil, and can bring the file in again', async () => {
    const company = await t.company()
    await giveTrn(company)
    const first = await bring(company, 'ingredients', [FLOUR])
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual({
      'Food and drink in stock': 4_000,
      'Opening balances': -4_000,
    })
    expect(await undo(company, first.runId)).toMatchObject({ removed: 1, kept: [] })
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual({})
    await expect(undo(company, first.runId)).rejects.toMatchObject({ code: 'already_undone' })
    await bring(company, 'ingredients', [FLOUR])
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual({
      'Food and drink in stock': 4_000,
      'Opening balances': -4_000,
    })
  })

  it('builds recipes only when every line of a dish can be read, and undoes them', async () => {
    const company = await t.company()
    // Dishes with no recipe yet. The sample menu would not do: its dishes come with starter recipes.
    await bring(company, 'menu', [
      { section: 'Starters', name: 'Hummus', price: '22' },
      { section: 'Starters', name: 'Fattoush', price: '28' },
      { section: 'Desserts', name: 'Kunafa', price: '32' },
    ])
    await bring(company, 'ingredients', [FLOUR, { name: 'Butter', unit: 'kg' }])
    const result = await bring(company, 'recipes', [
      { dish: 'Hummus', ingredient: 'Flour', quantity: '100', unit: 'g' },
      { dish: 'Hummus', ingredient: 'Butter', quantity: '0.02', unit: 'kg' },
      { dish: 'Fattoush', ingredient: 'Flour', quantity: '50', unit: 'g' },
      { dish: 'Fattoush', ingredient: 'Saffron', quantity: '1', unit: 'g' },
      { dish: 'Kunafa', ingredient: 'Flour', quantity: '1', unit: 'l' },
      { dish: 'Nothing', ingredient: 'Flour', quantity: '1', unit: 'g' },
    ])
    expect(result.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual([
      'create',
      'create',
      'dish_has_problems',
      'ingredient_unknown',
      'unit_mismatch',
      'dish_unknown',
    ])
    const hummus = (await company.owner.call(catalogApi.listItems)).find((i) => i.name === 'Hummus')
    const recipe = () =>
      company.owner.call(stockApi.recipe, { params: { kind: 'item', id: hummus?.id ?? '' } })
    expect((await recipe()).lines.map((l) => l.qty)).toEqual([100_000, 20_000])
    // The ingredient is in a recipe now, so undoing its import leaves it.
    const ingredients = (await company.owner.call(setupApi.listImports)).find((r) => r.kind === 'ingredients')
    expect((await undo(company, ingredients?.id ?? null)).kept).toEqual(
      expect.arrayContaining([{ name: 'Butter', reason: 'used' }]),
    )
    await undo(company, result.runId)
    expect((await recipe()).lines).toEqual([])
  })

  it('takes sizes, a choice and extras with a menu, shares equal ones, and undoes the lot', async () => {
    const company = await t.company()
    const run = await bring(company, 'menu', [
      { section: 'Coffee', name: 'Latte', sizes: 'Small 18, Large 22', extras: 'Extra shot 4' },
      { section: 'Coffee', name: 'Mocha', price: '24', extras: 'Extra shot 4' },
      { section: 'Coffee', name: 'Broken', price: '10', sizes: 'Big' },
    ])
    expect(run.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual([
      'create',
      'create',
      'options_unreadable',
    ])
    const items = await company.owner.call(catalogApi.listItems)
    const latte = items.find((i) => i.name === 'Latte')
    expect(latte?.priceFils).toBe(1_800)
    const groups = await company.owner.call(catalogApi.listGroups)
    expect(groups.map((g) => [g.kind, g.usedBy]).sort()).toEqual([
      ['extra', 2],
      ['size', 1],
    ])
    expect(await undo(company, run.runId)).toMatchObject({ removed: 2, kept: [] })
    expect(await company.owner.call(catalogApi.listGroups)).toEqual([])
  })

  it('adds suppliers and fills in known ones, and gives both back', async () => {
    const company = await t.company()
    await bring(company, 'suppliers', [{ name: 'Gulf Foods', phone: '04 123 4567' }])
    const second = await bring(company, 'suppliers', [
      { name: 'gulf foods', termsDays: '15' },
      { name: 'Marina Fish', email: 'nonsense' },
      { name: 'Dairy Co', licenceExpiresOn: '01/06/2027' },
    ])
    expect(second.rows.map((r) => r.action)).toEqual(['update', 'skip', 'create'])
    expect(second.rows[1]?.problems).toEqual([{ field: 'email', code: 'not_valid' }])
    const list = () => company.owner.call(purchasingApi.suppliers)
    expect((await list()).find((s) => s.name === 'Gulf Foods' || s.name === 'gulf foods')?.termsDays).toBe(15)
    expect(await undo(company, second.runId)).toMatchObject({ removed: 1, restored: 1 })
    const after = await list()
    expect(after.find((s) => s.name === 'Gulf Foods')).toMatchObject({ termsDays: 30, status: 'active' })
    expect(after.find((s) => s.name === 'Dairy Co')?.status).toBe('archived')
  })

  it('brings gift cards over with their own codes, owed from the start, and takes unused ones back', async () => {
    const company = await t.company()
    await giveTrn(company)
    const run = await bring(company, 'gift_cards', [
      { code: 'OLD-1001', balance: '150.50', expiresOn: '31/12/2027' },
      { code: 'OLD-1001', balance: '10' },
      { code: 'OLD-1002', balance: '-5' },
    ])
    expect(run.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual([
      'create',
      'twice_in_file',
      'not_a_number',
    ])
    const card = await company.owner.call(guestsApi.checkValue, { body: { code: 'old1001' } })
    expect(card.balance).toBe(15_050)
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual({
      'Gift cards not yet used': -15_050,
      'Opening balances': 15_050,
    })
    const again = await bring(company, 'gift_cards', [{ code: 'OLD-1001', balance: '1' }])
    expect(again.rows[0]?.problems[0]?.code).toBe('code_taken')
    expect(await undo(company, run.runId)).toMatchObject({ removed: 1 })
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual({})
  })

  it('brings points over once, and takes them and the new guests back', async () => {
    const company = await t.company()
    const rows = [{ phone: '050 111 2222', points: '120', name: 'Noor' }]
    const run = await bring(company, 'points', rows)
    expect(run.rows[0]?.action).toBe('create')
    expect((await bring(company, 'points', rows)).rows[0]?.problems[0]?.code).toBe('has_balance')
    expect(await undo(company, run.runId)).toMatchObject({ removed: 1, kept: [] })
    const list = await company.owner.call(guestsApi.list, { query: {} })
    expect(list.items).toEqual([])
  })

  it('adds staff who can sign in, never changes a colleague, and switches them off on undo', async () => {
    const company = await t.company()
    const run = await bring(company, 'staff', [
      { name: 'Sara', role: 'Waiter', pin: '2468' },
      { name: 'Owner', role: 'cashier' },
      { name: 'Ali', role: 'owner' },
      { name: 'Mona', role: 'chef', pin: '12' },
    ])
    expect(run.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual([
      'create',
      'exists',
      'unknown_value',
      'not_a_pin',
    ])
    const sara = async () => (await company.owner.call(identityApi.listUsers)).find((u) => u.name === 'Sara')
    expect(await sara()).toMatchObject({ hasPin: true, status: 'active' })
    await undo(company, run.runId)
    expect(await sara()).toMatchObject({ status: 'disabled' })
    const manager = await t.person(company, 'waiter')
    await expect(
      manager.call(setupApi.runImport, {
        body: { kind: 'staff', apply: true, rows: [{ name: 'X', role: 'waiter' }] },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('makes staff files and pay for the rota and payroll, and takes them back', async () => {
    const company = await t.company()
    const run = await bring(company, 'staff', [
      { name: 'Reem', role: 'waiter', pin: '1357', startDate: '01/01/2027', basic: '3000', housing: '800' },
      { name: 'Jose', job: 'Cleaner', startDate: '2026-06-01', basic: '2000' },
      { name: 'No start', basic: '100' },
    ])
    expect(run.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual(['create', 'create', 'needed'])
    const staff = () => company.owner.call(peopleApi.listStaff)
    expect((await staff()).map((s) => [s.name, s.job]).sort()).toEqual([
      ['Jose', 'cleaner'],
      ['Reem', 'waiter'],
    ])
    expect((await company.owner.call(identityApi.listUsers)).map((u) => u.name)).not.toContain('Jose')
    const again = await bring(company, 'staff', [{ name: 'Jose', job: 'Cleaner', startDate: '2026-06-01' }])
    expect(again.rows[0]?.problems[0]?.code).toBe('exists')
    expect(await undo(company, run.runId)).toMatchObject({ removed: 2, kept: [] })
    expect((await staff()).every((s) => s.endDate !== null)).toBe(true)
  })

  it('reads a decimal comma in a price, shows every price in the check and refuses a guess', async () => {
    const company = await t.company()
    const checked = await bring(
      company,
      'menu',
      [
        { name: 'Cinnamon roll', price: '1,5' },
        { name: 'Lamb ouzi', price: '1,250.00' },
        { name: 'Machboos', price: '12,50' },
        { name: 'Unclear', price: '1.250,50' },
      ],
      false,
    )
    expect(checked.rows.map((r) => [r.priceFils, r.problems[0]?.code])).toEqual([
      [150, undefined],
      [125_000, undefined],
      [1_250, undefined],
      [undefined, 'not_a_price'],
    ])
  })

  it('refuses a name or a PIN that somebody else has, in the guide and in a file', async () => {
    const company = await t.company()
    const add = (name: string, pin: string) =>
      company.owner.call(identityApi.createUser, {
        body: {
          name,
          language: 'en',
          status: 'active',
          pin,
          roles: [{ branchId: company.branchId, builtinRole: 'waiter', roleId: null }],
        },
      })
    await add('Ravi', '4826')
    await expect(add('ravi ', '9753')).rejects.toThrow('name_taken')
    await expect(add('Sara', '4826')).rejects.toThrow('pin_taken')
    const run = await bring(company, 'staff', [{ name: 'Noor', role: 'cashier', pin: '4826' }])
    expect(run.rows[0]?.problems[0]?.code).toBe('pin_taken')
  })

  it('gives a café sample sizes and milk', async () => {
    const company = await t.company({ venueTypes: ['cafe'] })
    await company.owner.call(setupApi.takeSample)
    const groups = await company.owner.call(catalogApi.listGroups)
    expect(groups.map((g) => [g.name, g.nameAr]).sort()).toEqual(expect.arrayContaining([['Milk', 'الحليب']]))
    const milk = groups.find((g) => g.name === 'Milk')
    expect(milk?.options.find((o) => o.name === 'Oat milk')?.addsAllergens).toEqual(['gluten'])
    expect(milk?.options.filter((o) => o.isDefault).map((o) => o.name)).toEqual(['Full fat milk'])
  })

  it('brings in a guest list and leaves those who have since visited', async () => {
    const company = await t.company()
    const run = await bring(company, 'guests', [
      { name: 'Hana', phone: '050 333 4444' },
      { name: '', phone: '050 333 5555' },
    ])
    expect(run.rows.map((r) => r.problems[0]?.code ?? r.action)).toEqual(['create', 'needed'])
    expect(await undo(company, run.runId)).toMatchObject({ removed: 1 })
    expect((await company.owner.call(guestsApi.list, { query: {} })).items).toEqual([])
  })
})

describe('beside the old till', () => {
  it('keeps the typed total of each day next to what was sold', async () => {
    const company = await t.company()
    const day = '2027-01-01'
    await company.owner.call(setupApi.saveOldTill, { params: { day }, body: { amountFils: 123_400 } })
    await company.owner.call(setupApi.saveOldTill, { params: { day }, body: { amountFils: 125_000 } })
    const [today] = await company.owner.call(setupApi.oldTill)
    expect(today).toMatchObject({ businessDay: day, oldFils: 125_000, newFils: 0 })
    await expect(
      company.owner.call(setupApi.saveOldTill, { params: { day: '2027-02-01' }, body: { amountFils: 1 } }),
    ).rejects.toMatchObject({ code: 'day_in_future' })
    await company.owner.call(setupApi.saveOldTill, { params: { day }, body: { amountFils: null } })
    expect((await company.owner.call(setupApi.oldTill))[0]?.oldFils).toBeNull()
  })

  it('shows every difference of a day, and remembers which dish an old name is', async () => {
    const company = await t.company()
    await t.as(company, (ctx) => sell(ctx, company.branchId, 'Karak tea', 'شاي كرك', 2, 300, 'cash'))
    await t.as(company, (ctx) => sell(ctx, company.branchId, 'Hummus', 'حمص', 1, 2000, 'card'))
    const day = '2027-01-01'
    const compare = () => company.owner.call(setupApi.compareOldTill, { params: { day } })
    expect(await compare()).toMatchObject({ hasItems: false, items: [], invoices: 2 })

    await company.owner.call(setupApi.saveOldTill, {
      params: { day },
      body: {
        amountFils: 3_100,
        cashFils: 900,
        cardFils: 2_000,
        items: [
          { name: 'Chai', qtyMilli: 3000, amountFils: 900 },
          { name: 'حمص', qtyMilli: 1000, amountFils: 2000 },
        ],
      },
    })
    const first = await compare()
    expect(first.items.map((i) => [i.name, i.oldQtyMilli, i.newQtyMilli, i.differs])).toEqual([
      ['Chai', 3000, 0, true],
      ['Karak tea', 0, 2000, true],
      ['Hummus', 1000, 1000, false],
    ])
    expect(first.payments).toEqual([
      { method: 'cash', oldFils: 900, newFils: 600 },
      { method: 'card', oldFils: 2000, newFils: 2000 },
    ])

    await company.owner.call(setupApi.pairOldTillName, { body: { oldName: 'Chai', name: 'Karak tea' } })
    const paired = await compare()
    expect(paired.items[0]).toMatchObject({ name: 'Karak tea', oldNames: ['Chai'], oldQtyMilli: 3000 })
    expect(paired.items).toHaveLength(2)

    // A typed total changes nothing else that was brought in.
    await company.owner.call(setupApi.saveOldTill, { params: { day }, body: { amountFils: 3_200 } })
    expect(await compare()).toMatchObject({ hasItems: true, day: { oldFils: 3_200 } })
    await company.owner.call(setupApi.pairOldTillName, { body: { oldName: 'Chai', name: null } })
    expect((await compare()).items).toHaveLength(3)

    const other = await t.company()
    expect(await other.owner.call(setupApi.compareOldTill, { params: { day } })).toMatchObject({
      hasItems: false,
      invoices: 0,
    })
  })
})
