import { SUPPORT_HOURS, supportAccessApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, ChipGroup, QueryView, Table, TextField, useErrorText } from '@/shared/ui'

/** What part of the product an address belongs to, in the reader's words. */
const AREAS = [
  'catalog',
  'compliance',
  'files',
  'floor',
  'guests',
  'identity',
  'inbox',
  'ledger',
  'ordering',
  'payments',
  'people',
  'purchasing',
  'reservations',
  'stock',
  'sync',
  'tax',
  'operator',
]

export function SupportAccessPanel() {
  const t = useT('operator')
  const format = useFormat()
  const errorText = useErrorText('operator')
  const [hours, setHours] = useState<(typeof SUPPORT_HOURS)[number]>(8)
  const [reason, setReason] = useState('')
  const query = useApi(supportAccessApi.supportAccess, { live: ['operator'] })
  const refreshes = [supportAccessApi.supportAccess]
  const allow = useAction(supportAccessApi.allowSupport, { refreshes, onDone: () => setReason('') })
  const end = useAction(supportAccessApi.endSupport, { refreshes })
  const area = (path: string) => {
    const first = path.split('/')[1] ?? ''
    return AREAS.includes(first) ? t(`area.${first}`) : first
  }
  return (
    <QueryView query={query}>
      {({ grants, views }) => {
        const active = grants.filter((g) => g.active)
        return (
          <div className="grid gap-6">
            <Card title={t('support.title')}>
              <div className="grid gap-4">
                <p>{t('support.body')}</p>
                {active.map((g) => (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-warn-soft p-4"
                  >
                    <p>
                      {t('support.open_until', { date: format.dateTime(g.expiresAt), name: g.grantedByName })}
                    </p>
                    <Button
                      variant="danger"
                      busy={end.isPending}
                      onClick={() => end.mutate({ params: { id: g.id } })}
                    >
                      {t('support.end')}
                    </Button>
                  </div>
                ))}
                {active.length === 0 && (
                  <>
                    <ChipGroup
                      label={t('support.how_long')}
                      value={[String(hours)]}
                      onChange={(values) => {
                        const next = SUPPORT_HOURS.find((h) => String(h) === values.at(-1))
                        if (next) setHours(next)
                      }}
                      options={SUPPORT_HOURS.map((h) => ({
                        value: String(h),
                        label: t(`support.hours_${h}`),
                      }))}
                    />
                    <TextField
                      label={t('support.reason')}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <Button
                      className="justify-self-start"
                      busy={allow.isPending}
                      onClick={() => allow.mutate({ body: { hours, reason: reason.trim() || null } })}
                    >
                      {t('support.allow')}
                    </Button>
                  </>
                )}
                {(allow.error ?? end.error) && (
                  <p role="alert" className="text-danger">
                    {errorText(allow.error ?? end.error)}
                  </p>
                )}
              </div>
            </Card>
            <Card title={t('support.seen')}>
              {views.length === 0 ? (
                <p className="text-ink-soft">{t('support.nothing_seen')}</p>
              ) : (
                <Table
                  caption={t('support.seen')}
                  rows={views}
                  rowKey={(v) => v.id}
                  columns={[
                    { key: 'at', header: t('support.when'), cell: (v) => format.dateTime(v.at) },
                    {
                      key: 'who',
                      header: t('support.who'),
                      cell: (v) => <bdi>{v.staffName.replace('MubinFlow support: ', '')}</bdi>,
                    },
                    {
                      key: 'what',
                      header: t('support.what'),
                      cell: (v) => (
                        <span title={v.path}>
                          <Badge>{area(v.path)}</Badge>
                        </span>
                      ),
                    },
                  ]}
                />
              )}
            </Card>
          </div>
        )
      }}
    </QueryView>
  )
}
