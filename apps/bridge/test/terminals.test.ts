import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NotPrinted } from '../src/printer.ts'
import { makers } from '../src/terminals/registry.ts'
import type { Terminal, TerminalMaker } from '../src/terminals/types.ts'
import type { StandIn } from './stand-ins/stand-in.ts'

/**
 * One contract for every card machine driver, against a stand-in for its maker. The stand-ins are written from the
 * same documents as the drivers: they prove how a driver behaves, not that the maker behaves so.
 */

const standIns = new Map<string, () => StandIn>()
for (const maker of makers) {
  if (maker.practice) continue
  const file = new URL(`./stand-ins/${maker.id}.ts`, import.meta.url)
  if (existsSync(file))
    standIns.set(maker.id, ((await import(file.href)) as { default: () => StandIn }).default)
}

const REFERENCE = '0192f0c1-0000-7000-8000-000000000001'

function setUp(maker: TerminalMaker, stand: StandIn) {
  const notes = new Map<string, string>()
  /** As after the bridge was restarted: a new driver with only what was written down. */
  const connect = (): Terminal =>
    maker.connect(
      { address: '', values: stand.values, testMode: true },
      {
        fetch: stand.fetch,
        sleep: async () => {},
        notes: { get: (k) => notes.get(k), set: (k, v) => void notes.set(k, v) },
        server: 'https://venue.example.com',
      },
    )
  return { terminal: connect(), connect }
}

describe.each(makers.filter((m) => !m.practice).map((m) => [m.id, m] as const))('%s', (id, maker) => {
  const fresh = () => {
    const make = standIns.get(id)
    if (!make) throw new Error(`No stand-in for ${id}: add apps/bridge/test/stand-ins/${id}.ts`)
    const stand = make()
    return { stand, ...setUp(maker, stand) }
  }

  it('says what it is, where it comes from and what it needs', () => {
    expect(maker.name.en).not.toBe('')
    expect(maker.name.ar).not.toBe('')
    expect(maker.sources.join()).toMatch(/20\d\d-\d\d-\d\d/)
    expect(maker.confirmed).toBe(false)
    expect(maker.can.sale && maker.can.inquiry).toBe(true)
    expect(maker.can.refund).toBe(Boolean(fresh().terminal.refund))
  })

  // Tap's answer for a machine has no confirmed field for the card.
  it.runIf(id !== 'tap')('names the card that paid', async () => {
    const said = await fresh().terminal.sale(REFERENCE, 11_900)
    expect(said.card).toEqual({ brand: 'visa', country: id === 'adyen' ? '784' : 'AE' })
  })

  it('charges once and says approved, with what is needed to find the payment again', async () => {
    const { stand, terminal } = fresh()
    const said = await terminal.sale(REFERENCE, 11_900)
    expect(said).toMatchObject({ result: 'approved', slip: expect.any(String) })
    expect(stand.charges).toBe(1)
  })

  it('says declined when the card is turned down', async () => {
    const { stand, terminal } = fresh()
    stand.card = 'decline'
    await expect(terminal.sale(REFERENCE, 11_900)).resolves.toMatchObject({ result: 'declined' })
    expect(stand.charges).toBe(0)
  })

  it('asks what happened when the answer is lost, and never charges twice', async () => {
    const { stand, terminal, connect } = fresh()
    stand.loseAnswer = true
    const said = await terminal.sale(REFERENCE, 11_900)
    // Charged: anything but "approved" or "unsure" would let the cashier charge again.
    expect(['approved', 'unsure']).toContain(said.result)
    stand.loseAnswer = false
    const later = await connect().inquire(REFERENCE)
    expect(['approved', 'unsure']).toContain(later.result)
    expect(stand.charges).toBe(1)
  })

  it('never says declined or cancelled about a payment it knows nothing of', async () => {
    const { terminal } = fresh()
    await expect(terminal.inquire('never-made')).resolves.toMatchObject({ result: 'unsure' })
  })

  it('says nothing was charged when the maker cannot be reached at all', async () => {
    const { stand, terminal } = fresh()
    stand.down = true
    const said = await terminal.sale(REFERENCE, 11_900).then(
      (result) => result.result,
      (error) => (error instanceof NotPrinted ? 'not_sent' : 'threw'),
    )
    expect(['not_sent', 'unsure']).toContain(said)
    expect(stand.charges).toBe(0)
  })

  it('can stop a payment that is waiting for the card', async () => {
    const { stand, terminal } = fresh()
    stand.card = 'wait'
    const paying = terminal.sale(REFERENCE, 11_900)
    // The sale is with the machine once the maker has it.
    await new Promise((resolve) => setImmediate(resolve))
    await terminal.cancel(REFERENCE)
    expect(['cancelled', 'unsure']).toContain((await paying).result)
    expect(stand.charges).toBe(0)
  })

  it('refunds what it took, where it can', async () => {
    const { terminal } = fresh()
    const sale = await terminal.sale(REFERENCE, 11_900)
    if (!terminal.refund) return
    await expect(terminal.refund('refund-1', sale.slip ?? '', 500)).resolves.toMatchObject({
      result: 'approved',
    })
  })
})

describe('tap, asked a second time after a lost answer', () => {
  it('does not call it refused when the second try is turned away: the first may have arrived', async () => {
    const maker = makers.find((m) => m.id === 'tap') as TerminalMaker
    let calls = 0
    const send = (async () => {
      calls += 1
      if (calls === 1) throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })
      return new Response('{}', { status: 400 })
    }) as unknown as typeof fetch
    const stand = standIns.get('tap')?.() as StandIn
    const terminal = setUp(maker, { ...stand, fetch: send }).terminal
    await expect(terminal.sale(REFERENCE, 11_900)).resolves.toMatchObject({ result: 'unsure' })
  })
})
