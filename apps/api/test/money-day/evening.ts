import { devicesApi, identityApi, orderingApi, paymentsApi, phoneOrderApi } from '@mubinflow/contracts'
import { vi } from 'vitest'
import aani from '../../src/modules/payments/standins/aani.ts'
import type { StandinWorld } from '../../src/modules/payments/standins/kit.ts'
import tabby from '../../src/modules/payments/standins/tabby.ts'
import { openBill } from '../guest-fixture.ts'
import { Client } from '../harness.ts'
import { payOnline } from '../payments-fixture.ts'
import type { Random } from './random.ts'
import type { DayTools, Venue } from './venue.ts'

/**
 * The ways of paying a busy evening adds to a trading day: the card machine the till sends to, the code on the bill,
 * Tabby and Aani, and a network that drops: answers are lost, messages do not arrive, and everything is tried again.
 */

export interface Evening {
  /** What was lost on the way, to show that the evening was as bad as meant. */
  drops: Record<string, number>
  close(): void
}

export async function busyEvening(venue: Venue, rng: Random): Promise<Evening> {
  const { t, company, till } = venue
  const drops: Record<string, number> = {}
  const dropped = (what: string) => {
    drops[what] = (drops[what] ?? 0) + 1
  }

  // The answer of a money request is lost, and the screen sends the same request again, with the same numbers in it.
  const real = till.call.bind(till)
  till.call = (async (endpoint: Parameters<typeof real>[0], options: Parameters<typeof real>[1] = {}) => {
    const money = endpoint.method !== 'GET' && endpoint.path.startsWith('/payments/')
    // A drawer movement has no number of its own: its screen keeps one key until it goes through.
    const keyed = endpoint.path === '/payments/drawer' ? { ...options, idempotencyKey: rng.id() } : options
    const answer = await real(endpoint, keyed)
    if (money && rng.chance(0.25)) {
      dropped('answer to the till')
      // A second try may be refused, as for a shift already closed: what counts is what the figures say.
      await real(endpoint, keyed).catch(() => undefined)
    }
    return answer
  }) as typeof till.call

  // Tabby and Aani as their stand-ins play them, over a line that is sometimes down.
  const worlds: { tabby: StandinWorld; aani: StandinWorld } = { tabby: tabby.open(), aani: aani.open() }
  const net = globalThis.fetch
  let lineDown = false
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const world = url.startsWith('https://api.tabby.ai')
      ? worlds.tabby
      : url.includes('ngenius') || url.includes('/aani')
        ? worlds.aani
        : null
    if (!world) return net(input, init)
    if (lineDown) {
      dropped('payment company unreachable')
      throw new TypeError('fetch failed')
    }
    return world.send(input as string, init)
  })
  await till.call(paymentsApi.saveGateway, {
    body: { provider: 'tabby', testMode: true, fields: tabby.values },
  })
  await till.call(paymentsApi.saveGateway, {
    body: { provider: 'aani', testMode: true, fields: aani.values },
  })

  // A card machine on the till, and the program that talks to it.
  await till.call(devicesApi.addPeripheral, {
    body: { kind: 'terminal', name: 'Front', connection: 'test', provider: 'test', routes: [] },
  })
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Back office PC', kind: 'bridge' },
    branchId: company.branchId,
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const bridge = new Client(t.app, { deviceToken })

  const terminal = async (mode: 'manual' | 'connected') => {
    const { settings } = await till.call(paymentsApi.till)
    await till.call(paymentsApi.saveTillSettings, { body: { ...settings, terminal: mode } })
  }
  const view = (id: string) => till.call(paymentsApi.check, { params: { id } })

  /** The machine does what it is given, and what it says may get lost or arrive twice. */
  const machine = async (answer: 'approved' | 'declined' | 'unsure') => {
    const { jobs } = await bridge.call(devicesApi.bridgeJobs)
    for (const job of jobs) {
      const say = () =>
        bridge.call(devicesApi.bridgeResult, {
          params: { id: job.id },
          body: { result: answer, ...(answer === 'approved' ? { slip: `S-${job.id.slice(-6)}` } : {}) },
        })
      await say()
      if (rng.chance(0.2)) {
        dropped('answer to the bridge')
        await say()
      }
    }
    await t.drainEvents()
    return jobs.length
  }

  /** Nobody leaves without paying: what the new ways left open is paid as on any day. */
  const payOff = async ({ settle, invoices }: DayTools, checkId: string) => {
    if ((await view(checkId)).freeFils > 0) await settle(checkId)
    const { invoiceId } = await view(checkId)
    if (invoiceId && !invoices.includes(invoiceId)) invoices.push(invoiceId)
  }

  /** Each open bill of an order goes to the card machine. */
  const onTheMachine = async (day: DayTools) => {
    const { order, record, note, tip } = day
    const full = await order()
    await terminal('connected')
    for (const { id: checkId } of full.checks.filter((c) => c.status === 'open')) {
      const open = (await view(checkId)).freeFils
      if (open <= 0) continue
      const paymentId = rng.id()
      const tipFils = tip()
      const body = { paymentId, amountFils: open, tipFils }
      await till.call(paymentsApi.startCard, { params: { id: checkId }, body })
      await till.call(paymentsApi.sendToTerminal, { params: { id: paymentId } })
      const roll = rng.between(1, 10)
      if (roll <= 6) {
        await machine('approved')
        record('card', open, tipFils)
        note(`machine took ${open}`)
      } else if (roll === 7) {
        await machine('declined')
        note('machine declined')
      } else {
        // The answer is lost. The machine is asked by itself; it may know, or a person looks at its slip.
        dropped('answer of the card machine')
        await machine('unsure')
        const known = roll === 8 ? 'approved' : roll === 9 ? 'declined' : 'unsure'
        await machine(known)
        if (known === 'approved') {
          record('card', open, tipFils)
          note(`machine took ${open}, learned by asking`)
        } else if (known === 'unsure') {
          await till.call(paymentsApi.resolve, {
            params: { id: paymentId },
            body: { decision: 'taken', reason: 'The slip says approved' },
          })
          record('card', open, tipFils)
          note(`${open} recorded by hand`)
          // Asked once more, the machine agrees or still cannot say.
          await machine(rng.chance(0.5) ? 'approved' : 'unsure')
        }
      }
    }
    await terminal('manual')
    await t.drainEvents()
    for (const { id } of full.checks.filter((c) => c.status === 'open')) await payOff(day, id)
  }

  /** The guest pays from the code on the bill: by card, Tabby or Aani; the word of the company may not arrive. */
  const byTheCode = async (day: DayTools) => {
    const { order, record, note, tip } = day
    const full = await order()
    for (const { id: checkId } of full.checks.filter((c) => c.status === 'open')) {
      const way = rng.pick(['card', 'card', 'tabby', 'aani'] as const)
      for (let go = 0; go < 3; go++) {
        const { url, openFils } = await till.call(orderingApi.payQr, { params: { id: checkId } })
        if (!url || openFils < 500) break
        const phone = await openBill(t, url.split('/bill/')[1] ?? '')
        const share = go === 0 && way === 'card' && rng.chance(0.3) ? Math.ceil(openFils / 2) : openFils
        const tipFils = tip()
        const body = {
          tipFils,
          language: 'en' as const,
          amountFils: share,
          payer: rng.id(),
          ...(way === 'card' ? {} : { provider: way, phone: '0501234567' }),
        }
        const { paymentId, payUrl } = await phone.call(phoneOrderApi.payBill, { body })
        if (way === 'card') {
          if (rng.chance(0.25)) {
            // The company took the money, and its message never arrived.
            dropped('message of the payment company')
            await t.as(company, (ctx) =>
              ctx.tx
                .updateTable('payments.testSession')
                .set({ state: 'paid' })
                .where('id', '=', paymentId)
                .execute(),
            )
          } else await payOnline(t, payUrl)
        } else {
          const { providerRef } = await t.as(company, (ctx) =>
            ctx.tx
              .selectFrom('payments.attempt')
              .select('providerRef')
              .where('id', '=', paymentId)
              .executeTakeFirstOrThrow(),
          )
          worlds[way].pay(providerRef as string)
          if (rng.chance(0.3)) {
            // The first time anybody asks, there is no line.
            lineDown = true
            t.clock.advance({ minutes: 1 })
            await phone.call(phoneOrderApi.checkPayment, { body: { paymentId } })
            lineDown = false
          }
        }
        // Asked again, by the guest's phone, until it is known.
        t.clock.advance({ minutes: 1 })
        const said = await phone.call(phoneOrderApi.checkPayment, { body: { paymentId } })
        await t.drainEvents()
        if (said.state !== 'paid') throw new Error(`The ${way} payment is ${said.state}`)
        record('online', share, tipFils)
        note(`${way} by the code: ${share}`)
        if (share === openFils) break
      }
      await payOff(day, checkId)
    }
  }

  venue.extra = (day) => [
    [20, () => onTheMachine(day)],
    [20, () => byTheCode(day)],
  ]
  return { drops, close: () => spy.mockRestore() }
}
