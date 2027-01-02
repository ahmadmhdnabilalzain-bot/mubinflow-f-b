import { ledgerApi, type MonthEnd } from '@mubinflow/contracts'
import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { Accruals } from '@/features/ledger/accruals'
import { todayDate, useMemoText } from '@/features/ledger/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  ConfirmDialog,
  LinkButton,
  PageHeader,
  QueryView,
  ShownOf,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** As many as the endpoint gives at once. */
const ALL = 100_000

/** The month before this one: what an accountant closes. */
const lastMonth = () => {
  const [y, m] = todayDate().split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}

export default function MonthEndPage() {
  const t = useT('ledger')
  const [month, setMonth] = useState(lastMonth)
  const query = useApi(ledgerApi.monthEnd, { query: { month }, live: ['ledger'] })
  return (
    <>
      <PageHeader title={t('month.title')} intro={t('month.intro')} />
      <div className="mb-4 max-w-xs">
        <TextField
          label={t('month.month')}
          type="month"
          dir="ltr"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>
      <QueryView query={query}>{(data) => <Steps data={data} />}</QueryView>
      <Late />
    </>
  )
}

function Steps({ data }: { data: MonthEnd }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { can } = useSession()
  const [confirm, setConfirm] = useState(false)
  const close = useAction(ledgerApi.closePeriod, {
    refreshes: [ledgerApi.monthEnd, ledgerApi.lock],
    onDone: () => {
      setConfirm(false)
      toast('done', t('close.done'))
    },
  })
  const missing = data.steps.filter((s) => !s.done && s.key !== 'over').length
  return (
    <Card
      title={
        data.closed ? t('month.closed') : missing ? t('month.missing', { count: missing }) : t('month.ready')
      }
      actions={
        <>
          <LinkButton variant="secondary" to="/print/bank-report">
            {t('bank_report.open')}
          </LinkButton>
          <LinkButton variant="secondary" to={`/print/month-report/${data.month}`}>
            {t('month.report')}
          </LinkButton>
        </>
      }
    >
      <ul className="grid gap-1">
        {data.steps.map((step) => {
          const Icon = step.info ? Info : step.done ? CircleCheck : CircleAlert
          return (
            <li
              key={step.key}
              className="flex flex-wrap items-center gap-3 border-b border-line py-2 last:border-0"
            >
              <Icon className={step.done ? 'size-5 text-brand' : 'size-5 text-warn'} aria-hidden />
              <span className="flex-1">
                <span className="block">
                  {t(`month.step_${step.key}`)}
                  <span className="sr-only">: {t(step.done ? 'month.done' : 'month.todo')}</span>
                </span>
                {(step.count > 0 || step.amountFils !== 0) && (
                  <span className="block text-sm text-ink-soft">
                    {step.count > 0 && t('month.items', { count: step.count })}
                    {step.count > 0 && step.amountFils !== 0 && ' · '}
                    {step.amountFils !== 0 && <bdi>{format.money(step.amountFils)}</bdi>}
                  </span>
                )}
              </span>
              {step.link && !step.done && (
                <LinkButton variant="quiet" size="sm" to={step.link}>
                  {t('month.open')}
                </LinkButton>
              )}
              {step.key === 'accruals' && can('ledger.manage') && !data.closed && (
                <Accruals
                  key={data.month}
                  month={data.month}
                  to={data.to}
                  done={step.done}
                  answeredBranches={data.answeredBranches}
                />
              )}
            </li>
          )
        })}
      </ul>
      {data.canClose && can('ledger.manage') && (
        <div className="mt-4">
          <Button onClick={() => setConfirm(true)}>{t('month.close', { date: format.date(data.to) })}</Button>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() =>
          close.mutate({ body: { through: data.to } }, { onError: (e) => toast('error', errorText(e)) })
        }
        title={t('close.confirm', { date: format.date(data.to) })}
        body={missing ? t('month.close_anyway', { count: missing }) : t('close.confirm_body')}
        action={t('close.action')}
        busy={close.isPending}
      />
    </Card>
  )
}

function Late() {
  const t = useT('ledger')
  const format = useFormat()
  const memo = useMemoText()
  const [limit, setLimit] = useState<number>()
  const late = useApi(ledgerApi.lateEntries, {
    query: limit ? { limit } : {},
    live: ['ledger'],
    keepPrevious: true,
  })
  if (!late.data?.items.length) return null
  return (
    <section className="mt-6 grid gap-2">
      <h2 className="font-semibold">{t('month.late')}</h2>
      <p className="text-sm text-ink-soft">{t('month.late_intro')}</p>
      <Table
        caption={t('month.late')}
        rows={late.data.items}
        rowKey={(e) => e.id}
        columns={[
          { key: 'what', header: t('what'), cell: (e) => memo(e) },
          { key: 'belongs', header: t('month.belongs'), cell: (e) => format.date(e.originalDate) },
          { key: 'booked', header: t('month.booked'), cell: (e) => format.date(e.bookedOn) },
          {
            key: 'amount',
            header: t('amount'),
            align: 'end',
            cell: (e) => <bdi>{format.money(e.totalFils)}</bdi>,
          },
        ]}
      />
      <ShownOf shown={late.data.items.length} total={late.data.total} onAll={() => setLimit(ALL)} />
    </section>
  )
}
