import { ConsumerNotice } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'

/** The branch's words to its guests. Ordering writes them; booking pages and printed menus read them too. */
export const CONSUMER_NOTICE = 'consumer.notice'

export const consumerNotice = (ctx: Ctx): Promise<ConsumerNotice> =>
  ctx.setting(CONSUMER_NOTICE, ConsumerNotice, ConsumerNotice.parse({}))
