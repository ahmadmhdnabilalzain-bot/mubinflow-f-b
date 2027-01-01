import { type SyncConflict, syncApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Table } from '@/shared/ui'

type Values = Record<string, unknown>
const HIDDEN = /^(id|.*_id|row_.*|created_at|updated_at)$/

const nameOf = (row: Values | null) => {
  const name = row?.name ?? row?.number ?? row?.title
  return typeof name === 'string' ? name : ''
}
const differing = (c: SyncConflict): string[] =>
  Object.keys(c.dropped ?? {}).filter(
    (key) => !HIDDEN.test(key) && JSON.stringify(c.kept?.[key]) !== JSON.stringify(c.dropped?.[key]),
  )

/** Changes made in the cloud and in the venue at the same time. The later one counts. This shows the other one. */
export function ClashedChanges() {
  const t = useT('sync')
  const format = useFormat()
  const conflicts = useApi(syncApi.listConflicts, { live: ['sync'] })
  const done = useAction(syncApi.resolveConflict, { refreshes: [syncApi.listConflicts] })
  if (!conflicts.data?.length) return null

  const values = (row: Values | null, keys: string[]) => (
    <ul className="grid gap-0.5 text-sm">
      {keys.slice(0, 5).map((key) => (
        <li key={key} dir="auto" className="break-words">
          {typeof row?.[key] === 'string' ? row[key] : JSON.stringify(row?.[key] ?? null)}
        </li>
      ))}
    </ul>
  )
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">{t('clash.title')}</h2>
      <p className="mt-1 mb-4 max-w-2xl text-ink-soft">{t('clash.intro')}</p>
      <Table
        caption={t('clash.title')}
        rows={conflicts.data}
        rowKey={(c) => c.id}
        columns={[
          {
            key: 'what',
            header: t('clash.record'),
            cell: (c) => (
              <>
                <span dir="auto">{nameOf(c.kept) || nameOf(c.dropped) || t('clash.unnamed')}</span>
                <span className="block text-sm text-ink-soft">{format.dateTime(c.createdAt)}</span>
              </>
            ),
          },
          {
            key: 'kept',
            header: t('clash.kept'),
            cell: (c) =>
              c.reason === 'both_changed' ? values(c.kept, differing(c)) : t(`clash.${c.reason}`),
          },
          { key: 'dropped', header: t('clash.dropped'), cell: (c) => values(c.dropped, differing(c)) },
          {
            key: 'done',
            header: '',
            align: 'end',
            cell: (c) =>
              // A duplicate goes away by itself once it is solved.
              c.reason !== 'duplicate' && (
                <Button
                  variant="quiet"
                  size="sm"
                  busy={done.isPending && done.variables?.params?.id === c.id}
                  onClick={() => done.mutate({ params: { id: c.id } })}
                >
                  {t('clash.seen')}
                </Button>
              ),
          },
        ]}
      />
    </section>
  )
}
