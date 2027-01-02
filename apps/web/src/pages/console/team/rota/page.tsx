import {
  JOBS,
  type Job,
  type Need,
  peopleApi,
  type RotaWeek,
  type Shift,
  type Swap,
} from '@mubinflow/contracts'
import { addDays, type Fils, newId } from '@mubinflow/core'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  GripHorizontal,
  Plus,
  Send,
  Settings2,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { today, useDuration } from '@/features/people/common'
import { SuggestionDialog } from '@/features/people/rota-suggestion'
import { SwapCheckLines } from '@/features/people/swap-check'
import { useShiftMove } from '@/features/people/use-shift-move'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  IconButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [peopleApi.rotaWeek]

interface Draft {
  id: string
  exists: boolean
  staffId: string | null
  day: string
  from: string
  to: string
  breakMinutes: number
  job: Job
}

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('people')
  return (error: unknown) => toast('error', errorText(error))
}

export default function RotaPage() {
  const t = useT('people')
  const format = useFormat()
  const toast = useToast()
  const fail = useFail()
  const [day, setDay] = useState(today)
  const week = useApi(peopleApi.rotaWeek, { query: { week: day }, live: ['people.rota'], keepPrevious: true })
  const [editing, setEditing] = useState<Draft | null>(null)
  const [setup, setSetup] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const copy = useAction(peopleApi.copyWeek, { refreshes: REFRESH })
  const publish = useAction(peopleApi.publishWeek, { refreshes: REFRESH })
  const start = week.data?.weekStart ?? day
  // While another week loads, the old one is still shown: nothing may be planned or published into it by mistake.
  const ready = week.isPlaceholderData ? undefined : week.data
  return (
    <>
      <PageHeader
        title={t('rota.title')}
        intro={t('rota.intro')}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Settings2 className="size-4" aria-hidden />}
              onClick={() => setSetup(true)}
            >
              {t('rota.templates')}
            </Button>
            <Button
              variant="secondary"
              icon={<Wand2 className="size-4" aria-hidden />}
              disabled={!ready || ready.staff.length === 0}
              onClick={() => setSuggesting(true)}
            >
              {t('suggest.open')}
            </Button>
            <Button
              variant="secondary"
              icon={<Copy className="size-4" aria-hidden />}
              busy={copy.isPending}
              disabled={!ready || ready.shifts.length > 0}
              onClick={() =>
                copy.mutate({ body: { fromWeek: addDays(start, -7), toWeek: start } }, { onError: fail })
              }
            >
              {t('rota.copy')}
            </Button>
            <Button
              icon={<Send className="size-4 rtl:-scale-x-100" aria-hidden />}
              busy={publish.isPending}
              disabled={!ready?.unpublished}
              onClick={() =>
                publish.mutate(
                  { body: { week: start } },
                  { onSuccess: () => toast('done', t('rota.published')), onError: fail },
                )
              }
            >
              {t('rota.publish')}
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <IconButton label={t('rota.prev')} onClick={() => setDay(addDays(start, -7))}>
          <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        </IconButton>
        <h2 className="text-lg font-semibold">{t('rota.week', { date: format.date(start) })}</h2>
        <IconButton label={t('rota.next')} onClick={() => setDay(addDays(start, 7))}>
          <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
        </IconButton>
        {!!week.data?.unpublished && (
          <Badge tone="warn">{t('rota.draft', { count: week.data.unpublished })}</Badge>
        )}
        <span className="flex-1" />
        {week.data && <Tools data={week.data} />}
      </div>
      <QueryView query={week}>
        {(data) =>
          data.staff.length === 0 ? (
            <EmptyState
              title={t('rota.noStaff')}
              action={<LinkButton to="/team/staff">{t('rota.toStaff')}</LinkButton>}
            />
          ) : (
            <div className="grid gap-5">
              <Money data={data} />
              <Swaps swaps={data.swaps} staff={data.staff} />
              <div className="grid gap-2">
                <p className="text-sm text-ink-soft print:hidden">{t('rota.moveHint')}</p>
                <Grid data={data} onEdit={setEditing} />
              </div>
              <Warnings data={data} />
            </div>
          )
        }
      </QueryView>
      {editing && week.data && (
        <ShiftDialog draft={editing} data={week.data} onClose={() => setEditing(null)} />
      )}
      {suggesting && week.data && <SuggestionDialog data={week.data} onClose={() => setSuggesting(false)} />}
      {setup && week.data && <SetupDialog data={week.data} onClose={() => setSetup(false)} />}
    </>
  )
}

