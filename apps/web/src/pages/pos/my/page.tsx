import { identityApi, type LeaveRequest, peopleApi, type Shift } from '@mubinflow/contracts'
import { Home, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { signInPath, useSession } from '@/entities/session'
import { MyContests } from '@/features/contests/my-contests'
import { MyAnnouncements } from '@/features/people/announcements'
import { ClockPanel } from '@/features/people/clock-panel'
import { thisMonth, today, useDuration, useMonthName } from '@/features/people/common'
import { MyFirstDay } from '@/features/people/first-day'
import { MyHandovers } from '@/features/people/handover'
import { StaffHelp } from '@/features/people/help'
import { LeaveForm } from '@/features/people/leave-form'
import { useLeaveKindName } from '@/features/people/leave-kind'
import { MyLessons } from '@/features/people/lessons'
import { MyDataCard } from '@/features/people/my-data'
import { MyPapers } from '@/features/people/my-papers'
import { MyTips } from '@/features/people/my-tips'
import { StaffNotes } from '@/features/people/notes'
import { PulseTap } from '@/features/people/pulse'
import { StaffLanguagePicker } from '@/features/people/staff-language'
import { TakeShiftNote } from '@/features/people/swap-check'
import { TaskLists } from '@/features/people/task-lists'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  IconButton,
  QueryView,
  SelectField,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('people')
  return (error: unknown) => toast('error', errorText(error))
}

/** Added to a phone's home screen from here, the app opens on the person's own page. */
function usePhoneApp() {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    const before = link?.getAttribute('href')
    link?.setAttribute('href', '/my.webmanifest')
    return () => {
      if (before) link?.setAttribute('href', before)
    }
  }, [])
}

/** A staff member's own corner, made for a phone: today, my shifts, my hours, my leave, my pay. */
export default function MyPage() {
  usePhoneApp()
  const t = useT('people')
  const { me } = useSession()
  const navigate = useNavigate()
  const [tab, setTab] = useState('today')
  const logout = useAction(identityApi.logout, { onDone: () => navigate(signInPath()) })
  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <Link
          to="/"
          aria-label={t('my.home')}
          title={t('my.home')}
          className="grid size-14 place-items-center rounded-control hover:bg-sunken"
        >
          <Home className="size-6" aria-hidden />
        </Link>
        <h1 className="flex-1 text-lg font-semibold">{t('my.title')}</h1>
        <StaffLanguagePicker person={me.user.id} signedIn />
        <IconButton label={t('identity:signOut')} size="lg" onClick={() => logout.mutate({})}>
          <LogOut className="size-6 rtl:-scale-x-100" aria-hidden />
        </IconButton>
      </header>
      <main className="mx-auto w-full max-w-lg px-4 py-4">
        <p className="mb-3 text-ink-soft">{me.user.name}</p>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'today', label: t('my.today'), content: <Today /> },
            { key: 'shifts', label: t('my.shifts'), content: <Shifts /> },
            { key: 'hours', label: t('my.hours'), content: <Hours /> },
            { key: 'leave', label: t('my.leave'), content: <MyLeave /> },
            {
              key: 'pay',
              label: t('my.pay'),
              content: (
                <div className="grid gap-4">
                  <MyTips />
                  <Payslips />
                  <MyDataCard />
                </div>
              ),
            },
          ]}
        />
      </main>
    </div>
  )
}

function Today() {
  const t = useT('people')
  return (
    <div className="grid gap-6">
      <Card>
        <ClockPanel />
      </Card>
      <MyFirstDay />
      <PulseTap />
      <MyContests />
      <MyLessons />
      <MyAnnouncements />
      <MyHandovers />
      <StaffNotes />
      <StaffHelp />
      <MyPapers />
      <section>
        <h2 className="mb-3 text-lg font-semibold">{t('my.tasks')}</h2>
        <TaskLists />
      </section>
    </div>
  )
}

