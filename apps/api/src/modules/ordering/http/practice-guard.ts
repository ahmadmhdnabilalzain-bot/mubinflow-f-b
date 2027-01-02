import type { Endpoint } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { isPractising } from '../application/practice.ts'

/**
 * For modules whose records, card holds and postings are all real: somebody practising may look at them and change
 * nothing. except: operations that do no more than make an order, which is then a practice order.
 */
export const lookOnlyWhilePractising = (
  implement: Implement,
  except: readonly Endpoint[] = [],
): Implement => {
  const guarded = ((endpoint: Endpoint, handler: (ctx: Ctx, input: unknown) => unknown) =>
    (implement as (e: Endpoint, h: typeof handler) => void)(
      endpoint,
      endpoint.method === 'GET' || except.includes(endpoint)
        ? handler
        : async (ctx, input) => {
            if (await isPractising(ctx)) {
              throw conflict('practice_not_here', 'Not in practise mode. End practising first')
            }
            return handler(ctx, input)
          },
    )) as Implement
  // Nobody practising is behind a public address: guests and other companies use those.
  guarded.public = implement.public
  return guarded
}
