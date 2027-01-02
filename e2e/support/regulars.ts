/**
 * Lets the days pass for the journeys of regulars: what would be asked later is due now, and the link the guest would
 * get is printed. Run with node: `node e2e/support/regulars.ts complaint <companyId> <branchId> <db url>`.
 */
import { buildApp } from '../../apps/api/src/app.ts'
import { followUpComplaints } from '../../apps/api/src/modules/guests/application/complaint-cases.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'

const [what = '', companyId = '', branchId = '', databaseUrl = ''] = process.argv.slice(2)
const app = await buildApp(
  loadConfig({ NODE_ENV: 'test', MF_DATABASE_URL: databaseUrl, MF_LOG_LEVEL: 'silent' }),
)

await runAs(app.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (ctx) => {
  if (what === 'complaint') {
    await ctx.tx
      .updateTable('guests.feedback')
      .set({ askAt: new Date(ctx.now.getTime() - 60_000).toISOString() })
      .where('askOk', '=', true)
      .execute()
    await followUpComplaints(ctx)
    // The link only exists in the message to the guest, which the running server writes a moment later.
    const asked = await ctx.tx
      .selectFrom('platform.event')
      .select('payload')
      .where('type', '=', 'guests.question_for_guest')
      .orderBy('id', 'desc')
      .executeTakeFirstOrThrow()
    process.stdout.write((asked.payload as { link: string }).link.split('/ask/')[1] as string)
  }
})
await app.close()