function Shifts() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const fail = useFail()
  const rota = useApi(peopleApi.myRota, { live: ['people.rota'] })
  const [giving, setGiving] = useState<Shift | null>(null)
  const [to, setTo] = useState('')
  const refreshes = [peopleApi.myRota]
  const request = useAction(peopleApi.requestSwap, { refreshes, onDone: () => setGiving(null) })
  const answer = useAction(peopleApi.answerSwap, { refreshes })
  const when = (s: { day: string; from: string; to: string }) => (
    <>
      <span className="block font-semibold">
        {t(`weekday.${new Date(`${s.day}T12:00:00Z`).getUTCDay()}`)} · {format.date(s.day)}
      </span>
      <span dir="ltr" className="num text-lg">
        {s.from}–{s.to}
      </span>
    </>
  )
  return (
    <QueryView query={rota}>
      {(data) => (
        <div className="grid gap-4">
          {data.offered.length > 0 && (
            <Card title={t('my.offers')}>
              <ul className="grid gap-3">
                {data.offered.map((swap) => (
                  <li key={swap.id} className="flex items-center gap-3">
                    <div className="flex-1">
                      {when(swap)}
                      <span className="block text-sm text-ink-soft">{localName(swap.fromStaff)}</span>
                      {swap.check && <TakeShiftNote check={swap.check} />}
                    </div>
                    <Button
                      size="lg"
                      onClick={() =>
                        answer.mutate(
                          { params: { id: swap.id }, body: { answer: 'accept' } },
                          { onError: fail },
                        )
                      }
                    >
                      {t('my.take')}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {data.shifts.length === 0 ? (
            <EmptyState title={t('my.noShifts')} />
          ) : (
            <ul className="grid gap-3">
              {data.shifts.map((shift) => {
                const swap = data.mine.find(
                  (s) => s.shiftId === shift.id && (s.status === 'requested' || s.status === 'accepted'),
                )
                return (
                  <li
                    key={shift.id}
                    className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4"
                  >
                    <div className="flex-1">
                      {when(shift)}
                      <span className="block text-sm text-ink-soft">
                        {t(`job.${shift.job}`)} ·{' '}
                        {localName({ name: shift.branchName, nameAr: shift.branchNameAr })}
                      </span>
                    </div>
                    {swap ? (
                      <div className="grid justify-items-end gap-2">
                        <Badge tone="warn">
                          {t(swap.status === 'accepted' ? 'my.waitingManager' : 'my.waiting')}
                        </Badge>
                        <Button
                          variant="quiet"
                          onClick={() =>
                            answer.mutate(
                              { params: { id: swap.id }, body: { answer: 'cancel' } },
                              { onError: fail },
                            )
                          }
                        >
                          {t('my.cancelSwap')}
                        </Button>
                      </div>
                    ) : (
                      shift.day >= today() && (
                        <Button
                          variant="secondary"
                          size="lg"
                          onClick={() => {
                            setTo('')
                            setGiving(shift)
                          }}
                        >
                          {t('my.give')}
                        </Button>
                      )
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <Dialog
            open={!!giving}
            onClose={() => setGiving(null)}
            title={t('my.give')}
            size="sm"
            footer={
              <Button
                size="lg"
                busy={request.isPending}
                onClick={() =>
                  giving &&
                  request.mutate({ body: { shiftId: giving.id, toStaffId: to || null } }, { onError: fail })
                }
              >
                {t('my.send')}
              </Button>
            }
          >
            <SelectField
              label={t('my.giveTo')}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              options={[
                { value: '', label: t('my.anyone') },
                ...data.colleagues.map((c) => ({ value: c.id, label: localName(c) })),
              ]}
            />
          </Dialog>
        </div>
      )}
    </QueryView>
  )
}

function Hours() {
  const t = useT('people')
  const format = useFormat()
  const duration = useDuration()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [month, setMonth] = useState(thisMonth)
  const hours = useApi(peopleApi.myHours, { query: { month }, keepPrevious: true })
  const [fixing, setFixing] = useState<{
    day: string
    from: string
    to: string
    breakMinutes: number
    reason: string
  } | null>(null)
  const request = useAction(peopleApi.requestCorrection, {
    refreshes: [peopleApi.myHours],
    onDone: () => {
      setFixing(null)
      toast('done', t('my.sent'))
    },
  })
  return (
    <div className="grid gap-3">
      <TextField
        label={t('my.month')}
        type="month"
        value={month}
        onChange={(e) => e.target.value && setMonth(e.target.value)}
      />
      <QueryView query={hours}>
        {({ rows }) => (
          <>
            <p className="text-lg font-semibold">
              {t('my.total')}: {duration(rows.reduce((sum, r) => sum + r.workedMinutes, 0))}
            </p>
            {rows.length === 0 && <EmptyState title={t('my.noHours')} />}
            <ul className="grid gap-2">
              {rows.map((r) => {
                const first = r.punches.find((p) => !p.replaced && p.kind === 'in')?.at
                const last = r.punches.findLast((p) => !p.replaced && p.kind === 'out')?.at
                return (
                  <li key={r.day} className="rounded-card border border-line bg-surface p-3">
                    <div className="flex justify-between gap-3">
                      <span className="font-medium">{format.date(r.day)}</span>
                      <span className="num font-semibold">{duration(r.workedMinutes)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm text-ink-soft">
                      <span>
                        {first ? format.time(first) : '—'} – {last ? format.time(last) : '—'}
                        {r.status !== 'ok' && (
                          <span className="block text-warn">
                            {t(`att.status.${r.status}`, { minutes: r.lateMinutes })}
                          </span>
                        )}
                      </span>
                      {r.day <= today() && (
                        <Button
                          variant="quiet"
                          onClick={() =>
                            setFixing({
                              day: r.day,
                              from: r.planned?.from ?? '09:00',
                              to: r.planned?.to ?? '18:00',
                              breakMinutes: r.breakMinutes,
                              reason: '',
                            })
                          }
                        >
                          {t('my.wrong')}
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </QueryView>
      {fixing && (
        <Dialog
          open
          onClose={() => setFixing(null)}
          title={t('my.fix')}
          description={format.date(fixing.day)}
          footer={
            <Button
              size="lg"
              busy={request.isPending}
              disabled={fixing.reason.trim().length < 3}
              onClick={() => request.mutate({ body: fixing })}
            >
              {t('my.send')}
            </Button>
          }
        >
          <div className="grid gap-3">
            {request.error && (
              <p role="alert" className="text-danger">
                {errorText(request.error)}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={t('att.from')}
                type="time"
                value={fixing.from}
                onChange={(e) => setFixing({ ...fixing, from: e.target.value })}
              />
              <TextField
                label={t('att.to')}
                type="time"
                value={fixing.to}
                onChange={(e) => setFixing({ ...fixing, to: e.target.value })}
              />
            </div>
            <TextField
              label={t('att.breakMinutes')}
              type="number"
              inputMode="numeric"
              value={fixing.breakMinutes}
              onChange={(e) => setFixing({ ...fixing, breakMinutes: Number(e.target.value) })}
            />
            <TextField
              label={t('att.reason')}
              value={fixing.reason}
              onChange={(e) => setFixing({ ...fixing, reason: e.target.value })}
            />
          </div>
        </Dialog>
      )}
    </div>
  )
}

const TONE = { requested: 'warn', approved: 'good', rejected: 'neutral', cancelled: 'neutral' } as const

function MyLeave() {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  const fail = useFail()
  const toast = useToast()
  const kindName = useLeaveKindName()
  const leave = useApi(peopleApi.myLeave, { live: ['people.leave'] })
  const [asking, setAsking] = useState(false)
  const refreshes = [peopleApi.myLeave]
  const request = useAction(peopleApi.requestLeave, {
    refreshes,
    onDone: () => {
      setAsking(false)
      toast('done', t('my.sent'))
    },
  })
  const cancel = useAction(peopleApi.cancelMyLeave, { refreshes })
  const period = (r: LeaveRequest) =>
    r.from === r.to ? format.date(r.from) : `${format.date(r.from)} – ${format.date(r.to)}`
  return (
    <QueryView query={leave}>
      {(data) => (
        <div className="grid gap-4">
          {data.balance && (
            <Card>
              <p className="text-ink-soft">{t('my.balance')}</p>
              <p className="text-3xl font-semibold num">
                {t('my.daysValue', { count: data.balance.annualMilli / 1000 })}
              </p>
            </Card>
          )}
          <Button size="lg" onClick={() => setAsking(true)}>
            {t('my.askLeave')}
          </Button>
          {data.requests.length === 0 && <p className="text-ink-soft">{t('my.noLeave')}</p>}
          <ul className="grid gap-2">
            {data.requests.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-3"
              >
                <div className="flex-1">
                  <span className="block font-medium">{kindName(r)}</span>
                  <span className="block text-sm text-ink-soft">
                    {period(r)} · {t('my.daysValue', { count: r.days })}
                  </span>
                </div>
                <Badge tone={TONE[r.status]}>{t(`leave.status.${r.status}`)}</Badge>
                {r.status === 'requested' && (
                  <Button
                    variant="quiet"
                    onClick={() => cancel.mutate({ params: { id: r.id } }, { onError: fail })}
                  >
                    {t('my.withdraw')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Card title={t('my.holidays')}>
            <ul className="grid gap-2">
              {data.holidays
                .filter((h) => h.date >= today())
                .map((h) => (
                  <li key={h.date} className="flex justify-between gap-3">
                    <span>{localName(h)}</span>
                    <span className="text-ink-soft">{format.date(h.date)}</span>
                  </li>
                ))}
            </ul>
          </Card>
          <Dialog open={asking} onClose={() => setAsking(false)} title={t('my.askLeave')}>
            <LeaveForm
              types={data.types}
              action={t('my.send')}
              busy={request.isPending}
              error={request.error}
              onSubmit={(body) => request.mutate({ body })}
            />
          </Dialog>
        </div>
      )}
    </QueryView>
  )
}

function Payslips() {
  const t = useT('people')
  const format = useFormat()
  const monthName = useMonthName()
  const slips = useApi(peopleApi.myPayslips)
  return (
    <QueryView query={slips}>
      {(items) =>
        items.length === 0 ? (
          <EmptyState title={t('my.noPay')} />
        ) : (
          <ul className="grid gap-3">
            {items.map((slip) => (
              <li key={slip.payrollId}>
                <Link
                  to={`/print/payslip/${slip.payrollId}/${slip.staffId}`}
                  className="flex min-h-16 items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 hover:bg-sunken"
                >
                  <span className="font-semibold">{monthName(slip.month)}</span>
                  <span className="num text-lg">{format.money(slip.netFils)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )
      }
    </QueryView>
  )
}
