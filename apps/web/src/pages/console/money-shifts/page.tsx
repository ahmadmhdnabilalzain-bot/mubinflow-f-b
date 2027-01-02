import { paymentsApi, type ShiftSummary } from '@mubinflow/contracts'
import { businessDay, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { CameraButton } from '@/features/cameras/camera-button'
import { PrintReportButton } from '@/features/payments/print-report-button.tsx'
import { ReportView } from '@/features/payments/report-view.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextField,
} from '@/shared/ui'
import { BankDeposits } from './deposits.tsx'

const weekAgo = () => localDate(new Date(Date.now() - 6 * 86_400_000))
const differenceOf = (s: ShiftSummary) =>
  s.status === 'closed' ? (s.countedCashFils ?? 0) - (s.expectedCashFils ?? 0) : null

/** Every shift and what its drawer was short or over. Open one for its report, or a whole day. */
export default function ShiftsPage() {
  const t = useT('payments')
  const format = useFormat()
  const [from, setFrom] = useState(weekAgo)
  // After midnight the day that is closing is still yesterday.
  const { branch } = useSession()
  const [to, setTo] = useState(() => businessDay(new Date(), branch.closingHour))
  const [shift, setShift] = useState<ShiftSummary | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const query = useApi(paymentsApi.shifts, { query: { from, to }, live: ['payments'], keepPrevious: true })
  const rows = query.data ?? []
  const difference = (s: ShiftSummary) => {
    const fils = differenceOf(s)
    if (fils === null) return t('shifts.still_open')
    if (fils === 0) return t('shift.no_difference')
    return fils > 0
      ? t('shift.over', { amount: format.money(fils) })
      : t('shift.short', { amount: format.money(-fils) })
  }
  return (
    <>
      <PageHeader
        title={t('nav.shifts')}
        intro={t('shifts.intro')}
        actions={
          <>
            <Button variant="secondary" onClick={() => setDay(to)}>
              {t('shifts.day_report')}
            </Button>
            <ExportButton
              fileName={`shifts-${from}-${to}`}
              rows={rows}
              columns={[
                { header: t('shifts.day'), value: (s) => s.businessDay },
                { header: t('shifts.who'), value: (s) => s.userName },
                { header: t('shift.drawer'), value: (s) => s.drawer },
                { header: t('report.expected'), kind: 'money', value: (s) => s.expectedCashFils },
                { header: t('report.counted'), kind: 'money', value: (s) => s.countedCashFils },
                { header: t('shifts.difference'), kind: 'money', value: differenceOf },
                { header: t('shift.why'), value: (s) => s.differenceReason },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:w-1/2" data-no-print>
        <TextField
          label={t('list.from')}
          type="date"
          value={from}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
        />
        <TextField
          label={t('list.to')}
          type="date"
          value={to}
          onChange={(e) => e.target.value && setTo(e.target.value)}
        />
      </div>
      <QueryView query={query}>
        {() =>
          rows.length === 0 ? (
            <EmptyState
              title={t('shifts.none')}
              body={t('shifts.none_hint')}
              action={<LinkButton to="/pos/shift">{t('till.open_shift')}</LinkButton>}
            />
          ) : (
            <Table
              caption={t('nav.shifts')}
              rows={rows}
              rowKey={(s) => s.id}
              onOpen={setShift}
              columns={[
                { key: 'who', header: t('shifts.who'), cell: (s) => `${s.userName} · ${s.drawer}` },
                {
                  key: 'day',
                  header: t('shifts.day'),
                  optional: true,
                  cell: (s) => format.date(s.businessDay),
                },
                {
                  key: 'counted',
                  header: t('report.counted'),
                  align: 'end',
                  optional: true,
                  cell: (s) => (s.countedCashFils === null ? '' : format.money(s.countedCashFils)),
                },
                {
                  key: 'difference',
                  header: t('shifts.difference'),
                  cell: (s) => (
                    <span className={(differenceOf(s) ?? 0) < 0 ? 'font-semibold text-danger' : ''}>
                      {difference(s)}
                      {s.differenceReason ? ` · ${s.differenceReason}` : ''}
                    </span>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
      <BankDeposits from={from} to={to} />
      {shift && <ShiftDialog shift={shift} onClose={() => setShift(null)} />}
      {day && <DayDialog day={day} onClose={() => setDay(null)} />}
    </>
  )
}

function ShiftDialog({ shift, onClose }: { shift: ShiftSummary; onClose: () => void }) {
  const t = useT('payments')
  const { branch } = useSession()
  const report = useApi(paymentsApi.shiftReport, { params: { id: shift.id } })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${shift.status === 'closed' ? t('shifts.z_report') : t('shift.x_report')} · ${shift.userName}`}
      footer={<PrintButton />}
    >
      {shift.closedAt && branch && shift.countedCashFils !== shift.expectedCashFils && (
        <div className="print:hidden">
          <CameraButton
            event={{ about: 'difference', ref: shift.id, at: shift.closedAt, branchId: branch.id }}
          />
        </div>
      )}
      <QueryView query={report}>{(data) => <ReportView report={data} />}</QueryView>
      <PrintReportButton of={{ shiftId: shift.id }} />
    </Dialog>
  )
}

function DayDialog({ day, onClose }: { day: string; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const report = useApi(paymentsApi.dayReport, { params: { day } })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t('shifts.day_report')} · ${format.date(day)}`}
      footer={<PrintButton />}
    >
      <QueryView query={report}>{(data) => <ReportView report={data} />}</QueryView>
      <PrintReportButton of={{ day }} />
    </Dialog>
  )
}
