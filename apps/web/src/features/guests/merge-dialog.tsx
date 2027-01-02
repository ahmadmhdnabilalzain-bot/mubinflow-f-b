import { guestsApi } from '@mubinflow/contracts'
import { ArrowLeftRight } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, QueryView, useErrorText, useToast } from '@/shared/ui'
import { GuestSearch } from './parts.tsx'

/** Shows what merging would do before it is done. */
export function MergeDialog({
  keep,
  other,
  onClose,
  onMerged,
}: {
  keep: string
  other?: string
  onClose: () => void
  onMerged: (intoId: string) => void
}) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const toast = useToast()
  const [pair, setPair] = useState<{ intoId: string; fromId: string | null }>({
    intoId: keep,
    fromId: other ?? null,
  })
  const preview = useApi(guestsApi.mergePreview, {
    query: { intoId: pair.intoId, fromId: pair.fromId ?? pair.intoId },
    enabled: pair.fromId !== null,
  })
  const merge = useAction(guestsApi.merge, {
    refreshes: [guestsApi.list, guestsApi.get, guestsApi.duplicates],
    onDone: () => {
      toast('done', t('merge.done'))
      onMerged(pair.intoId)
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('merge.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={!pair.fromId || !preview.data}
            busy={merge.isPending}
            onClick={() =>
              pair.fromId && merge.mutate({ body: { intoId: pair.intoId, fromId: pair.fromId } })
            }
          >
            {t('merge.action')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {pair.fromId === null ? (
          <GuestSearch
            label={t('merge.find')}
            exclude={keep}
            onPick={(g) => setPair({ intoId: keep, fromId: g.id })}
          />
        ) : (
          <QueryView query={preview}>
            {({ into, from, visits, totalFils, points }) => (
              <>
                {(
                  [
                    ['merge.keep', into],
                    ['merge.goes', from],
                  ] as const
                ).map(([label, g]) => (
                  <div key={g.id} className="rounded-card border border-line p-3">
                    <p className="text-sm text-ink-soft">{t(label)}</p>
                    <p className="font-semibold">{g.name}</p>
                    <p className="text-sm num">
                      {g.regularNumber} · <bdi dir="ltr">{g.phone}</bdi> ·{' '}
                      {t('find.visits', { count: g.visits })}
                    </p>
                  </div>
                ))}
                <Button
                  variant="quiet"
                  icon={<ArrowLeftRight className="size-4" aria-hidden />}
                  onClick={() => pair.fromId && setPair({ intoId: pair.fromId, fromId: pair.intoId })}
                >
                  {t('merge.swap')}
                </Button>
                <p>{t('merge.result', { visits, total: format.money(totalFils), points })}</p>
              </>
            )}
          </QueryView>
        )}
        {merge.error && (
          <p className="text-danger" role="alert">
            {errorText(merge.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
