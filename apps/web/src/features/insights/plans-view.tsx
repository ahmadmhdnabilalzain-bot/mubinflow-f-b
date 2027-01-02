import { insightsApi, type VenuePlan } from '@mubinflow/contracts'
import { type ReactNode, useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, QueryView, SelectField, Stat, TextField } from '@/shared/ui'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`

/** A typed number within its limits, or nothing for an empty or half typed field. */
const typed = (text: string, min: number, max: number) => {
  const value = Number(text)
  return text.trim() !== '' && Number.isFinite(value) && value >= min && value <= max ? value : undefined
}

function PlanCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid content-start gap-3 rounded-card border border-line bg-surface p-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/** Other opening hours, other wages or one more branch, tried against four weeks that happened. Nothing is saved. */
export function PlansView() {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me, branch } = useSession()
  const [branchId, setBranchId] = useState(branch.id)
  const [opensAt, setOpensAt] = useState('')
  const [wage, setWage] = useState('')
  const [size, setSize] = useState('')
  const [costs, setCosts] = useState('')
  const [setUp, setSetUp] = useState('')

  const wagePercent = typed(wage, -50, 100)
  const sizePercent = typed(size, 10, 300)
  const costsAed = typed(costs, 0, 10_000_000)
  const setUpAed = typed(setUp, 0, 100_000_000)
  const query = useApi(insightsApi.plan, {
    query: {
      branchId,
      ...(opensAt === '' ? {} : { opensAt: Number(opensAt) }),
      ...(wagePercent ? { wageBp: Math.round(wagePercent * 100) } : {}),
      ...(sizePercent === undefined ? {} : { sizeBp: Math.round(sizePercent * 100) }),
      ...(costsAed === undefined ? {} : { otherFils: Math.round(costsAed * 100) }),
      ...(setUpAed === undefined ? {} : { setUpFils: Math.round(setUpAed * 100) }),
    },
    keepPrevious: true,
  })
  const signed = (fils: number) => `${fils > 0 ? '+' : ''}${format.money(fils)}`

  const hours = (data: VenuePlan) => (
    <PlanCard title={t('plans.hours')}>
      {data.opensAt === null || data.closesAt === null ? (
        <p className="text-ink-soft">{t('plans.no_hours')}</p>
      ) : (
        <>
          <p className="text-ink-soft">
            {t('plans.now', { from: clock(data.opensAt), to: clock(data.closesAt) })}
          </p>
          <SelectField
            label={t('plans.open_at')}
            value={opensAt}
            onChange={(e) => setOpensAt(e.target.value)}
            options={[
              { value: '', label: t('plans.choose_hour') },
              ...HOURS.map((h) => ({ value: String(h), label: clock(h) })),
            ]}
          />
          {data.hours && (
            <div className="grid gap-1" data-testid="plan-hours">
              {data.hours.changeFils !== null && data.hours.salesChangeFils !== null && (
                <>
                  <p className="text-lg font-semibold num">
                    {t('plans.left_change', { amount: signed(data.hours.changeFils) })}
                  </p>
                  <p>{t('plans.sales_change', { amount: signed(data.hours.salesChangeFils) })}</p>
                </>
              )}
              <p>{t('plans.staff_change', { amount: signed(data.hours.staffChangeFils) })}</p>
              {data.hours.breakEvenPerDayFils !== null && (
                <p>{t('plans.break_even', { amount: format.money(data.hours.breakEvenPerDayFils) })}</p>
              )}
              <p className="text-sm text-ink-soft">{t(`plans.from_${data.hours.from}`)}</p>
            </div>
          )}
        </>
      )}
    </PlanCard>
  )

  const wages = (data: VenuePlan) => (
    <PlanCard title={t('plans.wages')}>
      <p className="text-ink-soft">{t('plans.wages_now', { amount: format.money(data.weeks.staffFils) })}</p>
      <TextField
        label={t('plans.wage_percent')}
        inputMode="decimal"
        value={wage}
        onChange={(e) => setWage(e.target.value)}
      />
      {data.wages && (
        <div className="grid gap-1" data-testid="plan-wages">
          <p className="text-lg font-semibold num">
            {t('plans.left_change', { amount: signed(-data.wages.costFils) })}
          </p>
          {data.wages.costFils > 0 && data.wages.moreSalesFils !== null && data.wages.priceBp !== null && (
            <>
              <p>{t('plans.more_sales', { amount: format.money(data.wages.moreSalesFils) })}</p>
              <p>{t('plans.or_prices', { percent: format.percent(data.wages.priceBp) })}</p>
            </>
          )}
        </div>
      )}
    </PlanCard>
  )

  const newBranch = (data: VenuePlan) => (
    <PlanCard title={t('plans.branch')}>
      <TextField
        label={t('plans.size')}
        inputMode="decimal"
        value={size}
        onChange={(e) => setSize(e.target.value)}
      />
      <TextField
        label={t('plans.costs')}
        inputMode="decimal"
        value={costs}
        onChange={(e) => setCosts(e.target.value)}
      />
      <TextField
        label={t('plans.set_up')}
        inputMode="decimal"
        value={setUp}
        onChange={(e) => setSetUp(e.target.value)}
      />
      {data.newBranch && (
        <div className="grid gap-1" data-testid="plan-branch">
          <p className="text-lg font-semibold num">
            {t('plans.leaves', { amount: format.money(data.newBranch.leftFils) })}
          </p>
          <p>{t('plans.branch_sales', { amount: format.money(data.newBranch.salesFils) })}</p>
          <p>{t('plans.branch_costs', { amount: format.money(data.newBranch.otherFils) })}</p>
          {setUpAed !== undefined && setUpAed > 0 && (
            <p>
              {data.newBranch.paybackMonths === null
                ? t('plans.never_back')
                : t('plans.payback', { count: data.newBranch.paybackMonths })}
            </p>
          )}
        </div>
      )}
    </PlanCard>
  )

  return (
    <div className="grid gap-4">
      {me.branches.length > 1 && (
        <div className="max-w-xs">
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value)
              setOpensAt('')
            }}
            options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        </div>
      )}
      <QueryView query={query}>
        {(data) =>
          data.tradingDays === 0 ? (
            <EmptyState title={t('demand.not_enough')} body={t('plans.empty_body')} />
          ) : (
            <>
              <p className="text-sm text-ink-soft">
                {t('plans.basis', {
                  from: format.date(data.from),
                  to: format.date(data.to),
                  days: data.tradingDays,
                })}
                {data.tradingDays < 7 && ` ${t('what_if.rough', { count: data.tradingDays })}`}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label={t('plans.sales')} value={format.money(data.weeks.salesFils)} />
                <Stat label={t('plans.food')} value={format.money(data.weeks.foodFils)} />
                <Stat label={t('plans.staff')} value={format.money(data.weeks.staffFils)} />
                <Stat
                  label={t('plans.left')}
                  value={format.money(data.weeks.leftFils)}
                  {...(data.weeks.leftFils < 0 ? { tone: 'danger' as const } : {})}
                />
              </div>
            </>
          )
        }
      </QueryView>
      {/* Outside the view above: it goes still while new figures load, and these are being typed into. */}
      {query.data && query.data.tradingDays > 0 && (
        <div className="grid gap-3 lg:grid-cols-3">
          {hours(query.data)}
          {wages(query.data)}
          {newBranch(query.data)}
        </div>
      )}
    </div>
  )
}
