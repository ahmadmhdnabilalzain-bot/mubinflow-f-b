import { type PayChange, type Payroll, peopleApi, type WageFile } from '@mubinflow/contracts'
import { ArrowLeft, FileText, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { today, useDuration, useMonthName } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Stat,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { STATUS_TONE } from './months.tsx'

const REFRESH = [peopleApi.getPayroll, peopleApi.listPayrolls]

export function Month({ id, onBack }: { id: string; onBack: () => void }) {
  const payroll = useApi(peopleApi.getPayroll, { params: { id } })
  return <QueryView query={payroll}>{(data) => <View data={data} onBack={onBack} />}</QueryView>
}

function View({ data, onBack }: { data: Payroll; onBack: () => void }) {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  const monthName = useMonthName()
  const duration = useDuration()
  const toast = useToast()
  const errorText = useErrorText('people')
  const { can } = useSession()
  const [confirming, setConfirming] = useState(false)
  const [paidOn, setPaidOn] = useState(today)
  const [problems, setProblems] = useState<WageFile['problems']>([])
  const fail = (e: unknown) => toast('error', errorText(e))
  const recalculate = useAction(peopleApi.preparePayroll, { refreshes: REFRESH })
  const approve = useAction(peopleApi.approvePayroll, {
    refreshes: REFRESH,
    onDone: () => setConfirming(false),
  })
  const paid = useAction(peopleApi.markPaid, { refreshes: REFRESH })
  const file = useAction(peopleApi.wageFile)
  const makeFile = () =>
    file.mutate(
      { params: { id: data.id } },
      {
        onSuccess: (result) => {
          setProblems(result.problems)
          if (!result.content || !result.fileName) return
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([result.content], { type: 'text/plain' }))
          link.download = result.fileName
          link.click()
          URL.revokeObjectURL(link.href)
          toast('done', t('payroll.wageReady'))
        },
        onError: fail,
      },
    )
  const total = (line: Payroll['lines'][number], kind: string) =>
    [...line.earnings, ...line.deductions]
      .filter((i) => i.kind === kind)
      .reduce((sum, i) => sum + i.amountFils, 0)
  return (
    <>
      <div className="mb-3 print:hidden">
        <Button
          variant="quiet"
          size="sm"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={onBack}
        >
          {t('payroll.back')}
        </Button>
      </div>
      <PageHeader
        title={`${t('payroll.title')} · ${monthName(data.month)}`}
        intro={
          data.paidOn
            ? t('payroll.paidOn', { date: format.date(data.paidOn) })
            : t('payroll.due', { date: format.date(data.dueOn) })
        }
        actions={
          <>
            <ExportButton
              fileName={`payroll-${data.month}`}
              rows={data.lines}
              columns={[
                { header: t('payroll.who'), value: (l) => localName(l) },
                ...(
                  [
                    'basic',
                    'housing',
                    'transport',
                    'other_allowance',
                    'overtime',
                    'night_overtime',
                    'rest_day',
                    'holiday',
                    'unpaid_days',
                    'advance',
                  ] as const
                ).map((k) => ({
                  header: t(`item.${k}`),
                  kind: 'money' as const,
                  value: (l: Payroll['lines'][number]) => total(l, k),
                })),
                { header: t('payroll.gross'), kind: 'money', value: (l) => l.grossFils },
                { header: t('payroll.deductions'), kind: 'money', value: (l) => l.deductionsFils },
                { header: t('payroll.net'), kind: 'money', value: (l) => l.netFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-end gap-3 print:hidden">
        <Badge tone={STATUS_TONE[data.status]}>{t(`payroll.status.${data.status}`)}</Badge>
        <span className="flex-1" />
        {data.status === 'draft' && (
          <>
            <Button
              variant="secondary"
              busy={recalculate.isPending}
              onClick={() => recalculate.mutate({ body: { month: data.month } }, { onError: fail })}
            >
              {t('payroll.recalculate')}
            </Button>
            {can('people.approve_payroll') && (
              <Button onClick={() => setConfirming(true)}>{t('payroll.approve')}</Button>
            )}
          </>
        )}
        {data.status !== 'draft' && (
          <Button
            variant="secondary"
            busy={file.isPending}
            icon={<FileText className="size-4" aria-hidden />}
            onClick={makeFile}
          >
            {t('payroll.wageFile')}
          </Button>
        )}
        {data.status === 'approved' && can('people.approve_payroll') && (
          <>
            <TextField
              label={t('payroll.paidDate')}
              type="date"
              max={today()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
            <Button
              busy={paid.isPending}
              onClick={() => paid.mutate({ params: { id: data.id }, body: { paidOn } }, { onError: fail })}
            >
              {t('payroll.markPaid')}
            </Button>
          </>
        )}
      </div>
      <div className="grid gap-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label={t('payroll.net')}
            value={format.money(data.netFils)}
            note={`${t('payroll.people')}: ${data.staffCount}`}
          />
          <Stat label={t('payroll.gross')} value={format.money(data.grossFils)} />
          <Stat label={t('payroll.deductions')} value={format.money(data.deductionsFils)} />
        </div>
        {problems.length > 0 && (
          <Card title={t('payroll.wageProblems')}>
            <ul className="grid gap-1.5">
              {problems.map((p) => (
                <li key={`${p.staffId}${p.code}`}>
                  {p.name && <strong>{p.name}: </strong>}
                  {t(`problem.${p.code}`)}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {data.status !== 'draft' && (
          <p className="text-sm text-ink-soft print:hidden">{t('payroll.wageHint')}</p>
        )}
        {data.wages && (
          <Wages
            data={data}
            paidOn={paidOn}
            editable={data.status === 'approved' && can('people.approve_payroll')}
          />
        )}
        {data.warnings.length > 0 && data.status === 'draft' && (
          <Card title={t('payroll.warnings')} className="print:hidden">
            <ul className="grid gap-2">
              {data.warnings.map((w) => {
                const line = data.lines.find((l) => l.staffId === w.staffId)
                return (
                  <li key={`${w.staffId}${w.code}${w.month ?? ''}`} className="flex items-start gap-2">
                    <TriangleAlert className="mt-1 size-4 shrink-0 text-warn" aria-hidden />
                    <span>
                      {line && <strong>{localName(line)}: </strong>}
                      {t(`paywarn.${w.code}`, {
                        days: w.days ?? 0,
                        month: w.month ? monthName(w.month) : '',
                        hours: duration(Math.abs(w.minutes ?? 0)),
                      })}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Card>
        )}
        <Changes changes={data.changes} />
        <Table
          caption={t('payroll.title')}
          rows={data.lines}
          rowKey={(l) => l.staffId}
          columns={[
            {
              key: 'name',
              header: t('payroll.who'),
              // A payslip exists once the month is approved.
              cell: (l) =>
                data.status === 'draft' ? (
                  localName(l)
                ) : (
                  <Link
                    className="font-medium text-brand underline underline-offset-4"
                    to={`/print/payslip/${data.id}/${l.staffId}`}
                  >
                    {localName(l)}
                  </Link>
                ),
            },
            {
              key: 'gross',
              header: t('payroll.gross'),
              cell: (l) => format.amount(l.grossFils),
              align: 'end',
              optional: true,
            },
            {
              key: 'deductions',
              header: t('payroll.deductions'),
              cell: (l) => format.amount(l.deductionsFils),
              align: 'end',
              optional: true,
            },
            {
              key: 'net',
              header: t('payroll.net'),
              cell: (l) => <strong>{format.amount(l.netFils)}</strong>,
              align: 'end',
            },
          ]}
        />
      </div>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        size="sm"
        title={t('payroll.approveTitle', { month: monthName(data.month) })}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              busy={approve.isPending}
              onClick={() =>
                approve.mutate(
                  { params: { id: data.id }, body: { netFils: data.netFils } },
                  { onError: fail },
                )
              }
            >
              {t('payroll.approve')}
            </Button>
          </>
        }
      >
        <p>{t('payroll.approveBody', { amount: format.money(data.netFils), count: data.staffCount })}</p>
      </Dialog>
    </>
  )
}

/** How much of the month's wages the bank has moved, against the share the law asks for. */
function Wages({ data, paidOn, editable }: { data: Payroll; paidOn: string; editable: boolean }) {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const record = useAction(peopleApi.recordTransfers, { refreshes: REFRESH, onDone: () => setAmounts({}) })
  const wages = data.wages as NonNullable<Payroll['wages']>
  const entered = Object.entries(amounts).flatMap(([staffId, value]) => {
    const amountFils = Math.round(Number(value) * 100)
    return amountFils > 0 ? [{ staffId, amountFils }] : []
  })
  return (
    <Card title={t('wages.title')}>
      <div className="grid gap-3">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={wages.compliant ? 'good' : 'warn'}>
            {t('wages.share', {
              percent: Math.floor(wages.shareBp / 100),
              required: wages.requiredBp / 100,
            })}
          </Badge>
          <span className="num">
            {format.money(wages.transferredFils)} / {format.money(wages.totalFils)}
          </span>
        </p>
        {!wages.compliant && wages.daysLate > 0 && (
          <p role="alert" className="font-medium text-warn">
            {wages.stage ? t(`wages.stage.${wages.stage.code}`) : t('wages.late')}
            {wages.stage?.uncertain && <span className="block text-sm">{t('wages.uncertain')}</span>}
          </p>
        )}
        {wages.short.length > 0 && (
          <ul className="grid gap-2">
            {wages.short.map((s) => {
              const line = data.lines.find((l) => l.staffId === s.staffId)
              const name = line ? localName(line) : ''
              return (
                <li key={s.staffId} className="flex flex-wrap items-end justify-between gap-3">
                  <span>
                    <strong>{name}</strong> · {t('wages.owed', { amount: format.money(s.shortFils) })}
                  </span>
                  {editable && (
                    <TextField
                      label={t('wages.moved', { name })}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={amounts[s.staffId] ?? ''}
                      onChange={(e) => setAmounts({ ...amounts, [s.staffId]: e.target.value })}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {editable && wages.short.length > 0 && (
          <div className="print:hidden">
            <Button
              variant="secondary"
              disabled={entered.length === 0}
              busy={record.isPending}
              onClick={() =>
                record.mutate(
                  { params: { id: data.id }, body: { paidOn, lines: entered } },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('wages.record')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}

function Changes({ changes }: { changes: PayChange[] }) {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  return (
    <Card title={t('payroll.changes')}>
      {changes.length === 0 ? (
        <p className="text-ink-soft">{t('payroll.noChanges')}</p>
      ) : (
        <ul className="grid gap-2">
          {changes.map((c) => (
            <li key={`${c.staffId}${c.kind}`} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span>
                <strong>{localName(c)}</strong> · {t(`item.${c.kind}`)}
              </span>
              <span className="num">
                {t('payroll.before')} {format.amount(c.beforeFils)} · {t('payroll.now')}{' '}
                <strong>{format.amount(c.nowFils)}</strong>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
