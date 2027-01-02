import { reservationsApi, type SaleInput } from '@mubinflow/contracts'
import { addDays, daysBetween, newId } from '@mubinflow/core'
import { feeProfile, issueInvoice } from '../modules/tax/index.ts'
import { ApiError } from '../platform/local-client.ts'
import type { DemoGuest } from './guests.ts'
import type { DemoDish } from './menu.ts'
import type { DemoTeam } from './team.ts'
import { at, type DemoVenue } from './venue.ts'

export interface Cast {
  dishes: DemoDish[]
  guests: DemoGuest[]
  team: DemoTeam
  tables: { id: string; name: string; seats: number }[]
}

interface Visit {
  guest: DemoGuest | null
  party: number
  arrives: Date
  usual: string[]
}

/** One thing that happens at one moment. */
interface Moment {
  when: Date
  happens: () => Promise<void>
}

const minutes = (from: Date, more: number) => new Date(from.getTime() + more * 60_000)
const busy = (day: string) => [5, 6, 0].includes(new Date(`${day}T00:00:00Z`).getUTCDay())

/** When people come: a third for lunch, the rest in the evening. */
function arrival({ dice }: DemoVenue, day: string): Date {
  const quarter = dice.chance(0.33) ? 50 + dice.between(0, 10) : 74 + dice.between(0, 16)
  return at(day, `${Math.floor(quarter / 4)}:${(quarter % 4) * 15}`)
}

function visitsOn(venue: DemoVenue, cast: Cast, day: string, first: string, today: string): Visit[] {
  const { dice } = venue
  const visits: Visit[] = []
  for (const [i, guest] of cast.guests.entries()) {
    if (guest.habit) {
      const { every, usual, party, awaySince } = guest.habit
      const comes = (daysBetween(first, day) + i) % every === 0 && !dice.chance(0.1)
      if (comes && daysBetween(day, today) >= awaySince) {
        visits.push({ guest, party, arrives: arrival(venue, day), usual })
      }
    } else if (dice.chance(0.04)) {
      visits.push({ guest, party: dice.between(1, 4), arrives: arrival(venue, day), usual: [] })
    }
  }
  const strangers = busy(day) ? dice.between(26, 34) : dice.between(14, 22)
  for (let i = 0; i < strangers; i++) {
    visits.push({ guest: null, party: dice.between(1, 5), arrives: arrival(venue, day), usual: [] })
  }
  return visits
}

/** What a party has, with its favourites first. */
function choose({ dice }: DemoVenue, { dishes }: Cast, visit: Visit): Map<DemoDish, number> {
  const had = new Map<DemoDish, number>()
  const add = (dish: DemoDish) => had.set(dish, (had.get(dish) ?? 0) + 1)
  const some = (course: DemoDish['course']) => add(dice.weighted(dishes.filter((d) => d.course === course)))
  const favourites = visit.usual.filter(() => dice.chance(0.85))
  for (const name of favourites) {
    const dish = dishes.find((d) => d.name === name)
    if (dish) add(dish)
  }
  for (let person = favourites.length ? 1 : 0; person < visit.party; person++) {
    if (dice.chance(0.9)) some('main')
    if (dice.chance(0.45)) some('starter')
    if (dice.chance(0.85)) some('drink')
    if (dice.chance(0.25)) some('dessert')
  }
  if (visit.party > 1 && visit.arrives.getUTCHours() >= 15 && dice.chance(0.12)) some('shisha')
  if (had.size === 0) some('drink')
  return had
}

/** The bill at the end, straight to the invoice. */
async function pay(venue: DemoVenue, cast: Cast, visit: Visit): Promise<void> {
  const { dice } = venue
  const lines: SaleInput['lines'] = [...choose(venue, cast, visit)].map(([dish, portions]) => ({
    lineId: newId(),
    menuItemId: dish.id,
    name: dish.name,
    nameAr: dish.nameAr,
    type: dish.type,
    qty: portions * 1_000,
    soldBy: 'portion',
    unitPriceFils: dish.priceFils,
    options: [],
    grossFils: dish.priceFils * portions,
    discountFils: 0,
    amountFils: dish.priceFils * portions,
    vatCategory: 'S',
    chargeable: true,
  }))
  const amountFils = lines.reduce((sum, line) => sum + line.amountFils, 0)
  const cash = dice.chance(0.28)
  const tipFils = !cash && dice.chance(0.35) ? dice.between(5, 30) * 100 : 0
  const takeaway = visit.guest === null && dice.chance(0.15)
  const sale: Omit<SaleInput, 'feeProfile'> = {
    checkId: newId(),
    orderId: null,
    orderNumber: null,
    channel: takeaway ? 'takeaway' : 'waiter',
    guestId: visit.guest?.id ?? null,
    staffId: dice.pick(cast.team.waiters),
    tableName: takeaway ? null : dice.pick(cast.tables).name,
    covers: takeaway ? null : visit.party,
    buyer: null,
    lines,
    payments: [{ paymentId: newId(), method: cash ? 'cash' : 'card', amountFils, tipFils }],
  }
  await venue.as(async (ctx) =>
    issueInvoice(ctx, { ...sale, feeProfile: await feeProfile(ctx, { channel: sale.channel }) }),
  )
}

