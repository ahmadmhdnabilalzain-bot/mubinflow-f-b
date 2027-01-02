/**
 * Prepares sales and a supplier bill for the tax and ledger journeys, the way ordering and purchasing do it:
 * through the tax module and events. Run with node: `node e2e/support/sales.ts <companyId> <branchId> <db url>`.
 */
import { buildApp } from '../../apps/api/src/app.ts'
import { feeProfile, issueInvoice } from '../../apps/api/src/modules/tax/index.ts'
import { SYSTEM_ACTOR } from '../../apps/api/src/platform/actor.ts'
import { loadConfig } from '../../apps/api/src/platform/config.ts'
import { runAs } from '../../apps/api/src/platform/http.ts'

const [companyId = '', branchId = '', databaseUrl = ''] = process.argv.slice(2)
const app = await buildApp(
  loadConfig({ NODE_ENV: 'test', MF_DATABASE_URL: databaseUrl, MF_LOG_LEVEL: 'silent' }),
)

await runAs(app.services, { companyId, branchId, actor: SYSTEM_ACTOR }, async (ctx) => {
  const dishes = [
    ['Mixed grill', 'مشاوي مشكلة', 'food', 12_000],
    ['Lentil soup', 'شوربة عدس', 'food', 2_500],
    ['Mint lemonade', 'ليموناضة بالنعناع', 'drink', 2_200],
  ] as const
  for (const [n, [name, nameAr, type, fils]] of dishes.entries()) {
    await issueInvoice(ctx, {
      checkId: ctx.newId(),
      orderId: null,
      orderNumber: String(n + 1),
      channel: 'waiter',
      guestId: null,
      staffId: null,
      tableName: `T${n + 1}`,
      covers: 2,
      buyer: null,
      feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
      lines: [
        {
          lineId: ctx.newId(),
          menuItemId: null,
          name,
          nameAr,
          type,
          qty: 2_000,
          soldBy: 'portion',
          unitPriceFils: fils,
          options: [{ optionId: null, name: 'Extra bread', nameAr: 'خبز إضافي', qty: 1, priceFils: 0 }],
          grossFils: fils * 2,
          discountFils: 0,
          amountFils: fils * 2,
          vatCategory: 'S',
          chargeable: true,
        },
      ],
      payments: [{ paymentId: ctx.newId(), method: 'card', amountFils: fils * 2, tipFils: 0 }],
    })
  }
  const today = ctx.now.toISOString().slice(0, 10)
  await ctx.emit('purchasing.bill_posted', {
    billId: ctx.newId(),
    supplierId: ctx.newId(),
    supplierName: 'Green Farm',
    number: 'GF-104',
    date: today,
    dueDate: today,
    lines: [{ account: 'cleaning', description: 'Supplies', netFils: 20_000, vatFils: 1_000 }],
    netFils: 20_000,
    vatFils: 1_000,
    totalFils: 21_000,
    recoverableVatFils: 1_000,
  })
})
await app.close()
