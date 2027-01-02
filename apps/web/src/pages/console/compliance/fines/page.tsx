import {
  FINE_CATEGORIES,
  FINE_PAID_FROM,
  type Fine,
  FineInput,
  type FineStep,
  type FinesBook,
  finesApi,
} from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { dubaiToday, FileLinks, FilePicker } from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

const empty = (v: string) => v || null

export default function FinesPage() {
  const t = useT('compliance')
  const { can } = useSession()
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const query = useApi(finesApi.book, { live: ['compliance'] })
  const add = can('compliance.manage') && (
    <Button size="lg" icon={<Plus className="size-5" aria-hidden />} onClick={() => setAdding(true)}>
      {t('fines.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('fines.title')} intro={t('fines.intro')} actions={add} />
      <QueryView query={query}>
        {(book) =>
          book.fines.length === 0 ? (
            <EmptyState title={t('fines.empty')} body={t('fines.empty_body')} action={add} />
          ) : (
            <Book book={book} onOpen={setOpenId} />
          )
        }
      </QueryView>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {openId && query.data && (
        <FineDialog
          fine={query.data.fines.find((f) => f.id === openId)}
          people={query.data.people}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  )
}

function useNext() {
  const t = useT('compliance')
  return (fine: Fine) => {
    if (fine.next === 'await_decision') return t('fines.next.await_decision')
    if (fine.next === null) return t('fines.next.none')
    if (fine.daysLeft === null) return t('fines.next.pay_no_date')
    if (fine.daysLeft < 0) return t('fines.next.pay_late', { days: -fine.daysLeft })
    return t(`fines.next.${fine.next}`, { days: fine.daysLeft })
  }
}

const TONE = {
  to_pay: 'warn',
  objected: 'info',
  paid: 'good',
  cancelled: 'neutral',
  withdrawn: 'neutral',
} as const

function Book({ book, onOpen }: { book: FinesBook; onOpen: (id: string) => void }) {
  const t = useT('compliance')
  const format = useFormat()
  const localName = useLocalName()
  const next = useNext()
  const { me } = useSession()
  const branchName = (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? localName(branch) : ''
  }
  const several = me.branches.length > 1
  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Stat label={t('fines.open')} value={format.money(book.openFils)} />
        <Stat
          label={t('fines.late')}
          value={format.number(book.overdueCount)}
          {...(book.overdueCount > 0 ? { tone: 'danger' as const } : {})}
        />
        <Stat label={t('fines.paid_year')} value={format.money(book.paidYearFils)} />
      </div>
      <div className="mb-3 flex justify-end gap-2 print:hidden">
        <ExportButton
          fileName={t('fines.export_name')}
          rows={book.fines}
          columns={[
            { header: t('fines.issued'), kind: 'date', value: (f) => f.issuedOn },
            ...(several ? [{ header: t('fines.branch'), value: (f: Fine) => branchName(f.branchId) }] : []),
            { header: t('fines.authority'), value: (f) => f.authority },
            { header: t('fines.reference'), value: (f) => f.reference },
            { header: t('fines.category'), value: (f) => t(`fines.cat.${f.category}`) },
            { header: t('fines.what'), value: (f) => f.what },
            { header: t('fines.place'), value: (f) => f.place },
            { header: t('fines.amount'), kind: 'money', value: (f) => f.amountFils },
            { header: t('fines.pay_by'), kind: 'date', value: (f) => f.payBy },
            { header: t('fines.object_by'), kind: 'date', value: (f) => f.objectBy },
            { header: t('fines.status'), value: (f) => t(`fines.status.${f.status}`) },
            { header: t('fines.prevention'), value: (f) => f.prevention },
          ]}
        />
        <PrintButton />
      </div>
      <Table
        caption={t('fines.title')}
        rows={book.fines}
        rowKey={(f) => f.id}
        onOpen={(f) => onOpen(f.id)}
        openLabel={(f) => `${f.authority}: ${f.what}`}
        columns={[
          {
            key: 'what',
            header: t('fines.what'),
            cell: (f) => (
              <span className="grid">
                <span className="font-medium">{f.what}</span>
                <span className="text-sm text-ink-soft">
                  {[f.authority, several && branchName(f.branchId), format.date(f.issuedOn)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {f.earlierSameKind > 0 && (
                  <span className="text-sm text-warn">{t('fines.repeat', { count: f.earlierSameKind })}</span>
                )}
                {/* That column is left out on a phone, and the day is what matters. */}
                <span className={`text-sm sm:hidden ${f.overdue ? 'font-medium text-danger' : ''}`}>
                  {next(f)}
                </span>
              </span>
            ),
          },
          {
            key: 'next',
            header: t('fines.next'),
            optional: true,
            cell: (f) => <span className={f.overdue ? 'font-medium text-danger' : ''}>{next(f)}</span>,
          },
          {
            key: 'state',
            header: t('fines.status'),
            cell: (f) => (
              <Badge tone={f.overdue ? 'danger' : TONE[f.status]}>{t(`fines.status.${f.status}`)}</Badge>
            ),
          },
          { key: 'amount', header: t('fines.amount'), align: 'end', cell: (f) => format.money(f.amountFils) },
        ]}
      />
    </>
  )
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [fileIds, setFileIds] = useState<string[]>([])
  const form = useZodForm(FineInput, 'compliance', {
    authority: '',
    reference: '',
    category: 'food_safety',
    what: '',
    place: '',
    issuedOn: dubaiToday(),
    amountFils: 0,
    payBy: null,
    objectBy: null,
    fileIds: [],
  })
  const save = useAction(finesApi.add, { refreshes: [finesApi.book], onDone: onClose })
  const errors = form.formState.errors
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('fines.add')}
      footer={
        <Button type="submit" form="fine" size="lg" busy={save.isPending}>
          {t('fines.save')}
        </Button>
      }
    >
      <form
        id="fine"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) => save.mutate({ body: { ...body, fileIds } }))}
      >
        <TextField
          label={t('fines.authority')}
          error={errors.authority?.message}
          {...form.register('authority')}
        />
        <TextField label={t('fines.reference')} {...form.register('reference')} />
        <SelectField
          label={t('fines.category')}
          {...form.register('category')}
          options={FINE_CATEGORIES.map((c) => ({ value: c, label: t(`fines.cat.${c}`) }))}
        />
        <TextArea label={t('fines.what')} error={errors.what?.message} {...form.register('what')} />
        <TextField label={t('fines.place')} {...form.register('place')} />
        <MoneyField
          label={t('fines.amount')}
          error={errors.amountFils?.message}
          value={form.watch('amountFils') || null}
          onChange={(v) => form.setValue('amountFils', v ?? 0)}
        />
        <TextField type="date" label={t('fines.issued')} max={dubaiToday()} {...form.register('issuedOn')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            type="date"
            label={t('fines.pay_by')}
            {...form.register('payBy', { setValueAs: empty })}
          />
          <TextField
            type="date"
            label={t('fines.object_by')}
            {...form.register('objectBy', { setValueAs: empty })}
          />
        </div>
        <FilePicker label={t('fines.file')} value={fileIds} onChange={setFileIds} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

const ACTIONS = {
  objected: 'fines.object',
  decided: 'fines.decide',
  paid: 'fines.pay',
  prevented: 'fines.prevented',
  withdrawn: 'fines.withdraw',
} as const

/** What can be recorded next, by where the fine stands. */
function actionsFor(fine: Fine): FineStep['kind'][] {
  const has = (kind: FineStep['kind']) => fine.steps.some((s) => s.kind === kind)
  const waiting = fine.status === 'to_pay' || fine.status === 'objected'
  return (
    [
      waiting && 'paid',
      waiting && !has('objected') && 'objected',
      fine.status === 'objected' && 'decided',
      !has('prevented') && fine.prevention && 'prevented',
      waiting && 'withdrawn',
    ] as const
  ).filter((k): k is FineStep['kind'] => typeof k === 'string' && k in ACTIONS)
}

function FineDialog({
  fine,
  people,
  onClose,
}: {
  fine: Fine | undefined
  people: FinesBook['people']
  onClose: () => void
}) {
  const t = useT('compliance')
  const format = useFormat()
  const { can, branch, me } = useSession()
  const localName = useLocalName()
  const next = useNext()
  const [action, setAction] = useState<FineStep['kind'] | null>(null)
  if (!fine) return null
  // A fine is changed by somebody working in its branch.
  const elsewhere = fine.branchId !== branch.id
  const home = me.branches.find((b) => b.id === fine.branchId)
  const mayChange = can('compliance.manage') && !elsewhere
  return (
    <Dialog open onClose={onClose} kind="panel" title={fine.what} description={fine.authority}>
      <div className="grid gap-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {(
            [
              [t('fines.amount'), format.money(fine.amountFils)],
              [t('fines.status'), t(`fines.status.${fine.status}`)],
              [t('fines.issued'), format.date(fine.issuedOn)],
              [t('fines.reference'), fine.reference],
              [t('fines.category'), t(`fines.cat.${fine.category}`)],
              [t('fines.place'), fine.place],
              [t('fines.next'), next(fine)],
              [t('fines.branch'), home ? localName(home) : null],
            ] as const
          )
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-ink-soft">{label}</dt>
                <dd className="font-medium">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
        </dl>
        {fine.visitViolationId && <Badge>{t('fines.from_visit')}</Badge>}
        <FileLinks ids={fine.fileIds} />
        {fine.steps.length > 0 && (
          <section>
            <h3 className="mb-1 font-semibold">{t('fines.history')}</h3>
            <ul className="grid gap-2">
              {fine.steps.map((step) => (
                <li key={step.kind} className="rounded-control border border-line p-3 text-sm">
                  <p className="font-medium">
                    {t(`fines.step.${step.kind}`)} · <bdi>{format.date(step.on)}</bdi>
                  </p>
                  <p className="text-ink-soft">
                    {[
                      step.outcome && t(`fines.outcome.${step.outcome}`),
                      step.amountFils !== null && format.money(step.amountFils),
                      step.paidFrom && t(`fines.from.${step.paidFrom}`),
                      step.reference,
                      step.note,
                      step.byName,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <FileLinks ids={step.proofIds} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {mayChange && <PlanForm key={fine.id} fine={fine} people={people} />}
        {mayChange && actionsFor(fine).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {actionsFor(fine).map((kind) => (
              <Button
                key={kind}
                variant={kind === 'paid' ? 'primary' : 'secondary'}
                onClick={() => setAction(kind)}
              >
                {t(ACTIONS[kind])}
              </Button>
            ))}
          </div>
        )}
      </div>
      {action && <StepDialog fine={fine} kind={action} onClose={() => setAction(null)} />}
    </Dialog>
  )
}

function PlanForm({ fine, people }: { fine: Fine; people: FinesBook['people'] }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [values, setValues] = useState({
    payBy: fine.payBy ?? '',
    objectBy: fine.objectBy ?? '',
    place: fine.place ?? '',
    prevention: fine.prevention ?? '',
    preventionUserId: fine.preventionUserId ?? '',
    preventionDue: fine.preventionDue ?? '',
  })
  const save = useAction(finesApi.change, { refreshes: [finesApi.book] })
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (e: { target: { value: string } }) => setValues({ ...values, [name]: e.target.value }),
  })
  return (
    <form
      className="grid gap-3 rounded-card border border-line p-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({
          params: { id: fine.id },
          body: {
            payBy: empty(values.payBy),
            objectBy: empty(values.objectBy),
            place: values.place,
            prevention: values.prevention,
            preventionUserId: empty(values.preventionUserId),
            preventionDue: empty(values.preventionDue),
          },
        })
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField type="date" label={t('fines.pay_by')} {...field('payBy')} />
        <TextField type="date" label={t('fines.object_by')} {...field('objectBy')} />
      </div>
      <TextField label={t('fines.place')} {...field('place')} />
      <TextArea label={t('fines.prevention')} {...field('prevention')} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={t('fines.prevention_who')}
          {...field('preventionUserId')}
          placeholder={t('fines.nobody')}
          options={people.map((p) => ({ value: p.id, label: p.name }))}
        />
        <TextField type="date" label={t('fines.prevention_by')} {...field('preventionDue')} />
      </div>
      {fine.preventionDone && <Badge tone="good">{t('fines.prevention_done')}</Badge>}
      <div>
        <Button type="submit" variant="secondary" busy={save.isPending}>
          {t('fines.save_plan')}
        </Button>
      </div>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
    </form>
  )
}

function StepDialog({ fine, kind, onClose }: { fine: Fine; kind: FineStep['kind']; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [on, setOn] = useState(() => dubaiToday())
  const [note, setNote] = useState('')
  const [proofIds, setProofIds] = useState<string[]>([])
  const [outcome, setOutcome] = useState<'upheld' | 'reduced' | 'cancelled'>('upheld')
  const [amount, setAmount] = useState<number | null>(kind === 'paid' ? fine.amountFils : null)
  const [payBy, setPayBy] = useState('')
  const [paidFrom, setPaidFrom] = useState<(typeof FINE_PAID_FROM)[number]>('bank')
  const [reference, setReference] = useState('')
  const save = useAction(finesApi.step, { refreshes: [finesApi.book], onDone: onClose })
  const common = { on, note, proofIds }
  const body =
    kind === 'paid'
      ? { ...common, kind, amountFils: amount ?? 0, paidFrom, reference }
      : kind === 'decided'
        ? { ...common, kind, outcome, amountFils: outcome === 'reduced' ? amount : null, payBy: empty(payBy) }
        : { ...common, kind }
  const ready = (kind !== 'paid' || !!amount) && (kind !== 'withdrawn' || !!note.trim())
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(ACTIONS[kind])}
      description={fine.what}
      footer={
        <Button
          size="lg"
          busy={save.isPending}
          disabled={!ready}
          onClick={() => save.mutate({ params: { id: fine.id }, body })}
        >
          {t('fines.save_step')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          type="date"
          label={t('fines.on')}
          value={on}
          max={dubaiToday()}
          onChange={(e) => setOn(e.target.value)}
        />
        {kind === 'decided' && (
          <>
            <SelectField
              label={t('fines.outcome')}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as typeof outcome)}
              options={(['upheld', 'reduced', 'cancelled'] as const).map((o) => ({
                value: o,
                label: t(`fines.outcome.${o}`),
              }))}
            />
            {outcome === 'reduced' && (
              <MoneyField label={t('fines.new_amount')} value={amount} onChange={setAmount} />
            )}
            {outcome !== 'cancelled' && (
              <TextField
                type="date"
                label={t('fines.pay_by')}
                value={payBy}
                onChange={(e) => setPayBy(e.target.value)}
              />
            )}
          </>
        )}
        {kind === 'paid' && (
          <>
            <MoneyField label={t('fines.amount')} value={amount} onChange={setAmount} />
            <SelectField
              label={t('fines.paid_from')}
              hint={t('fines.paid_hint')}
              value={paidFrom}
              onChange={(e) => setPaidFrom(e.target.value as typeof paidFrom)}
              options={FINE_PAID_FROM.map((p) => ({ value: p, label: t(`fines.from.${p}`) }))}
            />
            <TextField
              label={t('fines.receipt')}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </>
        )}
        <TextArea label={t('fines.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <FilePicker label={t('fines.proof')} value={proofIds} onChange={setProofIds} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
