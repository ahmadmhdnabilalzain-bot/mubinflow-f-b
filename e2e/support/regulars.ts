/**
 * Lets the days pass for the journeys of regulars: what would be asked later is due now, and the link the guest would
 * get is printed. Run with node: `node e2e/support/regulars.ts complaint <companyId> <branchId> <db url>`.
 */
import { buildApp } from '../../apps/api/src/app.ts'
import { followUpComplaints } from '../../apps/api/src/modules/guests/application/complaint-cases.ts'
import { feeProfile, issueInvoice } from '../../apps/api/src/modules/tax/index.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'

const [what = '', companyId = '', branchId = '', databaseUrl = '', guestId = ''] = process.argv.slice(2)
const app = await buildApp(
  loadConfig({ NODE_ENV: 'test', MF_DATABASE_URL: databaseUrl, MF_LOG_LEVEL: 'silent' }),
)

await runAs(app.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (ctx) => {
  // One bill with the guest's number on it: the visit their habits are made from.
  if (what === 'visit') {
    await issueInvoice(ctx, {
      checkId: ctx.newId(),
      orderId: null,
      orderNumber: null,
      channel: 'waiter',
      guestId,
      staffId: null,
      tableName: null,
      covers: null,
      buyer: null,
      feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
      lines: [
        {
          lineId: ctx.newId(),
          menuItemId: null,
          name: 'Lentil soup',
          nameAr: 'شوربة عدس',
          type: 'food',
          qty: 1_000,
          soldBy: 'portion',
          unitPriceFils: 2_500,
          options: [],
          grossFils: 2_500,
          discountFils: 0,
          amountFils: 2_500,
          vatCategory: 'S',
          chargeable: true,
        },
      ],
      payments: [{ paymentId: ctx.newId(), method: 'cash', amountFils: 2_500, tipFils: 0 }],
    })
  }
  // A regular who has stayed away, as the morning's look would note them.
  if (what === 'missing') {
    await ctx.tx
      .insertInto('guests.slip')
      .values({
        id: ctx.newId(),
        companyId,
        guestId,
        lastVisit: '2026-10-01',
        detectedOn: '2026-11-01',
        daysSince: 31,
        usualDays: 7,
      })
      .execute()
  }
  if (what === 'complaint' || what === 'asked') {
    if (what === 'complaint') {
      await ctx.tx
        .updateTable('guests.feedback')
        .set({ askAt: new Date(ctx.now.getTime() - 60_000).toISOString() })
        .where('askOk', '=', true)
        .execute()
      await followUpComplaints(ctx)
    }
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
