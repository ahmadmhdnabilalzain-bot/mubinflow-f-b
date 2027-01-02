import { reservationsApi } from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'
import { ApiError } from '../platform/local-client.ts'
import type { DemoGuest } from './guests.ts'
import { atTable, type House, type Moment, type Party, toGo } from './service.ts'
import { at, type DemoVenue, minutesAfter } from './venue.ts'

export interface Calendar {
  first: string
  today: string
  now: Date
  /** How many people come besides the regulars, compared with the usual. Tests need fewer. */
  crowd: number
}

const busy = (day: string) => [5, 6, 0].includes(new Date(`${day}T00:00:00Z`).getUTCDay())

/** When people come: a third for lunch, the rest in the evening. */
function arrival({ dice }: DemoVenue, day: string): Date {
  const quarter = dice.chance(0.33) ? 50 + dice.between(0, 10) : 74 + dice.between(0, 16)
  return at(day, `${Math.floor(quarter / 4)}:${(quarter % 4) * 15}`)
}

/** Somebody at the door who did not book. */
function walkIn(house: House, party: Party): Moment[] {
  const { crew } = house
  const host = crew.pick('host')
  return atTable(house, party, async () => {
    try {
      const seated = await (await crew.signIn(host)).call(reservationsApi.walkIn, {
        body: {
          partySize: party.size,
          ...(party.guest ? { name: party.guest.name, phone: party.guest.phone } : {}),
        },
      })
      return seated.tableIds
    } catch (error) {
      return fullHouse(error)
    }
  })
}

/** No table free: they go somewhere else. */
function fullHouse(error: unknown): null {
  if (!(error instanceof ApiError) || error.status >= 500) throw error
  return null
}

function visitors(
  house: House,
  guests: DemoGuest[],
  day: string,
  { first, today, crowd }: Calendar,
): Moment[] {
  const { venue } = house
  const { dice } = venue
  const coming: Party[] = []
  for (const [i, guest] of guests.entries()) {
    if (guest.habit) {
      const { every, usual, party, awaySince } = guest.habit
      const comes = (daysBetween(first, day) + i) % every === 0 && !dice.chance(0.1)
      if (comes && daysBetween(day, today) >= awaySince) {
        coming.push({ guest, size: party, arrives: arrival(venue, day), usual })
      }
    } else if (dice.chance(0.04 * crowd)) {
      coming.push({ guest, size: dice.between(1, 4), arrives: arrival(venue, day), usual: [] })
    }
  }
  const stranger = (size: number): Party => ({ guest: null, size, arrives: arrival(venue, day), usual: [] })
  const many = (from: number, to: number) => Math.round(dice.between(from, to) * crowd)
  for (let left = busy(day) ? many(16, 22) : many(8, 14); left > 0; left--) {
    coming.push(stranger(dice.between(1, 5)))
  }
  const away: Moment[] = []
  for (let left = many(3, 7); left > 0; left--) {
    away.push(...toGo(house, stranger(dice.between(1, 3)), dice.chance(0.5) ? 'takeaway' : 'own_delivery'))
  }
  return [...coming.flatMap((party) => walkIn(house, party)), ...away]
}

const TIMES = ['12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']
const WISHES = [
  { occasion: 'birthday', notes: 'Cake comes with them' },
  { notes: 'Window if possible' },
  { highChairs: 1 },
  { notes: 'Quiet table, business dinner' },
] as const

/** Books a table and plays what becomes of it. A full evening turns some away, as it should. */
function booking(house: House, guest: DemoGuest, day: string, booked: Date): Moment[] {
  const { venue, crew } = house
  const { dice, owner } = venue
  const time = dice.pick(TIMES)
  const arrives = at(day, time)
  const fate = dice.next()
  const size = guest.habit?.party ?? dice.between(2, 4)
  const host = crew.pick('host')
  let id: string | null = null
  const mark = async (action: 'arrive' | 'seat' | 'no_show' | 'cancel') =>
    id
      ? (await crew.signIn(host)).call(reservationsApi.setStatus, {
          params: { id },
          body: { action, ...(action === 'cancel' ? { reason: 'Change of plans' } : {}) },
        })
      : null
  const then = (when: Date, action: Parameters<typeof mark>[0]): Moment => ({
    when,
    happens: async () => {
      await mark(action)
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
            partySize: size,
            name: guest.name,
            phone: guest.phone,
            source: dice.chance(0.6) ? 'phone' : 'whatsapp',
            ...(dice.chance(0.3) ? dice.pick(WISHES) : {}),
          },
        })
        id = reservation.id
      } catch (error) {
        fullHouse(error)
      }
    },
  }
  if (fate < 0.08) return [made, then(minutesAfter(booked, 120), 'cancel')]
  if (fate < 0.14) return [made, then(minutesAfter(arrives, 35), 'no_show')]
  const here = minutesAfter(arrives, dice.between(-5, 15))
  const party: Party = { guest, size, arrives: minutesAfter(here, 3), usual: guest.habit?.usual ?? [] }
  return [
    made,
    then(here, 'arrive'),
    ...atTable(house, party, async () => (await mark('seat'))?.tableIds ?? null),
  ]
}

/** Plays every day from the first to now, in the order things happened, and books the days ahead. */
export async function playDays(
  house: House,
  guests: DemoGuest[],
  calendar: Calendar,
  /** What else happens on a day, away from the tables. */
  behind: (day: string) => Moment[],
  say: (text: string) => void,
): Promise<void> {
  const { first, today, now } = calendar
  const { venue } = house
  const { dice } = venue
  // Regulars who stopped coming do not book either.
  const bookers = guests.filter((g) => !g.habit?.awaySince)
  const booked = (day: string) => {
    const full = busy(day) ? 10 : 5
    return day === today ? full : Math.round(full * calendar.crowd)
  }
  const story: Moment[] = []
  for (let day = first; day <= addDays(today, 9); day = addDays(day, 1)) {
    const wanted = day > today ? 9 - daysBetween(today, day) : booked(day)
    for (let i = 0; i < wanted; i++) {
      const ahead = day === first ? 0 : 1
      const call = at(addDays(day, -ahead), `${dice.between(10, 11)}:${dice.between(0, 59)}`)
      // What is booked for next week was booked by now.
      story.push(...booking(house, dice.pick(bookers), day, call > now ? minutesAfter(now, -30 - i) : call))
    }
    if (day > today) continue
    story.push(...visitors(house, guests, day, calendar), ...behind(day))
    // Jobs of the morning, such as looking for regulars who stay away, and those after closing.
    for (const time of ['11:00', '28:30']) story.push({ when: at(day, time), happens: () => venue.settle() })
  }
  story.sort((a, b) => a.when.getTime() - b.when.getTime())
  const played = story.filter((m) => m.when <= now)
  for (const [i, moment] of played.entries()) {
    venue.clock.moveTo(moment.when)
    await moment.happens()
    await venue.deliver()
    if (i > 0 && i % 2_000 === 0) say(`  ${i} of ${played.length} things have happened`)
  }
  venue.clock.moveTo(now)
  await venue.settle()
}
