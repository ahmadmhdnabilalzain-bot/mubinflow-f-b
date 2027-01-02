import { insightsApi, type PrepPlan } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, LinkButton, QueryView, Table } from '@/shared/ui'
import { useDayAndBranch } from './day-and-branch.tsx'

type Line = PrepPlan['lines'][number]

/** What to make and fetch for one day, and which shifts the rota still lacks for it. */
export function PrepView() {
  const t = useT('insights')
  const tc = useT('common')
  const tp = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const { branchId, date, picker } = useDayAndBranch()
  const query = useApi(insightsApi.prep, { query: { branchId, date } })

  const amount = (milli: number, unit: Line['baseUnit']) => {
    if (milli === 0) return '–'
    const base = milli / 1_000
    if (unit !== 'pc' && base >= 1_000) {
      return `${format.number(base / 1_000)} ${tc(`unit.${unit === 'g' ? 'kg' : 'l'}`)}`
    }
    return `${format.number(base)} ${tc(`unit.${unit}`)}`
  }

  const list = (title: string, rows: Line[]) =>
    rows.length > 0 && (
      <section className="grid gap-2">
        <h2 className="font-semibold">{title}</h2>
        <Table
          caption={title}
          rows={rows}
          rowKey={(l) => l.ingredientId}
          columns={[
            { key: 'name', header: t('prep.item'), cell: (l) => localName(l) },
            {
              key: 'need',
              header: t('prep.need'),
              align: 'end',
              cell: (l) => <span className="num">{amount(l.needQty, l.baseUnit)}</span>,
            },
            {
              key: 'have',
              header: t('prep.have'),
              align: 'end',
              optional: true,
              cell: (l) => <span className="num">{amount(l.haveQty, l.baseUnit)}</span>,
            },
            {
              key: 'short',
              header: t('prep.short'),
              align: 'end',
              cell: (l) => <span className="font-semibold num">{amount(l.shortQty, l.baseUnit)}</span>,
            },
          ]}
        />
      </section>
    )

  return (
    <>
      {picker}
      <QueryView query={query}>
        {(data) => (
          <div className="grid gap-5">
            <p className="text-ink-soft">
              {data.bookedGuests > 0
                ? t('demand.booked', { booked: data.bookedGuests, usual: data.usualGuests })
                : t('demand.usual', { usual: data.usualGuests })}
            </p>
            {data.staff && (
              <section
                className="grid gap-2 rounded-card border border-line bg-surface p-4"
                data-testid="staff"
              >
                <h2 className="font-semibold">{t('prep.staff')}</h2>
                <p className="text-ink-soft">{t('prep.peak', { count: data.staff.peakGuests })}</p>
                {data.staff.missing.length === 0 ? (
                  <p>{t('prep.rota_enough')}</p>
                ) : (
                  <ul className="grid gap-1">
                    {data.staff.missing.map((s) => (
                      <li key={`${s.job}${s.from}${s.to}`}>
                        {t('prep.missing', {
                          count: s.count,
                          job: tp(`job.${s.job}`),
                          from: s.from,
                          to: s.to,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
                <div>
                  <LinkButton to="/team/rota" variant="secondary">
                    {t('prep.open_rota')}
                  </LinkButton>
                </div>
              </section>
            )}
            {!data.enough ? (
              <EmptyState title={t('demand.not_enough')} body={t('prep.not_enough_body')} />
            ) : data.lines.length === 0 ? (
              <EmptyState title={t('prep.no_lines')} body={t('prep.no_lines_body')} />
            ) : (
              <>
                {list(
                  t('prep.make'),
                  data.lines.filter((l) => l.prepared),
                )}
                {list(
                  t('prep.fetch'),
                  data.lines.filter((l) => !l.prepared),
                )}
              </>
            )}
            {data.withoutRecipe.length > 0 && (
              <p className="text-ink-soft">
                {t('prep.without_recipe', { dishes: data.withoutRecipe.map(localName).join('، ') })}
              </p>
            )}
          </div>
        )}
      </QueryView>
    </>
  )
}
