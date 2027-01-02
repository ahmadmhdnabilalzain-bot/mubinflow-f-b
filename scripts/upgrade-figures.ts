/**
 * The owner's reports, as the program in this folder answers them. apps/api/test/upgrade-check.ts copies it into an older version's
 * folder to ask the same before an upgrade as after. It uses only what every released version has.
 *
 *   node scripts/upgrade-figures.ts <out.json> [--settle]
 */

import { writeFileSync } from 'node:fs'
import { identityApi, insightsApi, ledgerApi, stockApi, taxApi } from '@mubinflow/contracts'
import { buildApp } from '../apps/api/src/app.ts'
import { loadConfig } from '../apps/api/src/platform/config.ts'
import { Client } from '../apps/api/src/platform/local-client.ts'
import { loadEnv } from './load-env.ts'

loadEnv()
const [out = 'figures.json', settle] = process.argv.slice(2)
const app = await buildApp(loadConfig({ ...process.env, MF_LOG_LEVEL: 'silent' }))
try {
  // What the new version announces to itself is worked off first, as it would be in the first minutes of running.
  if (settle) {
    let turns = 0
    while ((await app.worker.deliverNext()) !== 'idle' && turns < 100_000) turns += 1
    process.stdout.write(`${turns} announcements worked off\n`)
  }
  const login = await new Client(app).call(identityApi.login, {
    body: { email: 'demo@example.com', password: 'demo password' },
  })
  if (login.next !== 'done') throw new Error('The demo owner is asked for a second step')
  const me = await new Client(app, { token: login.token }).call(identityApi.me)
  const period = { from: '2026-10-01', to: '2027-01-31' }
  const office = new Client(app, { token: login.token, branchId: me.branches[0]?.id ?? '' })
  const figures: Record<string, unknown> = {
    statements: await office.call(ledgerApi.statements, { query: period }),
    vatReturn: await office.call(taxApi.vatReturn, { query: period }),
    sales: await office.call(insightsApi.report, { params: { report: 'days' }, query: period }),
  }
  for (const branch of me.branches) {
    const there = new Client(app, { token: login.token, branchId: branch.id })
    figures[`stock of ${branch.name}`] = (await there.call(stockApi.list))
      .map((row) => ({ id: row.id, onHandQty: row.onHandQty, valueFils: row.valueFils }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }
  writeFileSync(out, JSON.stringify(figures))
} finally {
  await app.close()
}
