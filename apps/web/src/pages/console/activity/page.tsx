import { identityApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { TakeBack } from '@/features/settings-history/take-back'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, PageHeader, QueryView, Table } from '@/shared/ui'

export default function ActivityPage() {
  const t = useT('identity')
  const format = useFormat()
  const { lookup } = useI18n()
  const [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors.at(-1)
  const log = useApi(identityApi.listAudit, { query: cursor ? { cursor } : {}, keepPrevious: true })
  /** "stock.item_added" is written in the stock texts as "audit.item_added". */
  const actionText = (action: string) => {
    const [module = '', name = ''] = action.split('.')
    return lookup(module, `audit.${name}`) ?? action
  }
  return (
    <>
      <PageHeader title={t('activity.title')} intro={t('activity.intro')} />
      <TakeBack />
      <QueryView query={log}>
        {({ items, nextCursor }) =>
          items.length === 0 ? (
            <EmptyState title={t('activity.empty')} />
          ) : (
            <div className="grid gap-4">
              <Table
                caption={t('activity.title')}
                rows={items}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'at', header: t('activity.when'), cell: (r) => format.dateTime(r.at) },
                  {
                    key: 'who',
                    header: t('activity.who'),
                    cell: (r) => (
                      <>
                        {r.actorName}
                        {r.approvedByName && (
                          <span className="block text-sm text-ink-soft">
                            {t('activity.approved', { name: r.approvedByName })}
                          </span>
                        )}
                      </>
                    ),
                  },
                  {
                    key: 'what',
                    header: t('activity.what'),
                    cell: (r) => (
                      <>
                        {actionText(r.action)}
                        {typeof r.details.name === 'string' && (
                          <span className="block text-sm text-ink-soft">{r.details.name}</span>
                        )}
                      </>
                    ),
                  },
                ]}
              />
              <div className="flex justify-center gap-2">
                <Button
                  variant="secondary"
                  disabled={cursors.length === 0}
                  onClick={() => setCursors((c) => c.slice(0, -1))}
                >
                  {t('common:back')}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!nextCursor}
                  onClick={() => nextCursor && setCursors((c) => [...c, nextCursor])}
                >
                  {t('common:next')}
                </Button>
              </div>
            </div>
          )
        }
      </QueryView>
    </>
  )
}
