import * as contracts from '@mubinflow/contracts'
import { type Endpoint, identityApi, purchasingApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { withSystem } from '../../src/platform/db.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'
import { seedMenu } from '../menu-fixture.ts'

/**
 * Every address the server answers, tried by people who have no business there. The list comes from the contracts, so a
 * new endpoint is covered the day it is written.
 */

/** Addresses with no contract, each with what guards it. A new one fails this file until it is listed here. */
const WITHOUT_CONTRACT = [
  'GET /api/health', // says nothing about anybody
  // The public API: an API key with its scope, see public-api.test.ts. The description is for anybody.
  'GET /api/v1',
  'GET /api/v1/openapi.json',
  'GET /api/v1/menu',
  'PUT /api/v1/menu/items/:id/availability',
  'GET /api/v1/orders',
  'GET /api/v1/orders/:id',
  'POST /api/v1/orders',
  // The venue's own assistant: an API key, and no web page (modules/integrations/http/mcp.ts).
  'GET /api/mcp',
  'POST /api/mcp',
  'GET /api/v1/invoices',
  'GET /api/v1/payments',
  'GET /api/v1/stock',
  'GET /api/v1/guests',
  'GET /api/ready',
  'GET /api/openapi.json', // the list of operations, which the product publishes
  'POST /api/files', // signed in, see files.test.ts
  'GET /api/files/:id', // own company, or public
  'GET /api/live', // signed in
  'POST /api/sync/node/pair', // one-time code, rate limited
  'POST /api/sync/node/hello', // the venue server's token, see sync/hostile-server.test.ts
  'GET /api/sync/node/copy',
  'GET /api/sync/node/pull',
  'POST /api/sync/node/push',
  'POST /api/sync/node/recover', // the venue server's token, only when the cloud asked, see sync/certificate.test.ts
  'POST /api/sync/node/recovered',
  'POST /api/sync/node/certificate',
  'POST /api/sync/node/live',
  'GET /api/sync/node/line',
  'POST /api/sync/node/files/missing',
  'GET /api/sync/node/files/:id',
  'POST /api/sync/node/files/:id',
  'GET /api/payments/webhooks/:id', // signed by the payment company, or asked about at that company
  'POST /api/payments/webhooks/:id',
  'GET /api/payments/pay-page/:id/:key', // the guest's own payment page, by a key only they were given
  'GET /api/payments/return/:id/:key', // where a payment company sends the guest back; nothing it brings is believed
  'POST /api/payments/return/:id/:key',
  'GET /api/payments/test-pay/:id', // the pretend gateway, refused in production
  'POST /api/payments/test-pay/:id',
  'GET /api/inbox/whatsapp/:id', // Meta's handshake with the account's own token
  'POST /api/inbox/whatsapp/:id', // signed by Meta
  'POST /api/inbox/phone/:id', // signed by the phone system
  'POST /api/inbox/voice/:id', // signed by the telephone service
  'POST /api/channels/webhook/:appId', // signed by the delivery app
  'GET /api/guest/app/:branchId/manifest.webmanifest', // public, as the shop page itself
  'GET /api/guest/app/:branchId/icon-:size.png', // public, as the shop page itself
  'POST /api/reservations/channel/:channelId/:operation', // signed by the booking site
  'GET /api/library/pictures/:key', // drawings that are the same for everybody
  'GET /api/public/dealroom/:token/documents/:id', // a link of the sale folder that has not ended, and only its own files
  'GET /api/operator/export', // signed in with its permission, never for support
  'POST /api/purchasing/public/portal/:token/file', // the secret in the supplier's link
]

const endpoints = Object.entries(contracts)
  .filter(([name]) => name.endsWith('Api'))
  .flatMap(([, api]) => Object.values(api as Record<string, Endpoint>))
  .filter((e) => typeof e?.path === 'string' && e.method)

const named = (e: Endpoint) => `${e.method} ${e.path}`
const OPEN = ['public']
const NOT_A_PERMISSION = ['public', 'session', 'guest', 'device', 'operator']
const signedIn = endpoints.filter((e) => !OPEN.includes(e.access))
const permitted = endpoints.filter((e) => !NOT_A_PERMISSION.includes(e.access))
const inBranch = signedIn.filter((e) => e.scope === 'branch' && !['guest', 'device'].includes(e.access))

let t: TestApp
let mine: TestCompany
let theirs: TestCompany
let secondBranch = ''
const SECRET = 'Zanzibar'

beforeAll(async () => {
  t = await createTestApp()
  mine = await t.company()
  theirs = await t.company()
  secondBranch = (
    await mine.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'AUH', venueTypes: ['cafe'] },
    })
  ).id
  await seedMenu(t, mine)
  await mine.owner.call(purchasingApi.saveSupplier, {
    params: { id: crypto.randomUUID() },
    body: { name: `${SECRET} Foods` },
  })
  await mine.owner.call(identityApi.createUser, {
    body: { name: `${SECRET} Person`, roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }] },
  })
})
afterAll(() => t.close())

