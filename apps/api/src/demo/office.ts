import {
  type Account,
  complianceApi,
  dealroomApi,
  energyApi,
  finesApi,
  ledgerApi,
  partnersApi,
  peopleApi,
  type Task,
  wallApi,
} from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { House, Moment } from './service.ts'
import { at } from './venue.ts'

interface Owed {
  accountId: string
  number: string
  daysAgo: number
  fils: number
}

/** How the bank words a movement on its statement. */
const BANK_TEXT: Record<string, string> = {
  settlement: 'Card acquirer payout',
  supplier_payment: 'Outgoing transfer to supplier',
  payroll_paid: 'WPS salary transfer',
  expense: 'Bill payment',
  loan: 'Loan drawdown',
  loan_payment: 'Loan instalment',
  cheque_clear: 'Cheque paid',
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
const monthBefore = (day: string) => addDays(`${day.slice(0, 7)}-01`, -1).slice(0, 7)

/** The desk in the back: rent, bills, wages, licences and the food safety book. */
export class Office {
  readonly #house: House
  readonly #first: string
  readonly #today: string
  #accounts: Account[] = []
  #transfers = 0
  readonly #owed: Owed[] = []

  private constructor(house: House, first: string, today: string) {
    this.#house = house
    this.#first = first
    this.#today = today
  }

  static async open(house: House, first: string, today: string): Promise<Office> {
    const office = new Office(house, first, today)
    await office.#openBooks()
    await office.#borrow()
    await office.#openAccounts()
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

  /** The bank lent part of the fit-out. */
  async #borrow(): Promise<void> {
    await this.#owner.call(ledgerApi.addLoan, {
      body: {
        lender: 'Creek Bank fit-out loan',
        takenOn: this.#first,
        principalFils: 18_000_000,
        rateBp: 650,
        months: 36,
        firstDue: addDays(this.#first, 30),
      },
    })
  }

  /** Two offices that lunch here and pay at the end of the month. One is late. */
  async #openAccounts(): Promise<void> {
    const accounts = [
      {
        name: 'Harbour Architects',
        nameAr: 'هاربور للهندسة',
        trn: '100200300400503',
        bills: [
          { daysAgo: 46, fils: 184_500 },
          { daysAgo: 12, fils: 212_000 },
        ],
      },
      {
        name: 'Creek Media',
        nameAr: 'كريك ميديا',
        trn: '100600700800903',
        bills: [
          { daysAgo: 38, fils: 96_250 },
          { daysAgo: 5, fils: 41_200 },
        ],
      },
    ]
    for (const [i, a] of accounts.entries()) {
      const id = newId()
      await this.#owner.call(ledgerApi.saveHouseAccount, {
        params: { id },
        body: {
          name: a.name,
          nameAr: a.nameAr,
          trn: a.trn,
          address: 'Dubai Marina',
          phone: `+97150555010${i}`,
          limitFils: 1_500_000,
          termsDays: 30,
        },
      })
      for (const [n, bill] of a.bills.entries()) {
        this.#owed.push({ accountId: id, number: `INV-${i + 1}0${n + 1}`, ...bill })
      }
    }
  }

  /** What an office signed for, on the day it did. */
  async #signFor(bill: Owed, day: string): Promise<void> {
    await this.#owner.call(ledgerApi.addOpeningCharge, {
      params: { id: bill.accountId },
      body: { number: bill.number, date: day, amountFils: bill.fils },
    })
  }

  /** One of the offices pays the older of its bills. */
  async #officePays(day: string): Promise<void> {
    const [account] = (await this.#owner.call(ledgerApi.houseAccounts)).filter(
      (a) => a.name === 'Creek Media',
    )
    if (!account || account.owedFils < 96_250) return
    await this.#owner.call(ledgerApi.receiveFromAccount, {
      params: { id: account.id },
      body: { date: day, method: 'bank', amountFils: 96_250, reference: 'TRF-55810' },
    })
  }

  /** The takings in the safe go to the bank. */
  async #bankTheCash(day: string): Promise<void> {
    const money = await this.#owner.call(ledgerApi.money)
    const safe = money.find((m) => m.key === 'cash_safe')?.balanceFils ?? 0
    // Notes only, and some stays for floats.
    const amountFils = Math.floor((safe - 200_000) / 10_000) * 10_000
    if (amountFils <= 0) return
    await this.#owner.call(ledgerApi.transfer, {
      body: {
        date: day,
        fromAccountId: this.#account('cash_safe'),
        toAccountId: this.#account('bank'),
        amountFils,
        branchId: this.#house.venue.branchId,
        note: 'Cash deposit at the bank',
      },
    })
  }

  async #payLoan(day: string): Promise<void> {
    for (const loan of await this.#owner.call(ledgerApi.listLoans)) {
      const due = loan.instalments.find((i) => !i.paidOn && i.dueDate <= day)
      if (due)
        await this.#owner.call(ledgerApi.payInstalment, { params: { id: due.id }, body: { date: day } })
    }
  }

  /**
   * The bank's statement of the last four weeks: what the books know, the charges they do not, and most of it
   * already matched so that a few lines are left to do.
   */
  async #importStatement(day: string): Promise<void> {
    const bank = this.#account('bank')
    const { items } = await this.#owner.call(ledgerApi.journal, {
      query: { from: addDays(day, -28), limit: 200 },
    })
    const rows = items.flatMap((entry) =>
      entry.lines
        .filter((l) => l.accountId === bank)
        .map((l) => ({
          date: entry.date,
          description:
            entry.sourceType === 'transfer'
              ? l.debitFils > 0
                ? 'Cash deposit'
                : 'Cash withdrawal'
              : (BANK_TEXT[entry.sourceType] ?? 'Transfer'),
          reference: null,
          amountFils: l.debitFils - l.creditFils,
        })),
    )
    rows.push({ date: day, description: 'Monthly account charges', reference: null, amountFils: -5_250 })
    await this.#owner.call(ledgerApi.importBank, { body: { rows } })
    const { lines } = await this.#owner.call(ledgerApi.bank)
    const taken = new Set<string>()
    for (const [i, line] of lines.entries()) {
      // Every sixth is left for the person looking.
      const found = line.suggestions.find((s) => s.kind === 'entry' && !taken.has(s.id))
      if (!found || i % 6 === 0) continue
      taken.add(found.id)
      await this.#owner.call(ledgerApi.matchBankLine, {
        params: { id: line.id },
        body: { kind: 'entry', targetId: found.id },
      })
    }
  }

  /** Every paper the branch needs: most are in order, some run out soon, one has, one is not there yet. */
  async #collectLicences(): Promise<void> {
    const { questions } = await this.#owner.call(complianceApi.overview)
    await this.#owner.call(complianceApi.saveAnswers, {
      body: { answers: Object.fromEntries(questions.map((q) => [q.key, q.answer])) },
    })
    const { items } = await this.#owner.call(complianceApi.overview)
    for (const [i, item] of items.entries()) {
      // A bar trades only with its alcohol licence on file and in date, so that one is always in order.
      const alcohol = item.ruleKey?.startsWith('alcohol_licence_') ?? false
      if (i === 5 && !alcohol) continue
      const left = alcohol ? 220 : i === 2 ? 18 : i === 7 ? 41 : i === 9 ? -6 : 75 + i * 19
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

  /** Two partners, who took some of their share out last month. */
  async #addPartners(day: string): Promise<void> {
    const since = this.#first.slice(0, 7)
    const first = await this.#owner.call(partnersApi.add, {
      body: { name: 'Khalid', shareBp: 6000, fromMonth: since },
    })
    await this.#owner.call(partnersApi.add, { body: { name: 'Mariam', shareBp: 4000, fromMonth: since } })
    await this.#owner.call(partnersApi.pay, {
      params: { id: first.id },
      body: { date: addDays(day, -2), kind: 'paid_out', amountFils: 1_500_000, money: 'bank' },
    })
    const folder = await this.#owner.call(dealroomApi.createFolder, {
      body: { name: 'For a franchise partner' },
    })
    await this.#owner.call(dealroomApi.seal, { params: { id: folder.id } })
  }

  /** One fine paid, one that was objected to, one that has to be paid this week. */
  async #writeFines(): Promise<void> {
    const write = (reference: string, what: string, amountFils: number, ago: number, left: number) =>
      this.#owner.call(finesApi.add, {
        body: {
          authority: 'Dubai Municipality',
          reference,
          category: 'food_safety',
          what,
          issuedOn: addDays(this.#today, -ago),
          amountFils,
          payBy: addDays(this.#today, left),
          objectBy: addDays(this.#today, left - 15),
        },
      })
    const paid = await write('DM-4471', 'Food kept without a lid in the walk-in fridge', 100_000, 70, -40)
    await this.#owner.call(finesApi.step, {
      params: { id: paid.id },
      body: { kind: 'paid', on: addDays(this.#today, -50), amountFils: 100_000, paidFrom: 'bank' },
    })
    const objected = await write('DM-5120', 'Hand wash sink without soap', 50_000, 12, 18)
    await this.#owner.call(finesApi.step, {
      params: { id: objected.id },
      body: { kind: 'objected', on: addDays(this.#today, -6) },
    })
    await write('DM-5388', 'Fridge temperature not written down for two days', 200_000, 20, 4)
    // The walk round of the walls was started: one notice was found torn.
    await this.#owner.call(wallApi.check, {
      body: { key: 'wall_prices', seen: 'damaged', note: 'Torn at the corner by the entrance' },
    })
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
    // The plan as somebody started it, not yet judged and signed, and one contractor who came.
    await this.#owner.call(complianceApi.startHaccp, { body: { language: 'en' } })
    await this.#owner.call(complianceApi.addContractorVisit, {
      body: {
        kind: 'pest',
        contractor: 'Gulf Pest Services',
        visitedOn: this.#first,
        findings: 'No signs of pests. Bait stations renewed.',
        fileIds: [],
      },
    })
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
    if (weekday(day) === 0) story.push({ when: at(day, '11:40'), happens: () => this.#bankTheCash(day) })
    story.push({ when: at(day, '11:20'), happens: () => this.#payLoan(day) })
    for (const bill of this.#owed) {
      if (day === addDays(this.#today, -bill.daysAgo)) {
        story.push({ when: at(day, '14:10'), happens: () => this.#signFor(bill, day) })
      }
    }
    if (day === addDays(this.#today, -9)) {
      story.push({ when: at(day, '14:40'), happens: () => this.#officePays(day) })
    }
    if (day === addDays(this.#today, -1)) {
      story.push({ when: at(day, '16:30'), happens: () => this.#importStatement(day) })
      story.push({ when: at(day, '16:45'), happens: () => this.#writeFines() })
      story.push({ when: at(day, '16:55'), happens: () => this.#addPartners(day) })
    }
    if (weekday(day) === 4) story.push({ when: at(day, '15:00'), happens: () => this.#paySuppliers(day) })
    if (weekday(day) === 1) story.push({ when: at(day, '12:50'), happens: () => this.#clearCheques(day) })
    if (weekday(day) === 6) story.push({ when: at(day, '12:20'), happens: () => this.#payFromTheTin(day) })
    // The electricity meter, read on the way out and on the way in for the last two weeks.
    if (day >= addDays(this.#today, -14) && day < this.#today) {
      story.push({ when: at(day, '09:00'), happens: () => this.#readMeter('opening', 95_000) })
      story.push({ when: at(day, '24:40'), happens: () => this.#readMeter('closing', 378_000) })
    }
    // The food safety book of the last month. Older pages would look the same.
    if (day >= addDays(this.#today, -30)) {
      for (const time of ['09:10', '12:10', '15:10', '18:10', '21:10', '24:10']) {
        story.push({ when: at(day, time), happens: () => this.#check() })
      }
    }
    return story
  }

  /** In thousandths of a unit, as the meter counts up. */
  #meter = 48_200_000

  async #readMeter(moment: 'closing' | 'opening', usedSince: number): Promise<void> {
    this.#meter += usedSince
    await this.#owner.call(energyApi.readMeter, {
      params: { id: newId() },
      body: { utility: 'electricity', valueMilli: this.#meter, moment },
    })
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
