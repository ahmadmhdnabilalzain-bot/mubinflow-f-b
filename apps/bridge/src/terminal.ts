import { NotPrinted } from './printer.ts'
import { testTerminal } from './terminals/makers/test.ts'
import { makerNamed } from './terminals/registry.ts'
import type { MachineSetup, Terminal, TerminalDeps } from './terminals/types.ts'
import type { Result } from './types.ts'

export type { Terminal } from './terminals/types.ts'
export { testTerminal }

/**
 * What N-Genius (Network International) calls the state of a payment, as its online API documents it. Their terminal's
 * own protocol is given out under contract and has not been seen: nothing is sent to one.
 */
export function ngeniusResult(state: string, reference?: string): Result {
  switch (state.toUpperCase()) {
    case 'AUTHORISED':
    case 'CAPTURED':
    case 'PURCHASED':
      return { result: 'approved', ...(reference ? { slip: reference } : {}) }
    case 'FAILED':
    case 'DECLINED':
      return { result: 'declined' }
    case 'CANCELLED':
    case 'REVERSED':
      return { result: 'cancelled' }
    default:
      // STARTED, AWAIT_3DS, PENDING and anything new: a person checks.
      return { result: 'unsure', error: `state_${state}`.slice(0, 100) }
  }
}

const NOT_CONNECTED =
  'The N-Genius terminal is not connected: it needs the interface from Network International'

/** A machine of no known kind: nothing is sent, so nothing is charged. */
const unknown = (provider: string | null): Terminal => {
  const refuse = async (): Promise<never> => {
    throw new NotPrinted(
      provider === 'ngenius'
        ? NOT_CONNECTED
        : `This bridge cannot reach a card machine of kind ${provider}. Update the bridge`,
    )
  }
  return { sale: refuse, cancel: refuse, inquire: refuse }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const known = new Map<string, Terminal>()

/** The driver for one machine as the server describes it. `test` is the practice machine, which remembers. */
export function terminalFor(
  provider: string | null,
  setup: MachineSetup,
  test: Terminal,
  /** Where this bridge keeps what it must remember, and its server. */
  here?: { notes: TerminalDeps['notes']; server: string },
): Terminal {
  if (provider === 'test') return test
  const maker = provider ? makerNamed(provider) : undefined
  if (!maker) return unknown(provider)
  const key = JSON.stringify([provider, setup, here?.server])
  const before = known.get(key)
  if (before) return before
  const forgetful = new Map<string, string>()
  const made = maker.connect(setup, {
    fetch,
    sleep,
    notes: here?.notes ?? { get: (k) => forgetful.get(k), set: (k, v) => void forgetful.set(k, v) },
    server: here?.server ?? '',
  })
  known.set(key, made)
  return made
}
