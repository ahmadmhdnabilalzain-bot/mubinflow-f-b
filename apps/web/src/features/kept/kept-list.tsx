import { CloudUpload, TriangleAlert } from 'lucide-react'
import { putBack } from '@/features/ordering/basket.ts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText } from '@/shared/ui'
import { dismissKept, type Kept, useKept, useSendKept } from './till-outbox.ts'

/** On every till screen: what is kept on this device and not at the server yet. */
export function KeptList() {
  const t = useT('ordering')
  const errorText = useErrorText('ordering')
  const { waiting, refused } = useKept()
  useSendKept()
  if (waiting.length === 0 && refused.length === 0) return null
  return (
    <div data-testid="kept" role="status" className="grid gap-1 border-b border-warn bg-warn-soft px-4 py-2">
      {waiting.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-semibold">
            <CloudUpload className="size-5" aria-hidden />
            {t('kept.title')}
          </p>
          <ul>
            {waiting.map((entry) => (
              <li key={entry.key}>
                <Line entry={entry} />
              </li>
            ))}
          </ul>
        </>
      )}
      {refused.map(({ entry, error }) => (
        <div key={entry.key} role="alert" className="flex flex-wrap items-center gap-2 font-semibold">
          <TriangleAlert className="size-5" aria-hidden />
          <span className="me-auto">
            {t('kept.refused')} <Line entry={entry} /> {errorText(error)}
          </span>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => {
              // What was typed goes back where it was typed, to be looked at.
              if (entry.kind === 'order') {
                putBack(entry.orderId, entry.typed)
              }
              dismissKept(entry.key)
            }}
          >
            {t(entry.kind === 'order' ? 'kept.put_back' : 'kept.seen')}
          </Button>
        </div>
      ))}
    </div>
  )
}

function Line({ entry }: { entry: Kept }) {
  const t = useT('ordering')
  const format = useFormat()
  return entry.kind === 'cash' ? (
    <span className="num">
      {t('kept.cash', { amount: format.money(entry.body.amountFils), number: entry.orderNumber })}
      {entry.changeFils > 0 && ` · ${t('kept.change', { amount: format.money(entry.changeFils) })}`}
    </span>
  ) : (
    <span>{t('kept.order', { name: entry.name, count: entry.typed.length })}</span>
  )
}