/** Calls the address as it is, with made up ids where it wants some, and gives back the answer's status. */
async function status(
  endpoint: Endpoint,
  headers: Record<string, string> = {},
  id: () => string = () => crypto.randomUUID(),
) {
  const url = `/api${endpoint.path.replace(/:\w+/g, id)}`
  const response = await t.app.http.inject({
    method: endpoint.method,
    url,
    headers,
    ...(endpoint.method === 'GET' || endpoint.method === 'DELETE' ? {} : { payload: {} }),
  })
  return { status: response.statusCode, body: response.body }
}
const bearer = (client: Client, branchId?: string) => ({
  authorization: `Bearer ${client.token}`,
  ...(branchId ? { 'x-branch-id': branchId } : {}),
})

/** Those the test got wrong, so that one run names all of them. */
async function failing(list: Endpoint[], check: (e: Endpoint) => Promise<string | null>): Promise<string[]> {
  const wrong: string[] = []
  for (const endpoint of list) {
    const problem = await check(endpoint)
    if (problem) wrong.push(`${named(endpoint)}: ${problem}`)
  }
  return wrong
}

/** A person who holds the given rights in one branch only, or none anywhere. */
async function someone(permissions: string[], branchId: string | null) {
  const roleId = crypto.randomUUID()
  await mine.owner.call(identityApi.saveRole, {
    params: { id: roleId },
    body: { name: `Role ${roleId.slice(0, 8)}`, permissions },
  })
  const email = `${roleId}@example.com`
  await mine.owner.call(identityApi.createUser, {
    body: {
      name: `Somebody ${roleId}`,
      email,
      password: 'correct horse battery',
      roles: [{ branchId, builtinRole: null, roleId }],
    },
  })
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('no session')
  return new Client(t.app, { token: login.token })
}

