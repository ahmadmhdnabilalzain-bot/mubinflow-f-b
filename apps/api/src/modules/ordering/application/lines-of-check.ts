import type { Check } from '@mubinflow/contracts'
import type { CheckState, OrderState } from './state.ts'

/** The lines of one check as people read them: on the bill, on the till. */
export function billLines(state: OrderState, check: CheckState): Check['lines'] {
  const byId = new Map(state.lines.map((l) => [l.id, l]))
  return check.lines.map((l) => ({
    lineId: l.lineId,
    name: l.name,
    nameAr: l.nameAr,
    qty: l.qty,
    soldBy: (byId.get(l.lineId)?.soldBy ?? 'portion') as Check['lines'][number]['soldBy'],
    grossFils: l.grossFils,
    discountFils: l.discountFils,
    amountFils: l.amountFils,
    options: l.options,
  }))
}