const TIMES = ['12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']
const WISHES = [
  { occasion: 'birthday', notes: 'Cake comes with them' },
  { notes: 'Window if possible' },
  { highChairs: 1 },
  { notes: 'Quiet table, business dinner' },
] as const

/** Books a table and plays what becomes of it. A full evening turns some away, as it should. */
function booking(venue: DemoVenue, cast: Cast, day: string, booked: Date, now: Date): Moment[] {
  const { dice, owner } = venue
  const guest = dice.pick(cast.guests)
  const time = dice.pick(TIMES)
  const arrives = at(day, time)
  const fate = dice.next()
  const late = dice.between(-5, 15)
  const stay = dice.between(70, 110)
  let id: string | null = null
  const then = (when: Date, action: 'arrive' | 'seat' | 'finish' | 'no_show' | 'cancel'): Moment => ({
    when,
    happens: async () => {
      if (!id) return
      await owner.call(reservationsApi.setStatus, {
        params: { id },
        body: { action, ...(action === 'cancel' ? { reason: 'Change of plans' } : {}) },
      })
    },
  })
  const made: Moment = {
    when: booked,
    happens: async () => {
      try {
        const reservation = await owner.call(reservationsApi.book, {
          body: {
            date: day,
            time,
            partySize: guest.habit?.party ?? dice.between(2, 4),
            name: guest.name,
            phone: guest.phone,
            source: dice.chance(0.6) ? 'phone' : 'whatsapp',
            ...(dice.chance(0.3) ? dice.pick(WISHES) : {}),
          },
        })
        id = reservation.id
      } catch (error) {
        // No table free at that time.
        if (!(error instanceof ApiError) || error.status >= 500) throw error
      }
    },
  }
  if (fate < 0.08) return [made, then(minutes(booked, 120), 'cancel')]
  if (fate < 0.14) return [made, then(minutes(arrives, 35), 'no_show')]
  const coming = [made, then(minutes(arrives, late), 'arrive'), then(minutes(arrives, late + 3), 'seat')]
  const leaves = minutes(arrives, late + stay)
  return leaves <= now ? [...coming, then(leaves, 'finish')] : coming
}

/** Plays every day from the first to now, in the order things happened, and books the days ahead. */
export async function playDays(
  venue: DemoVenue,
  cast: Cast,
  days: { first: string; today: string; now: Date },
  say: (text: string) => void,
): Promise<void> {
  const { first, today, now } = days
  const story: Moment[] = []
  for (let day = first; day <= addDays(today, 9); day = addDays(day, 1)) {
    const wanted = day > today ? 9 - daysBetween(today, day) : busy(day) ? 10 : 5
    for (let i = 0; i < wanted; i++) {
      const ahead = day === first ? 0 : 1
      const booked = at(addDays(day, -ahead), `${venue.dice.between(10, 11)}:${venue.dice.between(0, 59)}`)
      // What is booked for next week was booked by now.
      story.push(...booking(venue, cast, day, booked > now ? minutes(now, -30 - i) : booked, now))
    }
    if (day > today) continue
    for (const visit of visitsOn(venue, cast, day, first, today)) {
      story.push({
        when: minutes(visit.arrives, venue.dice.between(45, 100)),
        happens: () => pay(venue, cast, visit),
      })
    }
    // Jobs of the morning, such as looking for regulars who stay away, and those after closing.
    for (const time of ['11:00', '28:30']) story.push({ when: at(day, time), happens: () => venue.settle() })
  }
  story.sort((a, b) => a.when.getTime() - b.when.getTime())
  const played = story.filter((m) => m.when <= now)
  for (const [i, moment] of played.entries()) {
    venue.clock.moveTo(moment.when)
    await moment.happens()
    if (i > 0 && i % 1_000 === 0) say(`  ${i} of ${played.length} things have happened`)
  }
  venue.clock.moveTo(now)
  await venue.settle()
}