describe('every address', () => {
  it('either belongs to a contract or is listed with its guard', () => {
    const known = new Set([...endpoints.map((e) => `${e.method} /api${e.path}`), ...WITHOUT_CONTRACT])
    expect(t.app.routes.map((r) => `${r.method} ${r.url}`).filter((r) => !known.has(r))).toEqual([])
  })

  it('that is not public refuses a stranger', async () => {
    expect(
      await failing(signedIn, async (e) => {
        const answer = await status(e, { 'x-branch-id': mine.branchId })
        return answer.status === 401 ? null : `${answer.status}`
      }),
    ).toEqual([])
  })

  it('that needs a permission refuses a person who has none', async () => {
    const nobody = await someone([], null)
    expect(
      await failing(permitted, async (e) => {
        const answer = await status(e, bearer(nobody, mine.branchId))
        // A branch endpoint may say first that this branch does not exist for them.
        const refused = answer.status === 403 || (answer.status === 404 && e.scope === 'branch')
        return refused ? null : `${answer.status} ${answer.body.slice(0, 80)}`
      }),
    ).toEqual([])
  })

  it('of a branch is closed to another company', async () => {
    expect(
      await failing(inBranch, async (e) => {
        const answer = await status(e, bearer(theirs.owner, mine.branchId))
        return answer.status === 404 ? null : `${answer.status} ${answer.body.slice(0, 80)}`
      }),
    ).toEqual([])
  })

  it('of a branch is closed to somebody who holds every right in another branch', async () => {
    const all = permitted.map((e) => e.access)
    const other = await someone([...new Set(all)], secondBranch)
    expect(
      await failing(inBranch, async (e) => {
        const answer = await status(e, bearer(other, mine.branchId))
        return [403, 404].includes(answer.status) ? null : `${answer.status} ${answer.body.slice(0, 80)}`
      }),
    ).toEqual([])
  })

  it('tells the screens which rights reach what all branches share', async () => {
    const other = await someone(['catalog.manage_menu'], secondBranch)
    const me = await other.call(identityApi.me)
    expect([me.wholeCompany, me.branchPermissions[secondBranch]]).toEqual([[], ['catalog.manage_menu']])
    const both = await mine.owner.call(identityApi.me)
    expect(both.wholeCompany).toContain('catalog.manage_menu')
  })

  it('that is about the whole company is closed to somebody with rights in one branch', async () => {
    const other = await someone([...new Set(permitted.map((e) => e.access))], secondBranch)
    const whole = permitted.filter((e) => e.wholeCompany)
    expect(whole.length).toBeGreaterThan(40)
    expect(
      await failing(whole, async (e) => {
        const answer = await t.app.http.inject({
          method: e.method,
          url: `/api${e.path.replace(/:\w+/g, () => crypto.randomUUID())}`,
          headers: bearer(other),
          ...(e.method === 'GET' || e.method === 'DELETE' ? {} : { payload: {} }),
        })
        // Input may be refused first, but the answer is never a success and never a server error.
        return [403, 422].includes(answer.statusCode) ? null : `${answer.statusCode}`
      }),
    ).toEqual([])
  })

  it('never shows one company the records of another, whatever id is put in it', async () => {
    const { rows: tables } = await t.app.services.pool.query<{ name: string }>(
      'select table_name as name from platform.table_registry',
    )
    const ids: string[] = [mine.companyId, mine.branchId]
    for (const { name } of tables) {
      const { rows } = await withSystem(t.app.services.db, (tx) =>
        sql<{
          id: string
        }>`select id from ${sql.table(name)} where company_id = ${mine.companyId} limit 1`.execute(tx),
      )
      ids.push(...rows.map((r) => r.id))
    }
    const reads = signedIn.filter(
      (e) => e.method === 'GET' && !['guest', 'device', 'operator'].includes(e.access),
    )
    expect(
      await failing(reads, async (e) => {
        for (const id of e.path.includes(':') ? ids : [crypto.randomUUID()]) {
          const answer = await status(e, bearer(theirs.owner, theirs.branchId), () => id)
          if (answer.body.includes(SECRET)) return `shows it with ${id}`
          if (answer.status >= 500) return `breaks with ${id}: ${answer.body.slice(0, 80)}`
        }
        return null
      }),
    ).toEqual([])
    // Every address with an id of every table: the work grows with both.
  }, 120_000)
})