function Tools({ data }: { data: RotaWeek }) {
  const t = useT('people')
  const localName = useLocalName()
  const name = (id: string | null) => {
    const person = data.staff.find((s) => s.id === id)
    return person ? localName(person) : t('rota.open')
  }
  return (
    <>
      <ExportButton
        fileName={`rota-${data.weekStart}`}
        rows={data.shifts}
        columns={[
          { header: t('rota.day'), kind: 'date', value: (s) => s.day },
          { header: t('rota.who'), value: (s) => name(s.staffId) },
          { header: t('staff.job'), value: (s) => t(`job.${s.job}`) },
          { header: t('rota.from'), value: (s) => s.from },
          { header: t('rota.to'), value: (s) => s.to },
          { header: t('rota.break'), kind: 'number', value: (s) => s.breakMinutes },
        ]}
      />
      <PrintButton />
    </>
  )
}

function Money({ data }: { data: RotaWeek }) {
  const t = useT('people')
  const format = useFormat()
  const sum = (pick: (d: RotaWeek['days'][number]) => number | null) =>
    data.days.some((d) => pick(d) !== null) ? data.days.reduce((total, d) => total + (pick(d) ?? 0), 0) : null
  const cost = sum((d) => d.plannedCostFils)
  const sales = sum((d) => d.expectedSalesFils)
  if (cost === null) return null
  const share = sales ? Math.round((cost / sales) * 10_000) : null
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
      <Stat label={t('rota.cost')} value={format.money(cost as Fils)} />
      <Stat label={t('rota.sales')} value={sales ? format.money(sales as Fils) : '—'} />
      <Stat
        label={t('rota.share')}
        value={share === null ? '—' : format.percent(share)}
        note={t('rota.target', { value: format.percent(data.labourTargetBp) })}
        {...(share !== null && share > data.labourTargetBp ? { tone: 'danger' as const } : {})}
      />
    </div>
  )
}

