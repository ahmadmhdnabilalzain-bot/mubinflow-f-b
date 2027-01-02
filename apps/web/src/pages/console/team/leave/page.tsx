import {
  type HolidayYearView,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveType,
  peopleApi,
} from '@mubinflow/contracts'
import { Paperclip, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { today } from '@/features/people/common'
import { DaysOwed } from '@/features/people/days-owed'
import { LeaveForm } from '@/features/people/leave-form'
import { useLeaveKindName } from '@/features/people/leave-kind'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  IconButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [peopleApi.listLeave]
const TONE = { requested: 'warn', approved: 'good', rejected: 'neutral', cancelled: 'neutral' } as const

export default function LeavePage() {
  const t = useT('people')
  const [tab, setTab] = useState('requests')
  const [adding, setAdding] = useState(false)
  const leave = useApi(peopleApi.listLeave, { live: ['people.leave'] })
  return (
    <>
      <PageHeader
        title={t('leave.title')}
        intro={t('leave.intro')}
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('leave.add')}
          </Button>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'requests',
            label: t('leave.requests'),
            content: <QueryView query={leave}>{(data) => <Requests items={data.requests} />}</QueryView>,
          },
          {
            key: 'balances',
            label: t('leave.balances'),
            content: <QueryView query={leave}>{(data) => <Balances items={data.balances} />}</QueryView>,
          },
          { key: 'owed', label: t('owed.tab'), content: <DaysOwed /> },
          { key: 'holidays', label: t('leave.holidays'), content: <Holidays /> },
        ]}
      />
      {adding && (
        <AddDialog
          balances={leave.data?.balances ?? []}
          types={leave.data?.types ?? []}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}

function Requests({ items }: { items: LeaveRequest[] }) {
  const t = useT('people')
  const kindName = useLeaveKindName()
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const decide = useAction(peopleApi.decideLeave, { refreshes: REFRESH })
  const answer = (id: string, approve: boolean) =>
    decide.mutate({ params: { id }, body: { approve } }, { onError: (e) => toast('error', errorText(e)) })
  const waiting = items.filter((r) => r.status === 'requested')
  if (items.length === 0) return <EmptyState title={t('leave.none')} />
  const period = (r: LeaveRequest) =>
    r.from === r.to ? format.date(r.from) : `${format.date(r.from)} – ${format.date(r.to)}`
  return (
    <div className="grid gap-5">
      {waiting.length > 0 && (
        <Card title={t('leave.waiting')}>
          <ul className="grid gap-3">
            {waiting.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3">
                <span className="flex-1">
                  <strong>{localName(r)}</strong> · {kindName(r)} · {period(r)} (
                  {t('my.daysValue', { count: r.days })})
                  {r.note && <span className="block text-sm text-ink-soft">{r.note}</span>}
                </span>
                {r.fileId && (
                  <a
                    href={fileUrl(r.fileId)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-brand underline"
                  >
                    <Paperclip className="size-4" aria-hidden />
                    {t('doc.open')}
                  </a>
                )}
                <Button size="sm" onClick={() => answer(r.id, true)}>
                  {t('leave.approve')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => answer(r.id, false)}>
                  {t('leave.refuse')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="flex justify-end gap-2">
        <ExportButton
          fileName="leave"
          rows={items}
          columns={[
            { header: t('staff.name'), value: (r) => localName(r) },
            { header: t('leave.kind'), value: kindName },
            { header: t('leave.from'), kind: 'date', value: (r) => r.from },
            { header: t('leave.to'), kind: 'date', value: (r) => r.to },
            { header: t('leave.days'), kind: 'number', value: (r) => r.days },
            { header: t('att.state'), value: (r) => t(`leave.status.${r.status}`) },
          ]}
        />
        <PrintButton />
      </div>
      <Table
        caption={t('leave.requests')}
        rows={items}
        rowKey={(r) => r.id}
        columns={[
          { key: 'name', header: t('staff.name'), cell: localName },
          { key: 'kind', header: t('leave.kind'), cell: kindName, optional: true },
          { key: 'dates', header: t('leave.dates'), cell: period },
          {
            key: 'days',
            header: t('leave.days'),
            cell: (r) => format.number(r.days),
            align: 'end',
            optional: true,
          },
          {
            key: 'state',
            header: t('att.state'),
            cell: (r) => <Badge tone={TONE[r.status]}>{t(`leave.status.${r.status}`)}</Badge>,
          },
        ]}
      />
    </div>
  )
}

function Balances({ items }: { items: LeaveBalance[] }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [editing, setEditing] = useState<LeaveBalance | null>(null)
  const [days, setDays] = useState('0')
  const [reason, setReason] = useState('')
  const adjust = useAction(peopleApi.adjustLeave, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('common:saved'))
      setEditing(null)
    },
  })
  const sick = (b: LeaveBalance) => `${b.sickFullUsed} / ${b.sickHalfUsed} / ${b.sickUnpaidUsed}`
  return (
    <>
      <Table
        caption={t('leave.balances')}
        rows={items}
        rowKey={(b) => b.staffId}
        onOpen={(b) => {
          setEditing(b)
          setDays(String(b.annualMilli / 1000))
          setReason(t('leave.opening'))
        }}
        columns={[
          { key: 'name', header: t('staff.name'), cell: localName },
          {
            key: 'annual',
            header: t('leave.annualLeft'),
            cell: (b) => format.number(b.annualMilli / 1000),
            align: 'end',
          },
          {
            key: 'sick',
            header: t('leave.sick'),
            cell: (b) => <span dir="ltr">{sick(b)}</span>,
            align: 'end',
            optional: true,
          },
        ]}
      />
      {editing && (
        <Dialog
          open
          size="sm"
          onClose={() => setEditing(null)}
          title={t('leave.setBalance')}
          description={localName(editing)}
          footer={
            <Button
              busy={adjust.isPending}
              disabled={!reason.trim() || Number.isNaN(Number(days))}
              onClick={() =>
                adjust.mutate({
                  body: {
                    staffId: editing.staffId,
                    daysMilli: Math.round(Number(days) * 1000) - editing.annualMilli,
                    reason,
                  },
                })
              }
            >
              {t('common:save')}
            </Button>
          }
        >
          <div className="grid gap-3">
            {adjust.error && (
              <p role="alert" className="text-danger">
                {errorText(adjust.error)}
              </p>
            )}
            <TextField
              label={t('leave.newBalance')}
              type="number"
              step="0.5"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
            <TextField label={t('leave.why')} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </Dialog>
      )}
    </>
  )
}

function AddDialog({
  balances,
  types,
  onClose,
}: {
  balances: LeaveBalance[]
  types: LeaveType[]
  onClose: () => void
}) {
  const t = useT('people')
  const localName = useLocalName()
  const toast = useToast()
  const [staffId, setStaff] = useState('')
  const add = useAction(peopleApi.addLeave, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} title={t('leave.add')}>
      <div className="grid gap-3">
        <SelectField
          label={t('leave.who')}
          placeholder={t('leave.choose')}
          value={staffId}
          onChange={(e) => setStaff(e.target.value)}
          options={balances.map((b) => ({ value: b.staffId, label: localName(b) }))}
        />
        <LeaveForm
          types={types}
          action={t('leave.add')}
          busy={add.isPending}
          error={add.error}
          disabled={!staffId}
          onSubmit={(body) => add.mutate({ body: { ...body, staffId } })}
        />
      </div>
    </Dialog>
  )
}

function Holidays() {
  const t = useT('people')
  const current = Number(today().slice(0, 4))
  const [year, setYear] = useState(current)
  const holidays = useApi(peopleApi.holidays, { params: { year: String(year) } })
  return (
    <div className="grid max-w-3xl gap-4">
      <SelectField
        className="max-w-40"
        label={t('leave.year')}
        value={String(year)}
        onChange={(e) => setYear(Number(e.target.value))}
        options={[current - 1, current, current + 1].map((y) => ({ value: String(y), label: String(y) }))}
      />
      <QueryView query={holidays}>
        {(data) => <HolidayForm key={`${data.year}-${data.confirmed}`} data={data} />}
      </QueryView>
    </div>
  )
}

function HolidayForm({ data }: { data: HolidayYearView }) {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const { can } = useSession()
  const [days, setDays] = useState(data.days)
  const [ramadanFrom, setFrom] = useState(data.ramadanFrom ?? '')
  const [ramadanTo, setTo] = useState(data.ramadanTo ?? '')
  const save = useAction(peopleApi.saveHolidays, {
    refreshes: [peopleApi.holidays],
    onDone: () => toast('done', t('common:saved')),
  })
  const editable = can('people.manage_staff')
  const set = (i: number, next: Partial<(typeof days)[number]>) =>
    setDays(days.map((d, j) => (j === i ? { ...d, ...next } : d)))
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({
          params: { year: String(data.year) },
          body: { days, ramadanFrom: ramadanFrom || null, ramadanTo: ramadanTo || null },
        })
      }}
    >
      <p className={data.confirmed ? 'text-ink-soft' : 'rounded-control bg-warn-soft p-3 text-warn'}>
        {t(data.confirmed ? 'leave.confirmed' : 'leave.estimated')}
      </p>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <ul className="grid gap-3">
        {days.map((day, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place
            key={i}
            className="grid grid-cols-[1fr_auto] items-end gap-2 border-b border-line pb-3 sm:grid-cols-[10rem_1fr_1fr_auto_auto]"
          >
            <TextField
              label={t('att.date')}
              type="date"
              value={day.date}
              onChange={(e) => set(i, { date: e.target.value })}
            />
            <TextField
              className="order-3 sm:order-none"
              label={t('leave.holidayName')}
              dir="ltr"
              value={day.name}
              onChange={(e) => set(i, { name: e.target.value })}
            />
            <TextField
              className="order-4 sm:order-none"
              label={t('leave.holidayNameAr')}
              dir="rtl"
              lang="ar"
              value={day.nameAr}
              onChange={(e) => set(i, { nameAr: e.target.value })}
            />
            <span className="order-5 self-center sm:order-none">
              {day.estimated && <Badge tone="warn">{t('leave.estimatedMark')}</Badge>}
            </span>
            <IconButton label={t('common:delete')} onClick={() => setDays(days.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          </li>
        ))}
      </ul>
      {editable && (
        <>
          <Button
            variant="secondary"
            onClick={() =>
              setDays([...days, { date: `${data.year}-01-01`, name: '', nameAr: '', estimated: false }])
            }
          >
            {t('leave.addDay')}
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t('leave.ramadanFrom')}
              type="date"
              value={ramadanFrom}
              onChange={(e) => setFrom(e.target.value)}
            />
            <TextField
              label={t('leave.ramadanTo')}
              type="date"
              value={ramadanTo}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            busy={save.isPending}
            disabled={days.some((d) => !d.name || !d.nameAr || !d.date)}
          >
            {t('leave.confirmDays')}
          </Button>
        </>
      )}
    </form>
  )
}
