import { NotPrinted } from './printer.ts'
import type { Result } from './types.ts'

/** A card terminal. `reference` is the payment's own number: asking twice about it must not charge twice. */
export interface Terminal {
  sale(reference: string, amountFils: number): Promise<Result>
  cancel(reference: string): Promise<Result>
  inquire(reference: string): Promise<Result>
}

/**
 * For trying out without a terminal: an amount ending in 13 fils gets no answer, one ending in 51 is declined, anything
 * else is approved after a moment in which it can be cancelled. The same rules as the built-in one of the till.
 */
export function testTerminal(waitMs = 1_500): Terminal {
  const known = new Map<string, Result>()
  const waiting = new Map<string, () => void>()
  return {
    sale(reference, amountFils) {
      return new Promise((resolve) => {
        const end = (result: Result) => {
          clearTimeout(timer)
          waiting.delete(reference)
          known.set(reference, result)
          resolve(result)
        }
        const timer = setTimeout(() => {
          if (amountFils % 100 === 13) end({ result: 'unsure', error: 'no_answer' })
          else if (amountFils % 100 === 51) end({ result: 'declined' })
          else end({ result: 'approved', slip: `TEST-${reference.slice(-6)}` })
        }, waitMs)
        waiting.set(reference, () => end({ result: 'cancelled' }))
      })
    },
    async cancel(reference) {
      waiting.get(reference)?.()
      return { result: 'done' }
    },
    async inquire(reference) {
      const before = known.get(reference)
      // "unsure" again when the terminal itself does not know.
      return before && before.result !== 'unsure' ? before : { result: reference ? 'unsure' : 'done' }
    },
  }
}

/**
 * What N-Genius (Network International) calls the state of a payment, as its online API documents it. Prepared for their
 * terminal, whose own protocol is given out under contract and has not been seen: check this mapping against it.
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
  'The N-Genius terminal is not connected yet: it needs the interface from Network International'

export function terminalFor(provider: string | null, test: Terminal): Terminal {
  if (provider === 'test') return test
  // Nothing is sent, so nothing is charged.
  const refuse = async (): Promise<Result> => {
    throw new NotPrinted(NOT_CONNECTED)
  }
  return { sale: refuse, cancel: refuse, inquire: refuse }
}