function Grid({ data, onEdit }: { data: RotaWeek; onEdit: (draft: Draft) => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  const fail = useFail()
  const move = useAction(peopleApi.saveShift, { refreshes: REFRESH })
  const rows: (RotaWeek['staff'][number] | null)[] = [...data.staff, null]
  const blank = (staffId: string | null, day: string): Draft => {
    const person = data.staff.find((s) => s.id === staffId)
    return {
      id: newId(),
      exists: false,
      staffId,
      day,
      from: '09:00',
      to: '18:00',
      breakMinutes: 60,
      job: person?.job ?? 'waiter',
    }
  }
  const { lang } = useI18n()
  const moving = useShiftMove({
    rows: rows.length,
    columns: data.days.length,
    rtl: lang === 'ar',
    onDrop: (id, spot) => drop(id, rows[spot.row]?.id ?? null, data.days[spot.column]?.date ?? ''),
  })
  const nameOf = (row: number) => {
    const person = rows[row]
    return person ? localName(person) : t('rota.open')
  }
  const drop = (shiftId: string, staffId: string | null, day: string) => {
    const shift = data.shifts.find((s) => s.id === shiftId)
    if (!shift || (shift.staffId === staffId && shift.day === day)) return
    move.mutate(
      {
        params: { id: shift.id },
        body: {
          staffId,
          day,
          from: shift.from,
          to: shift.to,
          breakMinutes: shift.breakMinutes,
          job: shift.job,
        },
      },
      { onError: fail },
    )
  }
  return (
    <section
      className="relative overflow-x-auto rounded-card border border-line bg-surface"
      aria-label={t('rota.title')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide table has to scroll with the keyboard too
      tabIndex={0}
    >
      <table className="w-full min-w-[60rem] table-fixed border-collapse">
        <caption className="sr-only">{t('rota.title')}</caption>
        <thead>
          <tr className="border-b border-line text-sm">
            <th scope="col" className="w-36 px-3 py-2 text-start font-medium text-ink-soft">
              {t('rota.who')}
            </th>
            {data.days.map((d) => (
              <th key={d.date} scope="col" className="px-1.5 py-2 text-start font-medium">
                <span className="block">{t(`weekday.${new Date(`${d.date}T12:00:00Z`).getUTCDay()}`)}</span>
                <span className="block text-ink-soft">{format.date(d.date)}</span>
                {d.holiday && <Badge tone="info">{localName(d.holiday)}</Badge>}
                {d.ramadan && <Badge tone="info">{t('rota.ramadan')}</Badge>}
                {d.noPersonInCharge && (
                  <span className="block text-xs font-normal text-warn">{t('rota.noPersonInCharge')}</span>
                )}
                {d.inChargeGrace && (
                  <span className="block text-xs font-normal text-warn">
                    {t('rota.inChargeGrace', {
                      replace: format.date(d.inChargeGrace.replaceBy),
                      certify: format.date(d.inChargeGrace.certifyBy),
                    })}
                  </span>
                )}
                {d.short.slice(0, 2).map((s) => (
                  <span key={`${s.hour}${s.job}`} className="block text-xs font-normal text-warn">
                    {t('rota.short', {
                      job: t(`job.${s.job}`),
                      missing: s.missing,
                      hour: `${String(s.hour % 24).padStart(2, '0')}:00`,
                    })}
                  </span>
                ))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((person, row) => {
            const staffId = person?.id ?? null
            const name = person ? localName(person) : t('rota.open')
            return (
              <tr key={staffId ?? 'open'} className="border-b border-line align-top last:border-0">
                <th scope="row" className="px-3 py-2 text-start font-medium">
                  <span className="block">{name}</span>
                  {person && (
                    <span className="block text-sm font-normal text-ink-soft">
                      {duration(
                        data.shifts
                          .filter((s) => s.staffId === staffId)
                          .reduce((sum, s) => sum + s.minutes, 0),
                      )}
                    </span>
                  )}
                </th>
                {data.days.map(({ date }, column) => {
                  const shifts = data.shifts.filter((s) => s.staffId === staffId && s.day === date)
                  const away = data.leave.find((l) => l.staffId === staffId && l.day === date)
                  return (
                    <td
                      key={date}
                      data-spot={`${row}:${column}`}
                      className={cx(
                        'px-1 py-1.5',
                        moving.held?.to.row === row &&
                          moving.held.to.column === column &&
                          'bg-brand-soft outline-2 outline-brand outline-dashed -outline-offset-2',
                      )}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => drop(e.dataTransfer.getData('text/plain'), staffId, date)}
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
                        {away && <Badge>{t('rota.leave')}</Badge>}
                        {shifts.map((s) => (
                          <div key={s.id} className="grid">
                            <ShiftChip shift={s} data={data} onEdit={() => onEdit({ ...s, exists: true })} />
                            <button
                              type="button"
                              aria-pressed={moving.held?.id === s.id}
                              aria-label={t('rota.move', {
                                name,
                                day: format.date(date),
                                time: `${s.from}–${s.to}`,
                              })}
                              className={cx(
                                'grid h-7 w-full touch-none cursor-grab place-items-center rounded-control text-ink-soft hover:bg-sunken print:hidden',
                                moving.held?.id === s.id && 'bg-brand-soft outline-2 outline-brand',
                              )}
                              {...moving.handle(s.id, { row, column })}
                            >
                              <GripHorizontal className="pointer-events-none size-5" aria-hidden />
                            </button>
                          </div>
                        ))}
                        {/*
                          While a shift is held by a tap, "Put here" takes the place of "+" at the same size. Nothing may
                          move under the finger: the tap's click comes after the shift is picked up, and would land on
                          whatever had slid there, such as a shift that then opens instead.
                        */}
                        {moving.held && !moving.held.dragging ? (
                          <button
                            type="button"
                            className="h-11 w-full rounded-control border border-brand bg-surface text-sm font-medium text-brand print:hidden"
                            aria-label={t('rota.moveHereFor', { name, day: format.date(date) })}
                            onClick={() => moving.putDown({ row, column })}
                          >
                            {t('rota.moveHere')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={t('rota.add', { name, day: format.date(date) })}
                            onClick={() => onEdit(blank(staffId, date))}
                            className="grid h-11 w-full place-items-center rounded-control border border-dashed border-line text-ink-soft hover:bg-sunken print:hidden"
                          >
                            <Plus className="size-4" aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p role="status" className="sr-only">
        {moving.held
          ? t('rota.holding', {
              name: nameOf(moving.held.to.row),
              day: format.date(data.days[moving.held.to.column]?.date ?? ''),
            })
          : ''}
      </p>
    </section>
  )
}

function ShiftChip({ shift, data, onEdit }: { shift: Shift; data: RotaWeek; onEdit: () => void }) {
  const t = useT('people')
  const warned = data.warnings.some((w) => w.staffId === shift.staffId && w.day === shift.day)
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', shift.id)}
      onClick={onEdit}
      className={cx(
        'w-full rounded-control border px-2 py-1 text-start text-sm',
        shift.published ? 'border-brand/40 bg-brand-soft' : 'border-dashed border-ink-soft bg-surface',
        warned && 'border-warn bg-warn-soft',
      )}
    >
      <span className="block font-medium whitespace-nowrap">
        <span dir="ltr" className="num">
          {shift.from}–{shift.to}
        </span>
      </span>
      <span className="flex items-center justify-between gap-1 text-xs text-ink-soft">
        <span className="truncate">{t(`job.${shift.job}`)}</span>
        {warned && <TriangleAlert className="size-3.5 shrink-0 text-warn" aria-label={t('rota.check')} />}
      </span>
      {!shift.published && <span className="sr-only">{t('rota.draftMark')}</span>}
    </button>
  )
}

function Warnings({ data }: { data: RotaWeek }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  return (
    <Card title={t('rota.check')} className="print:hidden">
      {data.warnings.length === 0 ? (
        <p className="text-ink-soft">{t('rota.allGood')}</p>
      ) : (
        <ul className="grid gap-2">
          {data.warnings.map((w) => {
            const person = data.staff.find((s) => s.id === w.staffId)
            return (
              <li key={`${w.staffId}${w.day}${w.code}`} className="flex items-start gap-2">
                <TriangleAlert className="mt-1 size-4 shrink-0 text-warn" aria-hidden />
                <span>
                  <strong>{person ? localName(person) : ''}</strong> · {format.date(w.day)} ·{' '}
                  {t(`warn.${w.code}`, { time: duration(w.minutes ?? 0) })}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

function Swaps({ swaps, staff }: { swaps: Swap[]; staff: RotaWeek['staff'] }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const fail = useFail()
  const decide = useAction(peopleApi.decideSwap, { refreshes: REFRESH })
  if (swaps.length === 0) return null
  return (
    <Card title={t('rota.swaps')} className="print:hidden">
      <ul className="grid gap-3">
        {swaps.map((swap) => {
          const values = {
            from: localName(swap.fromStaff),
            to: swap.toStaff ? localName(swap.toStaff) : '',
            day: format.date(swap.day),
            time: `${swap.from}–${swap.to}`,
          }
          return (
            <li key={swap.id} className="flex flex-wrap items-center gap-3">
              <span className="flex-1">
                {t(swap.status === 'accepted' ? 'rota.swapLine' : 'rota.swapWaiting', values)}
              </span>
              {swap.status === 'accepted' && (
                <Button
                  size="sm"
                  onClick={() =>
                    decide.mutate(
                      // The warnings are on this line, so pressing it is the manager's answer to them.
                      {
                        params: { id: swap.id },
                        body: { approve: true, acceptWarnings: Boolean(swap.check?.needsAccept) },
                      },
                      { onError: fail },
                    )
                  }
                >
                  {t(swap.check?.needsAccept ? 'swap.approveAnyway' : 'rota.approve')}
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  decide.mutate({ params: { id: swap.id }, body: { approve: false } }, { onError: fail })
                }
              >
                {t('rota.refuse')}
              </Button>
              {swap.check && (
                <SwapCheckLines
                  check={swap.check}
                  name={(id) => {
                    const person = staff.find((s) => s.id === id)
                    return person ? localName(person) : ''
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function ShiftDialog({ draft, data, onClose }: { draft: Draft; data: RotaWeek; onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('people')
  const [shift, setShift] = useState(draft)
  const save = useAction(peopleApi.saveShift, { refreshes: REFRESH, onDone: onClose })
  const remove = useAction(peopleApi.removeShift, { refreshes: REFRESH, onDone: onClose })
  const error = save.error ?? remove.error
  const set = (next: Partial<Draft>) => setShift({ ...shift, ...next })
  const submit = () => {
    const { id, exists: _, ...body } = shift
    save.mutate({ params: { id }, body: { ...body, breakMinutes: Number(body.breakMinutes) } })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={draft.exists ? t('rota.editShift') : t('rota.addShift')}
      description={format.date(draft.day)}
      footer={
        <>
          {draft.exists && (
            <Button
              variant="quiet"
              busy={remove.isPending}
              icon={<Trash2 className="size-4" aria-hidden />}
              onClick={() => remove.mutate({ params: { id: draft.id } })}
            >
              {t('rota.remove')}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        {data.templates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {data.templates.map((tpl) => (
              <Button
                key={tpl.id}
                variant="secondary"
                size="sm"
                onClick={() => set({ from: tpl.from, to: tpl.to, breakMinutes: tpl.breakMinutes })}
              >
                {tpl.name}
              </Button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('rota.who')}
            value={shift.staffId ?? ''}
            onChange={(e) => {
              const person = data.staff.find((s) => s.id === e.target.value)
              set({ staffId: person?.id ?? null, job: person?.job ?? shift.job })
            }}
            options={[
              { value: '', label: t('rota.open') },
              ...data.staff.map((s) => ({ value: s.id, label: localName(s) })),
            ]}
          />
          <SelectField
            label={t('staff.job')}
            value={shift.job}
            onChange={(e) => set({ job: e.target.value as Job })}
            options={JOBS.map((j) => ({ value: j, label: t(`job.${j}`) }))}
          />
          <TextField
            label={t('rota.from')}
            type="time"
            value={shift.from}
            onChange={(e) => set({ from: e.target.value })}
          />
          <TextField
            label={t('rota.to')}
            type="time"
            value={shift.to}
            onChange={(e) => set({ to: e.target.value })}
            hint={shift.to <= shift.from ? t('rota.afterMidnight') : undefined}
          />
          <TextField
            label={t('rota.break')}
            type="number"
            inputMode="numeric"
            min={0}
            max={240}
            value={shift.breakMinutes}
            onChange={(e) => set({ breakMinutes: Number(e.target.value) })}
          />
        </div>
      </div>
    </Dialog>
  )
}

function SetupDialog({ data, onClose }: { data: RotaWeek; onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const { branch } = useSession()
  const fail = useFail()
  const [template, setTemplate] = useState({ name: '', from: '09:00', to: '18:00', breakMinutes: 60 })
  const [need, setNeed] = useState<Need>({ weekday: 5, from: 18, to: 23, job: 'waiter', count: 3 })
  const saveTemplate = useAction(peopleApi.saveTemplate, { refreshes: REFRESH })
  const removeTemplate = useAction(peopleApi.removeTemplate, { refreshes: REFRESH })
  const saveNeeds = useAction(peopleApi.saveNeeds, { refreshes: REFRESH })
  const needs = (next: Need[]) => saveNeeds.mutate({ body: { needs: next } }, { onError: fail })
  const number = (key: 'from' | 'to' | 'count', label: string) => (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      value={need[key]}
      onChange={(e) => setNeed({ ...need, [key]: Number(e.target.value) })}
    />
  )
  return (
    <Dialog open onClose={onClose} kind="panel" title={t('rota.templates')} description={localName(branch)}>
      <div className="grid gap-6">
        <section className="grid gap-3">
          <h3 className="font-semibold">{t('rota.template')}</h3>
          <ul className="grid gap-1">
            {data.templates.map((tpl) => (
              <li key={tpl.id} className="flex items-center gap-2">
                <span className="flex-1">{tpl.name}</span>
                <span dir="ltr" className="num">
                  {tpl.from}–{tpl.to}
                </span>
                <IconButton
                  label={t('common:delete')}
                  size="sm"
                  onClick={() => removeTemplate.mutate({ params: { id: tpl.id } }, { onError: fail })}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t('rota.templateName')}
              value={template.name}
              onChange={(e) => setTemplate({ ...template, name: e.target.value })}
            />
            <TextField
              label={t('rota.break')}
              type="number"
              value={template.breakMinutes}
              onChange={(e) => setTemplate({ ...template, breakMinutes: Number(e.target.value) })}
            />
            <TextField
              label={t('rota.from')}
              type="time"
              value={template.from}
              onChange={(e) => setTemplate({ ...template, from: e.target.value })}
            />
            <TextField
              label={t('rota.to')}
              type="time"
              value={template.to}
              onChange={(e) => setTemplate({ ...template, to: e.target.value })}
            />
          </div>
          <Button
            variant="secondary"
            disabled={!template.name.trim()}
            busy={saveTemplate.isPending}
            onClick={() =>
              saveTemplate.mutate(
                { params: { id: newId() }, body: template },
                { onSuccess: () => setTemplate({ ...template, name: '' }), onError: fail },
              )
            }
          >
            {t('rota.saveTemplate')}
          </Button>
        </section>
        <section className="grid gap-3 border-t border-line pt-5">
          <h3 className="font-semibold">{t('rota.needs')}</h3>
          <ul className="grid gap-1">
            {data.needs.map((n, i) => (
              <li key={`${n.weekday}-${n.job}-${n.from}-${n.to}`} className="flex items-center gap-2">
                <span className="flex-1">
                  {t(`weekday.${n.weekday}`)} · {t(`job.${n.job}`)} × {n.count}
                </span>
                <span dir="ltr" className="num">
                  {n.from}:00–{n.to % 24}:00
                </span>
                <IconButton
                  label={t('common:delete')}
                  size="sm"
                  onClick={() => needs(data.needs.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label={t('rota.needDay')}
              value={String(need.weekday)}
              onChange={(e) => setNeed({ ...need, weekday: Number(e.target.value) })}
              options={[0, 1, 2, 3, 4, 5, 6].map((d) => ({ value: String(d), label: t(`weekday.${d}`) }))}
            />
            <SelectField
              label={t('staff.job')}
              value={need.job}
              onChange={(e) => setNeed({ ...need, job: e.target.value as Job })}
              options={JOBS.map((j) => ({ value: j, label: t(`job.${j}`) }))}
            />
            {number('from', t('rota.needFrom'))}
            {number('to', t('rota.needTo'))}
            {number('count', t('rota.needCount'))}
          </div>
          <Button
            variant="secondary"
            busy={saveNeeds.isPending}
            disabled={need.to <= need.from}
            onClick={() => needs([...data.needs, need])}
          >
            {t('rota.addNeed')}
          </Button>
        </section>
      </div>
    </Dialog>
  )
}
