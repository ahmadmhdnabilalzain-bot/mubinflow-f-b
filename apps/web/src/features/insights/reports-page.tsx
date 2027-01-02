import { REPORT_KINDS, type ReportKind } from '@mubinflow/contracts'
import { useNavigate, useParams } from 'react-router'
import { useLegalEntities } from '@/entities/legal-entity'
import { MissingBranches } from '@/entities/reach'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { PageHeader, SelectField } from '@/shared/ui'
import { ActionsView } from './actions-view.tsx'
import { AskView } from './ask-view.tsx'
import { BranchCausesView } from './branch-causes-view.tsx'
import { ChangesView } from './changes-view.tsx'
import { CustomView } from './custom-view.tsx'
import { DemandView } from './demand-view.tsx'
import { ForecastView } from './forecast-view.tsx'
import { LostView } from './lost-view.tsx'
import { NeighboursView } from './neighbours-view.tsx'
import { PlansView } from './plans-view.tsx'
import { PrepView } from './prep-view.tsx'
import { ReportView } from './report-view.tsx'
import { SeatsView } from './seats-view.tsx'
import { SummariesView } from './summaries-view.tsx'
import { TownView } from './town-view.tsx'
import { TrialsView } from './trials-view.tsx'
import { WhatIfView } from './what-if-view.tsx'

const GROUPS = {
  sales: ['days', 'hours', 'weekdays', 'channels', 'tables', 'staff', 'branches', 'why_branches', 'custom'],
  menu: ['items', 'sections', 'brands', 'profit_dishes', 'profit_channels'],
  money: ['prime', 'methods', 'tax', 'discounts', 'refunds', 'voids'],
  ahead: ['ask', 'forecast', 'town', 'dishes', 'prep', 'lost', 'what_if', 'plans', 'actions', 'summaries'],
  better: ['changes', 'trials', 'seats', 'neighbours'],
} as const

/** Pages of their own beside the table reports. */
const OWN_VIEWS = [...GROUPS.ahead, ...GROUPS.better, 'why_branches', 'custom'] as const

const PROFIT = ['profit_dishes', 'profit_channels']

const isReport = (value: string): value is ReportKind => (REPORT_KINDS as readonly string[]).includes(value)

export function ReportsPage() {
  const t = useT('insights')
  const { report = 'days' } = useParams()
  const navigate = useNavigate()
  const { can, me } = useSession()
  const hidden = (key: string) =>
    ([...PROFIT, 'what_if', 'actions', 'prime'].includes(key) && !can('stock.view_cost')) ||
    (['prime', 'plans'].includes(key) && !can('ledger.view')) ||
    (['branches', 'why_branches'].includes(key) && me.branches.length < 2)
  const known = (OWN_VIEWS as readonly string[]).includes(report) || isReport(report)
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
          // The address as it is now: a period chosen a moment ago may not have been drawn yet.
          onChange={(e) =>
            navigate({ pathname: `/reports/${e.target.value}`, search: window.location.search })
          }
          options={Object.entries(GROUPS).flatMap(([group, keys]) =>
            keys
              .filter((key) => !hidden(key))
              .map((key) => ({ value: key, label: `${t(`groups.${group}`)} · ${t(`report.${key}`)}` })),
          )}
        />
      </div>
      {/* Reports with a filter bar say it there, for their own period. */}
      {(OWN_VIEWS as readonly string[]).includes(current) && current !== 'lost' && <MissingBranches />}
      {current === 'forecast' ? (
        <ForecastView />
      ) : current === 'dishes' ? (
        <DemandView />
      ) : current === 'prep' ? (
        <PrepView />
      ) : current === 'lost' ? (
        <LostView />
      ) : current === 'what_if' ? (
        <WhatIfView />
      ) : current === 'plans' ? (
        <PlansView />
      ) : current === 'why_branches' ? (
        <BranchCausesView />
      ) : current === 'actions' ? (
        <ActionsView />
      ) : current === 'custom' ? (
        <CustomView />
      ) : current === 'ask' ? (
        <AskView />
      ) : current === 'summaries' ? (
        <SummariesView />
      ) : current === 'changes' ? (
        <ChangesView />
      ) : current === 'trials' ? (
        <TrialsView />
      ) : current === 'neighbours' ? (
        <NeighboursView />
      ) : current === 'town' ? (
        <TownView />
      ) : current === 'seats' ? (
        <SeatsView />
      ) : (
        <ReportView key={current} kind={current as ReportKind} />
      )}
    </>
  )
}
