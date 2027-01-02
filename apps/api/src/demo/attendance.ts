import { identityApi, type PulseAnswer, type PunchKind, peopleApi } from '@mubinflow/contracts'
import { Client } from '../platform/local-client.ts'
import type { Moment } from './service.ts'
import type { DemoClocker, DemoPerson } from './team.ts'
import { at, type DemoVenue, minutesAfter } from './venue.ts'

/** A shared screen by the staff door, where the team records its time. */
export class StaffDoor {
  readonly #venue: DemoVenue
  readonly #deviceToken: string

  private constructor(venue: DemoVenue, deviceToken: string) {
    this.#venue = venue
    this.#deviceToken = deviceToken
  }

  static async open(venue: DemoVenue): Promise<StaffDoor> {
    const { pairingCode } = await venue.owner.call(identityApi.createDevice, {
      body: { name: 'Staff door', kind: 'till' },
    })
    const { deviceToken } = await new Client(venue.app).call(identityApi.pairDevice, {
      body: { code: pairingCode },
    })
    return new StaffDoor(venue, deviceToken)
  }

  async #signIn(person: DemoPerson): Promise<Client> {
    const door = new Client(this.#venue.app, { deviceToken: this.#deviceToken })
    const { token } = await door.call(identityApi.pinLogin, {
      body: { userId: person.userId, pin: person.pin },
    })
    return new Client(this.#venue.app, {
      token,
      deviceToken: this.#deviceToken,
      branchId: this.#venue.branchId,
    })
  }

  async #press(person: DemoClocker, kind: PunchKind): Promise<void> {
    const client = await this.#signIn(person)
    await client.call(peopleApi.clock, { body: { kind, location: null } })
  }

  /** Says "I have read this" for one of the team. */
  read = async (person: DemoPerson, id: string): Promise<void> => {
    const client = await this.#signIn(person)
    await client.call(peopleApi.readAnnouncement, { params: { id } })
  }

  /** "How was your shift?", tapped on the way out. */
  async #answer(person: DemoPerson, answer: PulseAnswer): Promise<void> {
    const client = await this.#signIn(person)
    await client.call(peopleApi.answerPulse, { body: { answer } })
  }

  /** What one of the team does on their own page at the shared screen. */
  signedIn(person: DemoPerson): Promise<Client> {
    return this.#signIn(person)
  }

  /** One day's clocking: on time as a rule, now and then late, a break in the middle. */
  day(team: DemoClocker[], day: string): Moment[] {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    const date = Number(day.slice(8))
    return team.flatMap((person, i) => {
      if (person.restDay === weekday) return []
      const start = at(day, person.from)
      let end = at(day, person.to)
      if (end <= start) end = new Date(end.getTime() + 86_400_000)
      const late = (i * 7 + date) % 13 === 0 ? 18 : ((i + date) % 5) - 2
      const arrives = minutesAfter(start, late)
      const rest = minutesAfter(start, 4 * 60 + ((i * 11) % 30))
      const moment = (when: Date, kind: PunchKind): Moment => ({
        when,
        happens: () => this.#press(person, kind),
      })
      return [
        moment(arrives, 'in'),
        moment(rest, 'break_start'),
        moment(minutesAfter(rest, 60), 'break_end'),
        moment(minutesAfter(end, ((i + date) % 4) * 3), 'out'),
        // Most tap an answer on the way out. Fridays are hard more often than not.
        ...((i + date) % 4 === 0
          ? []
          : [
              {
                when: minutesAfter(end, 15),
                happens: () =>
                  this.#answer(person, weekday === 5 && i % 2 ? 'hard' : i % 5 ? 'good' : 'okay'),
              },
            ]),
      ]
    })
  }
}
