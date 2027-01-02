import { REPORT_KINDS, type ReportKind } from '@mubinflow/contracts'
import { useNavigate, useParams } from 'react-router'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { PageHeader, SelectField } from '@/shared/ui'
import { ForecastView } from './forecast-view.tsx'
import { ReportView } from './report-view.tsx'
import { SummariesView } from './summaries-view.tsx'

const GROUPS = {
  sales: ['days', 'hours', 'weekdays', 'channels', 'tables', 'staff', 'branches'],
  menu: ['items', 'sections', 'profit_dishes', 'profit_channels'],
  money: ['methods', 'tax', 'discounts', 'refunds', 'voids'],
  ahead: ['forecast', 'summaries'],
} as const

const PROFIT = ['profit_dishes', 'profit_channels']

const isReport = (value: string): value is ReportKind => (REPORT_KINDS as readonly string[]).includes(value)

export function ReportsPage() {
  const t = useT('insights')
  const { report = 'days' } = useParams()
  const navigate = useNavigate()
  const { can, me } = useSession()
  const hidden = (key: string) =>
    (PROFIT.includes(key) && !can('stock.view_cost')) || (key === 'branches' && me.branches.length < 2)
  const known = report === 'forecast' || report === 'summaries' || isReport(report)
  const current = known && !hidden(report) ? report : 'days'
  const { several } = useLegalEntities()
  return (
    <>
      <PageHeader title={t('reports.title')} intro={t(`about.${current}`)} />
      {several && <p className="mb-3 text-sm text-ink-soft">{t('common:business.summed')}</p>}
      <div className="mb-5 max-w-sm" data-no-print>
        <SelectField
          label={t('reports.choose')}
          value={current}
          onChange={(e) => navigate(`/reports/${e.target.value}`)}
          options={Object.entries(GROUPS).flatMap(([group, keys]) =>
            keys
              .filter((key) => !hidden(key))
              .map((key) => ({ value: key, label: `${t(`groups.${group}`)} · ${t(`report.${key}`)}` })),
          )}
        />
      </div>
      {current === 'forecast' ? (
        <ForecastView />
      ) : current === 'summaries' ? (
        <SummariesView />
      ) : (
        <ReportView key={current} kind={current as ReportKind} />
      )}
    </>
  )
}
