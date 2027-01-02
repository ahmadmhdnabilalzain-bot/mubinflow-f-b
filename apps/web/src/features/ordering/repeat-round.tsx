import { type Endpoint, type Order, orderingApi } from '@mubinflow/contracts'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useToast } from '@/shared/ui'
import { useAllergyQuestion } from './allergy-question.tsx'
import { repricedLines } from './repriced.ts'

/** The table's last round again, priced as the menu is now. Whoever takes it is told what costs more. */
export function useRepeatRound(
  order: Order,
  on: { onDone?: () => void; onError: (error: unknown) => void; refreshes?: Endpoint[] },
) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const question = useAllergyQuestion()
  const repeat = useAction(orderingApi.repeatRound, {
    ...(on.refreshes ? { refreshes: on.refreshes } : {}),
    onDone: (next) => {
      for (const change of repricedLines(order.lines, next.lines)) {
        toast(
          'done',
          t('more.repriced', {
            name: localName(change),
            was: format.money(change.wasFils),
            now: format.money(change.nowFils),
          }),
        )
      }
      on.onDone?.()
    },
  })
  const run = (confirmAllergy = false) =>
    repeat.mutate(
      { params: { id: order.id }, body: { confirmAllergy } },
      {
        onError: (error) => {
          if (!question.ask(error, () => run(true))) on.onError(error)
        },
      },
    )
  return { run: () => run(), busy: repeat.isPending, dialog: question.dialog }
}
