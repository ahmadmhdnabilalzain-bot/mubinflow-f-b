import type { PurchaseOrder } from '@mubinflow/contracts'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** The order as a message a person can paste into a chat with the supplier. */
export function useOrderMessage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  return (order: PurchaseOrder, from: string) =>
    [
      t('message.greeting', { supplier: order.supplierName }),
      t('message.order', { number: order.number, from }),
      '',
      ...order.lines.map((l) =>
        t('message.line', {
          packs: format.number(l.packs / 1_000),
          pack: l.packName,
          item: name({ name: l.ingredientName, nameAr: l.ingredientNameAr }),
        }),
      ),
      '',
      ...(order.expectedOn ? [t('message.date', { date: format.date(order.expectedOn) })] : []),
      ...(order.note ? [order.note] : []),
      t('message.thanks'),
    ].join('\n')
}
