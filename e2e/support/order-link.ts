import { execFileSync } from 'node:child_process'

/** The link a supplier was sent, read from what the server wrote: the practice sender delivers nothing. */
export function sentOrderLink(orderId: string): string {
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const out = execFileSync('psql', [
    `postgres://mubinflow:mubinflow@${host}/${db}`,
    '-tAc',
    `select body from purchasing.order_send where order_id = '${orderId.replace(/[^0-9a-f-]/gi, '')}'`,
  ]).toString()
  const path = /\/supplier-order\/[\w.-]+/.exec(out)?.[0]
  if (!path) throw new Error('No link was sent')
  return path
}
