import { type Account, complianceApi, ledgerApi, peopleApi, type Task } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { House, Moment } from './service.ts'
import { at } from './venue.ts'

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
const monthBefore = (day: string) => addDays(`${day.slice(0, 7)}-01`, -1).slice(0, 7)

/** The desk in the back: rent, bills, wages, licences and the food safety book. */
export class Office {
  readonly #house: House
  readonly #first: string
  readonly #today: string
  #accounts: Account[] = []
  #transfers = 0

  private constructor(house: House, first: string, today: string) {
    this.#house = house
    this.#first = first
    this.#today = today
  }

  static async open(house: House, first: string, today: string): Promise<Office> {
    const office = new Office(house, first, today)
    await office.#openBooks()
    await office.#collectLicences()
    await office.#setUpChecks()
    return office
  }

  get #owner() {
    return this.#house.venue.owner
  }

  #account(key: string): string {
    const found = this.#accounts.find((a) => a.key === key)
    if (!found) throw new Error(`The books have no ${key}`)
    return found.id
  }

  async #openBooks(): Promise<void> {
    this.#accounts = await this.#owner.call(ledgerApi.accounts)
    const { branchId } = this.#house.venue
    const opening = this.#first
    await this.#owner.call(ledgerApi.postJournal, {
      body: {
        date: opening,
        branchId: null,
        note: 'The owners start the business',
        lines: [
          { accountId: this.#account('bank'), debitFils: 95_000_000, creditFils: 0 },
          { accountId: this.#account('owner_capital'), debitFils: 0, creditFils: 95_000_000 },
        ],
      },
    })
    const year = { branchId, startsOn: `${opening.slice(0, 7)}-01`, payments: [] }
    const quarters = [0, 91, 182, 273].map((later, i) => ({
      date: addDays(opening, later),
      amountFils: 8_400_000,
      number: `00014${i + 1}`,
    }))
    for (const cost of [
      {
        name: 'Rent of the Marina venue',
        accountId: this.#account('rent'),
        totalFils: 33_600_000,
        vatFils: 1_600_000,
        months: 12,
        payments: quarters,
        bankName: 'Creek Bank',
      },
      {
        name: 'Trade licence and permits',
        accountId: this.#account('licences'),
        totalFils: 2_640_000,
        vatFils: 0,
        months: 12,
      },
    ]) {
      await this.#owner.call(ledgerApi.addRecurring, { body: { ...year, ...cost } })
    }
    await this.#owner.call(ledgerApi.addAsset, {
      body: {
        name: 'Kitchen and furniture',
        branchId,
        boughtOn: opening,
        grossFils: 44_100_000,
        vatFils: 2_100_000,
        months: 60,
        paidFrom: 'bank',
      },
    })
  }

  /** Every paper the branch needs: most are in order, some run out soon, one has, one is not there yet. */
  async #collectLicences(): Promise<void> {
    const { questions } = await this.#owner.call(complianceApi.overview)
    await this.#owner.call(complianceApi.saveAnswers, {
      body: { answers: Object.fromEntries(questions.map((q) => [q.key, q.answer])) },
    })
    const { items } = await this.#owner.call(complianceApi.overview)
    for (const [i, item] of items.entries()) {
      if (i === 5) continue
      const left = i === 2 ? 18 : i === 7 ? 41 : i === 9 ? -6 : 75 + i * 19
      await this.#owner.call(complianceApi.addRecord, {
        params: { id: item.id },
        body: {
          number: `${item.category.slice(0, 2).toUpperCase()}-${510_220 + i * 173}`,
          issuedOn: addDays(this.#today, left - 365),
          expiresOn: addDays(this.#today, left),
          fileIds: [],
        },
      })
    }
  }

  async #setUpChecks(): Promise<void> {
    for (const [kind, name] of [
      ['fridge', 'Walk-in fridge'],
      ['fridge', 'Salad fridge'],
      ['freezer', 'Chest freezer'],
      ['hot_holding', 'Hot cupboard'],
      ['fryer', 'Fryer'],
      ['thermometer', 'Probe thermometer'],
    ] as const) {
      await this.#owner.call(complianceApi.saveEquipment, {
        params: { id: newId() },
        body: { kind, name, location: 'Kitchen' },
      })
    }
  }

  plan(day: string): Moment[] {
    const story: Moment[] = []
    const date = day.slice(8)
    if (day === this.#first || date === '01') {
      story.push({ when: at(day, '12:10'), happens: () => this.#fillPettyCash(day) })
    }
    if (date === '01' && monthBefore(day) >= this.#first.slice(0, 7)) {
      story.push({ when: at(day, '13:00'), happens: () => this.#payWages(day) })
    }
    if (date === '08') story.push({ when: at(day, '12:30'), happens: () => this.#payMonthlyBills(day) })
    if (weekday(day) === 4) story.push({ when: at(day, '15:00'), happens: () => this.#paySuppliers(day) })
    if (weekday(day) === 1) story.push({ when: at(day, '12:50'), happens: () => this.#clearCheques(day) })
    if (weekday(day) === 6) story.push({ when: at(day, '12:20'), happens: () => this.#payFromTheTin(day) })
    // The food safety book of the last month. Older pages would look the same.
    if (day >= addDays(this.#today, -30)) {
      for (const time of ['09:10', '12:10', '15:10', '18:10', '21:10', '24:10']) {
        story.push({ when: at(day, time), happens: () => this.#check() })
      }
    }
    return story
  }

  /** The rent cheques the bank has paid by now. */
  async #clearCheques(day: string): Promise<void> {
    for (const cheque of await this.#owner.call(ledgerApi.listCheques)) {
      if (cheque.status !== 'pending' || cheque.date >= day) continue
      await this.#owner.call(ledgerApi.settleCheque, {
        params: { id: cheque.id, action: 'clear' },
        body: { date: addDays(cheque.date, 1) },
      })
    }
  }

  #spend(
    day: string,
    account: string,
    aed: number,
    supplierName: string,
    paidFrom: 'bank' | 'petty_cash' = 'bank',
    vat = true,
  ) {
    const grossFils = aed * 100
    return this.#owner.call(ledgerApi.addExpense, {
      body: {
        date: day,
        accountId: this.#account(account),
        grossFils,
        vatFils: vat ? Math.round(grossFils / 21) : 0,
        paidFrom,
        supplierName,
        branchId: this.#house.venue.branchId,
      },
    })
  }

  async #fillPettyCash(day: string): Promise<void> {
    await this.#owner.call(ledgerApi.transfer, {
      body: {
        date: day,
        fromAccountId: this.#account('bank'),
        toAccountId: this.#account('petty_cash'),
        amountFils: 150_000,
        branchId: this.#house.venue.branchId,
      },
    })
  }

  async #payMonthlyBills(day: string): Promise<void> {
    const { dice } = this.#house.venue
    await this.#spend(day, 'utilities', dice.between(7_200, 8_400), 'Electricity and water')
    await this.#spend(day, 'utilities', 945, 'Internet and phones')
    await this.#spend(day, 'repairs', dice.between(600, 1_500), 'Cooling and hood service')
    await this.#spend(day, 'cleaning', 1_575, 'Pest control and deep cleaning')
    await this.#spend(day, 'marketing', dice.between(2_000, 3_500), 'Photos and adverts')
    await this.#spend(day, 'professional', 1_260, 'Bookkeeping')
  }

  async #payFromTheTin(day: string): Promise<void> {
    const { dice } = this.#house.venue
    await this.#spend(day, 'supplies', dice.between(40, 160), 'Corner shop', 'petty_cash', false)
    if (dice.chance(0.5))
      await this.#spend(day, 'transport', dice.between(25, 70), 'Taxi', 'petty_cash', false)
  }

  async #paySuppliers(day: string): Promise<void> {
    const due = (await this.#owner.call(ledgerApi.openBills)).filter((b) => b.dueDate <= addDays(day, 6))
    for (const bills of Map.groupBy(due, (b) => b.supplierId).values()) {
      this.#transfers += 1
      await this.#owner.call(ledgerApi.pay, {
        body: {
          date: day,
          method: 'bank',
          reference: `TRF-${8_100 + this.#transfers}`,
          bills: bills.map((b) => ({ billId: b.id, amountFils: b.openFils })),
        },
      })
    }
  }

  async #payWages(day: string): Promise<void> {
    const draft = await this.#owner.call(peopleApi.preparePayroll, { body: { month: monthBefore(day) } })
    const params = { id: draft.id }
    await this.#owner.call(peopleApi.approvePayroll, { params, body: { netFils: draft.netFils } })
    await this.#owner.call(peopleApi.markPaid, { params, body: { paidOn: day } })
  }

  /** Whoever is in the kitchen writes down what is due now. */
  async #check(): Promise<void> {
    const { venue, crew } = this.#house
    const cook = await crew.signIn(crew.pick('kitchen'))
    const { tasks } = await cook.call(complianceApi.today)
    for (const task of tasks.filter((t) => t.status === 'due' || (t.status === 'missed' && !t.dueAt))) {
      // Nobody is perfect: a few are forgotten.
      if (venue.dice.chance(0.03)) continue
      await cook.call(complianceApi.record, { body: this.#reading(task) })
    }
  }

  #reading(task: Task) {
    const { dice } = this.#house.venue
    const answers = { kind: task.kind, planId: task.planId, dueAt: task.dueAt, fileIds: [] }
    const temperature = {
      fridge: () => dice.between(15, 44),
      freezer: () => -dice.between(184, 215),
      hot_holding: () => dice.between(640, 740),
      // The probe in iced water.
      calibration: () => dice.between(0, 9),
    }[task.kind as 'fridge' | 'freezer' | 'hot_holding' | 'calibration']
    if (!temperature) return { ...answers, passed: true }
    if (task.kind === 'fridge' && dice.chance(0.02)) {
      return {
        ...answers,
        tempTenthC: dice.between(61, 78),
        correctiveAction: 'Door was open. Food moved, read again.',
      }
    }
    return { ...answers, tempTenthC: temperature() }
  }
}
