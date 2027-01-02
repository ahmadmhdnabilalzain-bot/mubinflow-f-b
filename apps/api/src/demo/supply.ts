import { purchasingApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { deliverOrderEmails, readWaitingBills } from '../modules/purchasing/index.ts'
import { testMail } from '../modules/purchasing/infrastructure/email.ts'
import { SYSTEM_ACTOR } from '../platform/actor.ts'
import { saveFile } from '../platform/files.ts'
import { runAs } from '../platform/http.ts'
import { Client } from '../platform/local-client.ts'
import type { DemoVenue } from './venue.ts'

/**
 * The buying screens at their fullest: an order the supplier has confirmed from their email, and a bill that was
 * photographed and waits to be checked. Nothing leaves the machine: both go through the practice services.
 */
export async function buyingToday(venue: DemoVenue, today: string): Promise<void> {
  const { owner, app } = venue
  await owner.call(purchasingApi.saveSending, {
    body: { provider: 'test', fromAddress: 'orders@palmkitchen.example.com', fromName: 'Palm Kitchen' },
  })
  await owner.call(purchasingApi.saveReader, { body: { provider: 'test' } })
  const suppliers = await owner.call(purchasingApi.suppliers)
  // Somebody with a price list, so that there is something to order.
  let supplier: (typeof suppliers)[number] | undefined
  for (const each of suppliers) {
    if ((await owner.call(purchasingApi.prices, { params: { id: each.id } })).length > 0) {
      supplier = each
      break
    }
  }
  if (!supplier) return
  const { nameAr, trn, licenceNo, licenceExpiresOn, termsDays, deliveryDays, leadDays, phone } = supplier
  await owner.call(purchasingApi.saveSupplier, {
    params: { id: supplier.id },
    body: {
      name: supplier.name,
      nameAr,
      trn,
      licenceNo,
      licenceExpiresOn,
      termsDays,
      deliveryDays,
      leadDays,
      phone,
      contactName: supplier.contactName,
      email: 'sales@supplier.example.com',
    },
  })
  const [price] = await owner.call(purchasingApi.prices, { params: { id: supplier.id } })
  if (!price) return
  const order = await owner.call(purchasingApi.createOrder, {
    body: {
      supplierId: supplier.id,
      expectedOn: addDays(today, 1),
      lines: [
        {
          ingredientId: price.ingredientId,
          packName: price.packName,
          packQty: price.packQty,
          packs: 4_000,
          priceFils: price.priceFils,
        },
      ],
    },
  })
  await owner.call(purchasingApi.sendOrder, { params: { id: order.id }, body: { channel: 'email' } })
  await deliverOrderEmails(app.services)
  const token = /supplier-order\/([\w.-]+)/.exec(testMail.at(-1)?.text ?? '')?.[1]
  if (token) await new Client(app).call(purchasingApi.confirmOrder, { params: { token } })

  const bill = [
    `Supplier: ${supplier.name}`,
    `TRN: ${supplier.trn ?? ''}`,
    'Number: PB-9001',
    `Date: ${today}`,
    `Line: ${price.ingredientName} | 8 | kg | 216.00 | 10.80`,
    'Line: Delivery charge | | | 20.00 | 1.00',
    'Net: 236.00',
    'VAT: 11.80',
    'Total: 247.80',
  ].join('\n')
  const file = await runAs(
    app.services,
    { companyId: venue.companyId, branchId: venue.branchId, actor: SYSTEM_ACTOR },
    (ctx) =>
      saveFile(ctx, { data: Buffer.from(bill), mime: 'text/plain', origin: 'document', isPublic: false }),
  )
  await owner.call(purchasingApi.readBill, { body: { fileId: file.id } })
  await readWaitingBills(app.services)
}
