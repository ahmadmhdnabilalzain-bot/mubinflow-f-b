import { identityApi } from '@mubinflow/contracts'
import { Client } from '../platform/local-client.ts'
import type { DemoPerson, DemoTeam } from './team.ts'
import type { DemoVenue } from './venue.ts'

const SHIFT_MS = 12 * 3_600_000

/** The team at work: everybody signs in on the shared till with their PIN, once per shift. */
export class Crew {
  readonly #venue: DemoVenue
  readonly #deviceToken: string
  readonly #people: DemoPerson[]
  readonly #signedIn = new Map<string, { client: Client; since: number }>()

  private constructor(venue: DemoVenue, deviceToken: string, people: DemoPerson[]) {
    this.#venue = venue
    this.#deviceToken = deviceToken
    this.#people = people
  }

  static async open(venue: DemoVenue, team: DemoTeam): Promise<Crew> {
    const { pairingCode } = await venue.owner.call(identityApi.createDevice, {
      body: { name: 'Till', kind: 'till' },
    })
    const { deviceToken } = await new Client(venue.app).call(identityApi.pairDevice, {
      body: { code: pairingCode },
    })
    return new Crew(venue, deviceToken, team.people)
  }

  /** Somebody who does this job, the same person for all they do at a table. */
  pick(role: DemoPerson['role']): DemoPerson {
    return this.#venue.dice.pick(this.#people.filter((p) => p.role === role))
  }

  async signIn(person: DemoPerson): Promise<Client> {
    const now = this.#venue.clock.now().getTime()
    const before = this.#signedIn.get(person.userId)
    if (before && now - before.since < SHIFT_MS) return before.client
    const till = new Client(this.#venue.app, { deviceToken: this.#deviceToken })
    const { token } = await till.call(identityApi.pinLogin, {
      body: { userId: person.userId, pin: person.pin },
    })
    const client = new Client(this.#venue.app, {
      token,
      deviceToken: this.#deviceToken,
      branchId: this.#venue.branchId,
    })
    this.#signedIn.set(person.userId, { client, since: now })
    return client
  }
}
