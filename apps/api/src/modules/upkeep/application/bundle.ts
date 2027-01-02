import type { SupportBundle } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { bundleSections } from '../../../platform/health-checks.ts'
import { readMigrations } from '../../../platform/migrate.ts'
import { recentErrors, withoutPeople } from '../../../platform/recent-errors.ts'
import { readStatusLines } from '../infrastructure/status-files.ts'
import { health } from './health.ts'

async function onlyCompanyHere(ctx: Ctx): Promise<boolean> {
  const rows = await withSystem(ctx.services.side, (tx) =>
    tx.selectFrom('identity.company').select('id').limit(2).execute(),
  )
  return rows.length < 2
}

export async function supportBundle(ctx: Ctx): Promise<SupportBundle> {
  const { config } = ctx.services
  // A cloud that somebody else looks after says nothing about its machine to the companies on it.
  // The list of errors is the whole server's, so it goes only where the server is one company's own.
  const ownMachine =
    config.nodeKind === 'venue' || (Boolean(config.statusDir) && (await onlyCompanyHere(ctx)))
  const lines = config.statusDir ? await readStatusLines(config.statusDir) : []
  const events = await sql<{ handler: string; status: string; count: number }>`
    select handler, status, count(*)::int as count from platform.event_delivery
    where status <> 'done' group by handler, status order by handler, status`.execute(ctx.tx)
  const sections: SupportBundle['sections'] = {}
  for (const [name, section] of bundleSections()) sections[name] = await section(ctx)
  return {
    madeAt: ctx.now.toISOString(),
    server: { kind: config.nodeKind, databaseSteps: readMigrations().length, node: process.version },
    checks: (await health(ctx)).checks,
    runs: lines.slice(-100).map(({ id: _, detail, ...line }) => ({ ...line, detail: withoutPeople(detail) })),
    errors: ownMachine ? [...recentErrors()] : [],
    events: events.rows,
    sections,
  }
}