describe('every table', () => {
  it('that holds records of companies keeps them apart by itself', async () => {
    const { rows } = await t.app.services.pool.query<{ name: string }>(`
      select n.nspname || '.' || c.relname as name
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'public')
        and not c.relrowsecurity`)
    // These hold no company's records: guessing counters and facts about the server itself.
    expect(rows.map((r) => r.name).sort()).toEqual([
      'identity.login_attempt',
      'platform.cloud_column',
      'platform.node',
      'platform.table_registry',
      // Which minutes the server was running: a fact about the machine.
      'upkeep.beat',
    ])
  })

  it('cannot be read around by the account the server uses', async () => {
    const { rows } = await t.app.services.pool.query(`
      select r.rolsuper, r.rolbypassrls,
        (select count(*)::int from pg_class c where c.relowner = r.oid and c.relkind in ('r', 'p')) as owned
      from pg_roles r where r.rolname = current_user`)
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false, owned: 0 }])
  })

  it('keeps secrets as fingerprints or encrypted, except those listed with their reason', async () => {
    const { rows } = await t.app.services.pool.query<{ name: string }>(`
      select table_schema || '.' || table_name || '.' || column_name as name from information_schema.columns
      where table_schema not in ('pg_catalog', 'information_schema')
        and column_name ~ '(secret|token|password|iban|passport|card|link_key|pin_)'
        and column_name !~ '(_hash|_sealed|^sealed_)' and data_type = 'text'
      order by 1`)
    expect(rows.map((r) => r.name)).toEqual([
      'channels.delivery.tracking_token', // the guest's link, sent again and shown to the driver, only shows the way
      'floor.dining_table.qr_token', // printed on the table, and replaced there
      'guests.guest.unsubscribe_token',
      'guests.subscription.token', // the guest's own link to pause or end it, shown again by the till // sent in every marketing message, and only unsubscribes
      'identity.app_user.totp_secret', // encrypted with the company's key before it is stored
      'inbox.account.verify_token', // typed into Meta's page by the owner, only proves who set the address
      'nightlife.comp.token_code', // printed on a drink token, good for one night, taken once by staff who may comp
      'operator.staff.totp_secret', // encrypted with the server's key before it is stored
      // "visa" and the like, and whether the card is from the UAE: nothing of the card itself
      'payments.attempt.card_area',
      'payments.attempt.card_scheme',
      'payments.gateway_event.card_area',
      'payments.gateway_event.card_scheme',
      'payments.payment.card_area',
      'payments.payment.card_scheme',
      'reservations.reservation.link_key', // part of the link in the confirmation, shown again with each message
    ])
  })
})

/**
 * Changes that are not tied to one branch and do not ask for the right in all of them, each group with what keeps
 * somebody with one branch out of the others. A new one fails this test until somebody has looked at it: give it
 * wholeCompany in its contract, or list it here with its reason.
 */
