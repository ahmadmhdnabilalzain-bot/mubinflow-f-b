import type { Result } from '../../types.ts'
import type { Terminal, TerminalMaker } from '../types.ts'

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

const maker: TerminalMaker = {
  id: 'test',
  name: { en: 'Test terminal (no money moves)', ar: 'جهاز تجريبي (بدون أموال حقيقية)' },
  fields: [],
  reach: 'address',
  can: { sale: true, cancel: true, inquiry: true, refund: false, void: false, tip: false, preauth: false },
  confirmed: true,
  sources: ['Built in'],
  practice: true,
  connect: () => testTerminal(),
}
export default maker
