import { type Comparison, comparisonApi, type VenueType } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, PageHeader, QueryView, Table, useErrorText } from '@/shared/ui'

type Row = Comparison['groups'][number]['rows'][number]

export default function ComparePage() {
  const t = useT('insights')
  const common = useT('common')
  const format = useFormat()
  const errorText = useErrorText('insights')
  const { can } = useSession()
  const query = useApi(comparisonApi.comparison, { live: ['insights'] })
  const agree = useAction(comparisonApi.agree, { refreshes: [comparisonApi.comparison] })
  const mayAgree = can('identity.manage_company')
  const value = (metric: Row['metric'], n: number) =>
    metric === 'avg_bill' ? format.money(n) : format.percent(n)
  return (
    <>
      <PageHeader title={t('compare.title')} intro={t('compare.intro')} />
      <QueryView query={query}>
        {(data) =>
          !data.agreed ? (
            <div className="grid max-w-2xl gap-3 rounded-card border border-line bg-surface p-5">
              <h2 className="font-semibold">{t('compare.join_title')}</h2>
              <ul className="list-disc ps-5">
                {(['what', 'who', 'leave'] as const).map((k) => (
                  <li key={k}>{t(`compare.rule.${k}`, { least: data.leastOthers })}</li>
                ))}
              </ul>
              {mayAgree ? (
                <div>
                  <Button
                    size="lg"
                    busy={agree.isPending}
                    onClick={() => agree.mutate({ body: { agreed: true } })}
                  >
                    {t('compare.join')}
                  </Button>
                </div>
              ) : (
                <p className="text-ink-soft">{t('compare.ask_owner')}</p>
              )}
              {agree.error && (
                <p role="alert" className="text-danger">
                  {errorText(agree.error)}
                </p>
              )}
            </div>
          ) : (
            <div className="grid gap-6">
              {data.groups.length === 0 && (
                <EmptyState title={t('compare.waiting')} body={t('compare.waiting_body')} />
              )}
              {data.groups.map((group) => (
                <section key={group.venueType} className="grid gap-2">
                  <h2 className="font-semibold">
                    {common(`venue.${group.venueType as VenueType}`)} ·{' '}
                    {group.emirate ? common(`emirate.${group.emirate as 'DXB'}`) : t('compare.all_uae')} ·{' '}
                    <bdi>{format.month(data.month as string)}</bdi>
                  </h2>
                  <Table
                    caption={t('compare.title')}
                    rows={group.rows}
                    rowKey={(r) => r.metric}
                    columns={[
                      {
                        key: 'metric',
                        header: t('compare.figure'),
                        cell: (r) => (
                          <>
                            {t(`compare.metric.${r.metric}`)}
                            {!r.others && (
                              <span className="block text-sm text-ink-soft">
                                {t('compare.not_enough', { least: data.leastOthers })}
                              </span>
                            )}
                          </>
                        ),
                      },
                      {
                        key: 'yours',
                        header: t('compare.yours'),
                        align: 'end',
                        cell: (r) => (r.yours === null ? t('compare.unknown') : value(r.metric, r.yours)),
                      },
                      {
                        key: 'middle',
                        header: t('compare.middle'),
                        align: 'end',
                        cell: (r) => (r.others ? value(r.metric, r.others.middle) : ''),
                      },
                      {
                        key: 'range',
                        header: t('compare.half'),
                        align: 'end',
                        optional: true,
                        cell: (r) =>
                          r.others
                            ? `${value(r.metric, r.others.low)} – ${value(r.metric, r.others.high)}`
                            : '',
                      },
                    ]}
                  />
                </section>
              ))}
              {mayAgree && (
                <div>
                  <Button
                    variant="quiet"
                    busy={agree.isPending}
                    onClick={() => agree.mutate({ body: { agreed: false } })}
                  >
                    {t('compare.leave')}
                  </Button>
                </div>
              )}
            </div>
          )
        }
      </QueryView>
    </>
  )
}