const ONE_BRANCH_MAY_CALL: Record<string, readonly string[]> = {
  'the guest book is one for the company, and serving a guest is work of every branch': [
    'POST /guests',
    'PUT /guests/:id',
    'PUT /guests/:id/allergies',
    'PUT /guests/:id/marketing',
    'PUT /guests/:id/status',
    'POST /guests/slipping/:id',
    // A guest belongs to the company, and so does why they stopped coming.
    'POST /guests/slipping/:id/ask',
    'POST /guests/slipping/:id/why',
    // A guest belongs to the company, and so does the limit on calling them.
    'POST /guests/:id/calls',
    'PUT /guests/:id/children/:childId',
    'DELETE /guests/:id/children/:childId',
    'POST /guests/:id/children/withdraw',
    'POST /guests/calls/:id/outcome',
    'POST /guests/credit',
    'POST /guests/credit/check',
    'POST /guests/segments/count',
    'POST /guests/feedback/:id',
  ],
  'the use case checks the branch of the person or record': [
    'POST /operator/rules-for-me/:id/read',
    'POST /insights/cameras/open',
    // Each checks the right in the branch of the entry, or in all branches for one that is for all.
    'PUT /insights/changes/:id',
    'DELETE /insights/changes/:id',
    'PUT /insights/town/:id',
    'DELETE /insights/town/:id',
    'PUT /insights/neighbours/:id',
    'DELETE /insights/neighbours/:id',
    'POST /guests/feedback/:id/charge',
    'POST /guests/feedback/:id/draft',
    'POST /guests/feedback/:id/reply',
    'PUT /public-page-settings/:branchId',
    'POST /identity/users',
    'POST /identity/users/:id/cards',
    'DELETE /identity/cards/:id',
    'PUT /identity/users/:id',
    'PUT /identity/roles/:id',
    'PUT /inbox/accounts/:branchId',
    'DELETE /inbox/accounts/:branchId/:channel',
    'POST /ledger/accounts',
    'POST /ledger/month-end/accruals',
    'POST /ledger/journal',
    'POST /ledger/journal/:id/reverse',
    'PUT /ledger/lock',
    'POST /ledger/expenses',
    'POST /ledger/expenses/:id/cancel',
    'POST /ledger/recurring',
    'POST /ledger/recurring/:id/stop',
    'POST /ledger/transfers',
    'POST /ledger/payments',
    'POST /ledger/cheques',
    'POST /ledger/cheques/:id/:action',
    'POST /ledger/bank/import',
    'POST /ledger/bank/:id/match',
    'DELETE /ledger/bank/:id/match',
    'PUT /ledger/settings',
    'PUT /ledger/budget',
    'PUT /people/announcements/:id',
    'POST /people/announcements/:id/withdraw',
    'POST /people/training',
    'PUT /compliance/items/:id/renewal-cost',
    'PUT /people/staff/:id',
    'POST /people/staff/:id/sensitive',
    'POST /people/staff/:id/pay',
    'PUT /people/staff/:id/bank',
    'PUT /people/documents/:id',
    'DELETE /people/documents/:id',
    'POST /people/staff/:id/leave-company',
    'POST /people/leave',
    'POST /people/leave/:id/decide',
    'POST /people/leave/adjustments',
    'POST /people/substitute-days',
    'PUT /people/holidays/:year',
    'POST /people/payrolls',
    'POST /people/payrolls/:id/approve',
    'POST /people/payrolls/:id/paid',
    'POST /people/payrolls/:id/transfers',
    'POST /people/payrolls/:id/wage-file',
    'POST /people/adjustments',
    'DELETE /people/adjustments/:id',
    'POST /people/advances',
    'PUT /people/payroll-settings',
    'POST /tax/vat-returns',
    'POST /identity/users/:id/reset-two-step',
    'POST /ledger/assets',
    'POST /ledger/assets/:id/dispose',
    'PUT /ledger/house-accounts/:id',
    'POST /ledger/house-accounts/:id/charges',
    'POST /ledger/house-accounts/:id/receipts',
    'POST /ledger/house-accounts/:id/reminders',
    'POST /ledger/instalments/:id/pay',
    'POST /ledger/loans',
    'POST /ledger/loans/:id/settle',
  ],
  'one’s own records': [
    'POST /insights/home/three/later', // waved away on one's own home page only
    'POST /people/me/announcements/:id/read',
    'POST /people/me/lessons/:id/read',
    'POST /people/me/swaps',
    'POST /people/me/swaps/:id',
    'POST /people/me/corrections',
    'POST /people/me/leave',
    'POST /people/me/leave/:id/cancel',
  ],
  'works something out and saves nothing': [
    'POST /library/photos/match',
    'POST /library/plan',
    'POST /library/prefill',
    'POST /library/photos/prepare', // makes a new picture beside the old one
    'POST /stock/costing/preview',
    'POST /tax/cash-limit', // says whether a cash payment passes the legal limit
  ],
  'a printed code stands for the same product everywhere, and is learned while counting': [
    'PUT /stock/barcodes/:code',
  ],
  'a supplier book shared by all, kept day to day by branch managers': [
    'PUT /purchasing/suppliers/:id',
    'POST /purchasing/suppliers/:id/prices',
  ],
}

describe('a change that is not tied to a branch', () => {
  it('asks for the right in all of them, or is known to be safe without', () => {
    const open = permitted
      .filter((e) => e.method !== 'GET' && e.scope !== 'branch' && !e.wholeCompany)
      .map(named)
    expect([...new Set(open)].sort()).toEqual(Object.values(ONE_BRANCH_MAY_CALL).flat().sort())
  })
})

describe('an answer that carries a secret', () => {
  it('is never kept for a repeated request', () => {
    const kept = endpoints.filter((e) => {
      if (e.secret || e.method === 'GET') return false
      const shape = z.toJSONSchema(e.response, { io: 'output', unrepresentable: 'any' })
      // A yes or no only says that a field holds a secret, as the forms of outside services do.
      return /"\w*secret\w*":\{(?!"type":"boolean"\})/i.test(JSON.stringify(shape))
    })
    expect(kept.map(named)).toEqual([])
  })
})
