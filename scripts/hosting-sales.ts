/**
 * Rings up cash sales against a running installation until told to stop, and says whether any was refused. Used by
 * deploy/hosting/test.sh while a new version goes in: real orders, kitchen tickets, payments and invoices.
 *
 *   NODE_EXTRA_CA_CERTS=root.crt node scripts/hosting-sales.ts https://localhost /tmp/stop
 */

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  catalogApi,
  type Endpoint,
  identityApi,
  orderingApi,
  paymentsApi,
  type ResponseOf,
} from '@mubinflow/contracts'

const [base = 'https://localhost', stopFile = '/tmp/stop'] = process.argv.slice(2)
let cookie = ''
let branchId = ''

async function call<E extends Endpoint>(endpoint: E, body?: unknown, params: Record<string, string> = {}) {
  const path = endpoint.path.replace(/:(\w+)/g, (_, name: string) => params[name] ?? '')
  const response = await fetch(`${base}/api${path}`, {
    method: endpoint.method,
    headers: {
      cookie,
      ...(branchId ? { 'x-branch-id': branchId } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`${endpoint.method} ${path}: ${response.status} ${await response.text()}`)
  const set = response.headers.getSetCookie()
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ')
  return (await response.json()) as ResponseOf<E>
}

await call(identityApi.signUp, {
  companyName: 'Drill Kitchen',
  ownerName: 'Drill',
  email: `drill-${randomUUID()}@example.com`,
  password: 'correct horse battery',
  branch: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
})
const me = await call(identityApi.me)
branchId = me.branches[0]?.id ?? ''
const brandId = me.brands[0]?.id ?? ''
const menu = await call(catalogApi.createMenu, {
  brandId,
  name: 'Menu',
  nameAr: 'القائمة',
  channels: [],
  branchIds: null,
  schedule: null,
})
const section = await call(catalogApi.createSection, { name: 'All', nameAr: 'الكل' }, { id: menu.id })
const item = await call(catalogApi.createItem, {
  brandId,
  name: 'Tea',
  nameAr: 'شاي',
  description: '',
  descriptionAr: '',
  type: 'food',
  soldBy: 'portion',
  priceFils: 1_000,
  vatCategory: 'S',
  prepArea: 'kitchen',
  picture: null,
  allergens: [],
  allergensConfirmed: true,
  diets: [],
  tags: [],
  containsAlcohol: false,
  containsPork: false,
  minAge: null,
  calories: null,
  prepMinutes: null,
  barcode: null,
  sku: null,
  notInBranches: [],
  groupIds: [],
  comboSteps: [],
  sectionId: section.id,
})
await call(catalogApi.publishMenu, undefined, { id: menu.id })
await call(paymentsApi.openShift, { drawer: 'Drill', floatFils: 0 })

let sold = 0
const refused: string[] = []
let slowest = 0
async function till() {
  while (!existsSync(stopFile)) {
    const from = Date.now()
    try {
      const order = await call(orderingApi.openOrder, { channel: 'counter' })
      const full = await call(
        orderingApi.addLines,
        { lines: [{ menuItemId: item.id, qty: 1_000 }], send: true },
        { id: order.id },
      )
      await call(orderingApi.board)
      const check = full.checks[0]
      await call(
        paymentsApi.pay,
        { paymentId: randomUUID(), method: 'cash', amountFils: 1_000, tenderedFils: 1_000 },
        { id: check?.id ?? '' },
      )
      sold += 1
    } catch (error) {
      refused.push((error as Error).message.slice(0, 200))
    }
    slowest = Math.max(slowest, Date.now() - from)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
}
await Promise.all([till(), till(), till(), till()])
process.stdout.write(
  `${JSON.stringify({ sold, refused: refused.length, slowestSaleMs: slowest, first: refused.slice(0, 5), companyId: me.company.id })}\n`,
)
