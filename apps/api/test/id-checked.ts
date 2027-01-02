import { orderingApi } from '@mubinflow/contracts'
import type { Client } from './harness.ts'

/** Staff looked at an ID for this order. Until then nobody may send it alcohol. */
export const idChecked = (who: Client, orderId: string) =>
  who.call(orderingApi.idCheck, {
    params: { id: orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id', reason: null },
  })
