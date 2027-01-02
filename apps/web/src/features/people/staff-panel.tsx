import {
  CONTRACT_TYPES,
  DOCUMENT_KINDS,
  type DocumentKind,
  JOBS,
  type PayInput,
  peopleApi,
  type Sensitive,
  type Settlement,
  type StaffDetail,
  StaffInput,
  TRAINING_COURSES,
  type TrainingCourse,
} from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { Eye, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Controller } from 'react-hook-form'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  ChipGroup,
  ConfirmDialog,
  Dialog,
  IconButton,
  Loading,
  MoneyField,
  SelectField,
  Table,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { FilePick, today } from './common.tsx'

const REFRESH = [peopleApi.listStaff, peopleApi.getStaff, peopleApi.overview]

function useSaved() {
  const toast = useToast()
  const t = useT('people')
  return () => toast('done', t('common:saved'))
}

function Problem({ error }: { error: unknown }) {
  const errorText = useErrorText('people')
  return error ? (
    <p role="alert" className="text-danger">
      {errorText(error)}
    </p>
  ) : null
}

/** One staff member: their details, documents, pay and leaving, side by side. */
export function StaffPanel({
  id,
  isNew,
  onSaved,
  onClose,
}: {
  id: string
  isNew: boolean
  onSaved: () => void
  onClose: () => void
}) {
  const t = useT('people')
  const localName = useLocalName()
  const { can } = useSession()
  const [tab, setTab] = useState('details')
  const detail = useApi(peopleApi.getStaff, { params: { id }, enabled: !isNew, live: ['people'] })
  const staff = detail.data
  return (
    <Dialog open onClose={onClose} kind="panel" title={isNew || !staff ? t('staff.add') : localName(staff)}>
      {isNew ? (
        <Details id={id} staff={null} onSaved={onSaved} />
      ) : !staff ? (
        <Loading />
      ) : (
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            {
              key: 'details',
              label: t('staff.details'),
              content: <Details id={id} staff={staff} onSaved={onSaved} />,
            },
            { key: 'documents', label: t('staff.documents'), content: <Documents staff={staff} /> },
            ...(can('people.view_pay')
              ? [
                  { key: 'pay', label: t('staff.pay'), content: <Pay staffId={id} /> },
                  { key: 'leaving', label: t('staff.leaving'), content: <Leaving staff={staff} /> },
                ]
              : []),
          ]}
        />
      )}
    </Dialog>
  )
}

function Details({ id, staff, onSaved }: { id: string; staff: StaffDetail | null; onSaved: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const saved = useSaved()
  const { me, branch, can } = useSession()
  const atVenue = useVenueLink() !== null
  const editable = can('people.manage_staff') && !atVenue
  const accounts = useApi(peopleApi.listAccounts, { enabled: editable })
  const save = useAction(peopleApi.saveStaff, {
    refreshes: [...REFRESH, peopleApi.listAccounts],
    onDone: () => {
      saved()
      onSaved()
    },
  })
  const form = useZodForm(StaffInput, 'people', {
    name: staff?.name ?? '',
    nameAr: staff?.nameAr ?? '',
    userId: staff?.userId ?? null,
    job: staff?.job ?? 'waiter',
    homeBranchId: staff ? staff.homeBranchId : branch.id,
    branchIds: staff?.branchIds ?? [branch.id],
    startDate: staff?.startDate ?? today(),
    contractType: staff?.contractType ?? 'full_time',
    weeklyHours: staff?.weeklyHours ?? 48,
    dailyHours: staff?.dailyHours ?? 8,
    restDay: staff?.restDay ?? 0,
    shiftWorker: staff?.shiftWorker ?? false,
    outdoor: staff?.outdoor ?? false,
    nationality: staff?.nationality ?? null,
    skilled: staff?.skilled ?? false,
    birthDate: staff?.birthDate ?? null,
    phone: staff?.phone ?? '',
    tipPoints: staff?.tipPoints ?? 1,
    commissionBp: staff?.commissionBp ?? 0,
  })
  const { errors } = form.formState
  const blank = { setValueAs: (v: string | null) => v || null }
  const numeric = { setValueAs: (v: string | number) => Number(v) }
  const toggle = (name: 'shiftWorker' | 'outdoor' | 'skilled', label: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <Toggle label={label} checked={!!field.value} onChange={field.onChange} disabled={!editable} />
      )}
    />
  )
  const submit = form.handleSubmit((body) => save.mutate({ params: { id }, body }))
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <fieldset disabled={!editable} className="grid gap-4">
        <Problem error={save.error} />
        <TextField label={t('staff.name')} error={errors.name?.message} {...form.register('name')} />
        <TextField label={t('staff.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('staff.job')}
            options={JOBS.map((j) => ({ value: j, label: t(`job.${j}`) }))}
            {...form.register('job')}
          />
          <TextField label={t('staff.phone')} type="tel" dir="ltr" {...form.register('phone')} />
          <SelectField
            label={t('staff.home')}
            options={[
              ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
              { value: '', label: t('staff.headOffice') },
            ]}
            error={errors.homeBranchId?.message}
            {...form.register('homeBranchId', blank)}
          />
          <TextField
            label={t('staff.start')}
            type="date"
            error={errors.startDate?.message}
            {...form.register('startDate')}
          />
        </div>
        {me.branches.length > 1 && (
          <Controller
            control={form.control}
            name="branchIds"
            render={({ field }) => (
              <ChipGroup
                label={t('staff.branches')}
                options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
                value={field.value ?? []}
                onChange={field.onChange}
              />
            )}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('staff.contract')}
            options={CONTRACT_TYPES.map((c) => ({ value: c, label: t(`contract.${c}`) }))}
            {...form.register('contractType')}
          />
          <SelectField
            label={t('staff.restDay')}
            options={[0, 1, 2, 3, 4, 5, 6].map((d) => ({ value: String(d), label: t(`weekday.${d}`) }))}
            {...form.register('restDay', numeric)}
          />
          <TextField
            label={t('staff.dailyHours')}
            type="number"
            inputMode="numeric"
            error={errors.dailyHours?.message}
            {...form.register('dailyHours', numeric)}
          />
          <TextField
            label={t('staff.weeklyHours')}
            type="number"
            inputMode="numeric"
            error={errors.weeklyHours?.message}
            {...form.register('weeklyHours', numeric)}
          />
        </div>
        <SelectField
          label={t('staff.account')}
          hint={t('staff.accountHint')}
          error={errors.userId?.message}
          options={[
            { value: '', label: t('staff.noAccount') },
            ...(accounts.data ?? [])
              .filter((a) => !a.linked || a.id === staff?.userId)
              .map((a) => ({ value: a.id, label: localName(a) })),
          ]}
          // Options arrive after the form, so the value is kept by the form and not by the browser.
          {...form.register('userId', blank)}
          key={accounts.data ? 'ready' : 'loading'}
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('staff.nationality')}
            hint={t('staff.nationalityHint')}
            options={[
              { value: '', label: t('nationality.unset') },
              ...(['uae', 'gcc', 'other'] as const).map((n) => ({ value: n, label: t(`nationality.${n}`) })),
            ]}
            {...form.register('nationality', blank)}
          />
          <TextField
            label={t('staff.birth')}
            hint={t('staff.birthHint')}
            type="date"
            error={errors.birthDate?.message}
            {...form.register('birthDate', blank)}
          />
          <TextField
            label={t('staff.tipPoints')}
            type="number"
            inputMode="numeric"
            error={errors.tipPoints?.message}
            {...form.register('tipPoints', numeric)}
          />
          <Controller
            control={form.control}
            name="commissionBp"
            render={({ field }) => (
              <TextField
                label={t('staff.commission')}
                type="number"
                inputMode="decimal"
                min={0}
                max={50}
                step={0.5}
                error={errors.commissionBp?.message}
                defaultValue={(field.value ?? 0) / 100}
                onChange={(e) => field.onChange(Math.round(Number(e.target.value) * 100))}
              />
            )}
          />
        </div>
        {toggle('shiftWorker', t('staff.shiftWorker'))}
        {toggle('outdoor', t('staff.outdoor'))}
        {toggle('skilled', t('staff.skilled'))}
      </fieldset>
      {editable && (
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
      )}
    </form>
  )
}

function Documents({ staff }: { staff: StaffDetail }) {
  const t = useT('people')
  const format = useFormat()
  const saved = useSaved()
  const { can } = useSession()
  const atVenue = useVenueLink() !== null
  const editable = can('people.manage_staff') && !atVenue
  const [editing, setEditing] = useState<string | null>(null)
  const remove = useAction(peopleApi.removeDocument, { refreshes: REFRESH, onDone: saved })
  if (editing) {
    const found = staff.documents.find((d) => d.id === editing)
    return <DocumentForm id={editing} staffId={staff.id} found={found} onDone={() => setEditing(null)} />
  }
  return (
    <div className="grid gap-3">
      <Problem error={remove.error} />
      {staff.documents.length === 0 && <p className="text-ink-soft">{t('doc.empty')}</p>}
      <ul className="grid gap-2">
        {staff.documents.map((d) => (
          <li key={d.id} className="flex items-center gap-3 rounded-control border border-line px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {d.course ? t(`training.courses.${d.course}`) : t(`doc.${d.kind}`)}
              </p>
              {d.expiresOn && (
                <p className={d.expiresOn <= today() ? 'text-sm text-warn' : 'text-sm text-ink-soft'}>
                  {t(d.expiresOn < today() ? 'staff.expired' : 'staff.expiresOn', {
                    date: format.date(d.expiresOn),
                  })}
                </p>
              )}
            </div>
            {editable && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setEditing(d.id)}>
                  {t('doc.renew')}
                </Button>
                <IconButton
                  label={t('doc.remove')}
                  size="sm"
                  onClick={() => remove.mutate({ params: { id: d.id } })}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Button
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setEditing(newId())}
        >
          {t('doc.add')}
        </Button>
      )}
    </div>
  )
}

function DocumentForm({
  id,
  staffId,
  found,
  onDone,
}: {
  id: string
  staffId: string
  found: StaffDetail['documents'][number] | undefined
  onDone: () => void
}) {
  const t = useT('people')
  const saved = useSaved()
  const [kind, setKind] = useState<DocumentKind>(found?.kind ?? 'visa')
  const [number, setNumber] = useState('')
  const [issuedOn, setIssued] = useState(found?.issuedOn ?? '')
  const [expiresOn, setExpires] = useState(found?.expiresOn ?? '')
  const [fileId, setFile] = useState(found?.fileId ?? null)
  const [course, setCourse] = useState<TrainingCourse>(found?.course ?? 'basic_food_safety')
  const [provider, setProvider] = useState(found?.provider ?? '')
  const save = useAction(peopleApi.saveDocument, {
    refreshes: REFRESH,
    onDone: () => {
      saved()
      onDone()
    },
  })
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({
          params: { id },
          body: {
            staffId,
            kind,
            number: number || undefined,
            issuedOn: issuedOn || null,
            expiresOn: expiresOn || null,
            fileId,
            ...(kind === 'food_training' ? { course, provider } : {}),
          },
        })
      }}
    >
      <Problem error={save.error} />
      <SelectField
        label={t('doc.kind')}
        value={kind}
        onChange={(e) => setKind(e.target.value as DocumentKind)}
        options={DOCUMENT_KINDS.map((k) => ({ value: k, label: t(`doc.${k}`) }))}
      />
      {kind === 'food_training' && (
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t('training.course')}
            value={course}
            onChange={(e) => setCourse(e.target.value as TrainingCourse)}
            options={TRAINING_COURSES.map((c) => ({ value: c, label: t(`training.courses.${c}`) }))}
          />
          <TextField
            label={t('training.provider')}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          />
        </div>
      )}
      <TextField
        label={t('doc.number')}
        hint={found?.hasNumber ? t('doc.numberKeep') : undefined}
        dir="ltr"
        value={number}
        onChange={(e) => setNumber(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('doc.issued')}
          type="date"
          value={issuedOn}
          onChange={(e) => setIssued(e.target.value)}
        />
        <TextField
          label={t('doc.expires')}
          type="date"
          value={expiresOn}
          onChange={(e) => setExpires(e.target.value)}
        />
      </div>
      <FilePick label={t('doc.file')} value={fileId} onChange={setFile} />
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onDone}>
          {t('common:cancel')}
        </Button>
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </div>
    </form>
  )
}

/** Hidden until asked for, because every opening is written in the log. */
function Pay({ staffId }: { staffId: string }) {
  const t = useT('people')
  const open = useAction(peopleApi.openSensitive)
  const [data, setData] = useState<Sensitive | null>(null)
  const load = () => open.mutate({ params: { id: staffId } }, { onSuccess: setData })
  if (!data) {
    return (
      <div className="grid justify-items-start gap-3">
        <p>{t('pay.hidden')}</p>
        <p className="text-sm text-ink-soft">{t('pay.logged')}</p>
        <Problem error={open.error} />
        <Button
          variant="secondary"
          busy={open.isPending}
          icon={<Eye className="size-4" aria-hidden />}
          onClick={load}
        >
          {t('pay.show')}
        </Button>
      </div>
    )
  }
  return <PayForms staffId={staffId} data={data} reload={load} />
}

function PayForms({ staffId, data, reload }: { staffId: string; data: Sensitive; reload: () => void }) {
  const t = useT('people')
  const format = useFormat()
  const saved = useSaved()
  const { can } = useSession()
  const editable = can('people.manage_pay')
  const latest = data.pay.at(-1)
  const [pay, setPay] = useState<PayInput>({
    fromDate: today(),
    basicFils: latest?.basicFils ?? 0,
    housingFils: latest?.housingFils ?? 0,
    transportFils: latest?.transportFils ?? 0,
    otherFils: latest?.otherFils ?? 0,
  })
  const [bank, setBank] = useState({
    labourPersonId: data.bank.labourPersonId ?? '',
    routingCode: data.bank.routingCode ?? '',
    iban: data.bank.iban ?? '',
    salaryCardNo: data.bank.salaryCardNo ?? '',
  })
  const done = () => {
    saved()
    reload()
  }
  const addPay = useAction(peopleApi.addPay, { refreshes: REFRESH, onDone: done })
  const saveBank = useAction(peopleApi.saveBank, { onDone: done })
  const total = (p: PayInput) =>
    p.basicFils + (p.housingFils ?? 0) + (p.transportFils ?? 0) + (p.otherFils ?? 0)
  const money = (key: 'basicFils' | 'housingFils' | 'transportFils' | 'otherFils', label: string) => (
    <MoneyField
      label={label}
      value={(pay[key] ?? 0) as Fils}
      onChange={(v) => setPay({ ...pay, [key]: v ?? 0 })}
    />
  )
  const text = (key: keyof typeof bank, label: string) => (
    <TextField
      label={label}
      dir="ltr"
      disabled={!editable}
      value={bank[key]}
      onChange={(e) => setBank({ ...bank, [key]: e.target.value.replace(/\s/g, '').toUpperCase() })}
    />
  )
  return (
    <div className="grid gap-6">
      <section className="grid gap-3">
        <h3 className="font-semibold">{t('pay.current')}</h3>
        {data.pay.length === 0 ? (
          <p className="text-ink-soft">{t('pay.none')}</p>
        ) : (
          <Table
            caption={t('pay.current')}
            rows={data.pay.toReversed()}
            rowKey={(p) => p.id}
            columns={[
              { key: 'from', header: t('pay.from'), cell: (p) => format.date(p.fromDate) },
              { key: 'basic', header: t('pay.basic'), cell: (p) => format.amount(p.basicFils), align: 'end' },
              { key: 'total', header: t('pay.total'), cell: (p) => format.amount(total(p)), align: 'end' },
            ]}
          />
        )}
        {editable && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              addPay.mutate({ params: { id: staffId }, body: pay })
            }}
          >
            <Problem error={addPay.error} />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={t('pay.from')}
                type="date"
                value={pay.fromDate}
                onChange={(e) => setPay({ ...pay, fromDate: e.target.value })}
              />
              {money('basicFils', t('pay.basic'))}
              {money('housingFils', t('pay.housing'))}
              {money('transportFils', t('pay.transport'))}
              {money('otherFils', t('pay.other'))}
            </div>
            <p className="font-medium">
              {t('pay.total')}: {format.money(total(pay) as Fils)}
            </p>
            <Button type="submit" busy={addPay.isPending} disabled={!pay.basicFils || !pay.fromDate}>
              {t('pay.set')}
            </Button>
          </form>
        )}
      </section>
      <form
        className="grid gap-3 border-t border-line pt-5"
        onSubmit={(e) => {
          e.preventDefault()
          saveBank.mutate({
            params: { id: staffId },
            body: {
              labourPersonId: bank.labourPersonId || null,
              routingCode: bank.routingCode || null,
              iban: bank.iban || null,
              salaryCardNo: bank.salaryCardNo || null,
            },
          })
        }}
      >
        <h3 className="font-semibold">{t('pay.bank')}</h3>
        <Problem error={saveBank.error} />
        {text('labourPersonId', t('pay.personId'))}
        {text('routingCode', t('pay.routing'))}
        {text('iban', t('pay.iban'))}
        {text('salaryCardNo', t('pay.card'))}
        {editable && (
          <Button type="submit" variant="secondary" busy={saveBank.isPending}>
            {t('pay.saveBank')}
          </Button>
        )}
      </form>
    </div>
  )
}

function Leaving({ staff }: { staff: StaffDetail }) {
  const t = useT('people')
  const format = useFormat()
  const toast = useToast()
  const { can } = useSession()
  const [lastDay, setLastDay] = useState(staff.endDate ?? today())
  const [reason, setReason] = useState<'resigned' | 'terminated' | 'contract_end'>('resigned')
  const [result, setResult] = useState<Settlement | null>(null)
  const [confirm, setConfirm] = useState(false)
  const calculate = useAction(peopleApi.openSensitive)
  const settle = useApi(peopleApi.settlement, {
    params: { id: staff.id },
    query: { lastDay },
    enabled: false,
  })
  const end = useAction(peopleApi.endEmployment, {
    refreshes: REFRESH,
    onDone: (r) => {
      setResult(r)
      setConfirm(false)
      toast('done', t('leaving.done'))
    },
  })
  const line = (label: string, value: ReactNode) => (
    <div className="flex justify-between gap-4 border-b border-line py-2 last:border-0">
      <dt>{label}</dt>
      <dd className="font-medium num">{value}</dd>
    </div>
  )
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">{t('leaving.intro')}</p>
      <Problem error={settle.error ?? end.error ?? calculate.error} />
      <TextField
        label={t('leaving.lastDay')}
        type="date"
        value={lastDay}
        onChange={(e) => {
          setLastDay(e.target.value)
          setResult(null)
        }}
      />
      <Button
        variant="secondary"
        busy={settle.isFetching}
        disabled={!lastDay}
        onClick={() => settle.refetch().then((r) => setResult(r.data ?? null))}
      >
        {t('leaving.calculate')}
      </Button>
      {result && (
        <>
          <dl>
            {line(t('leaving.service'), t('leaving.days', { count: result.serviceDays }))}
            {line(t('leaving.gratuity'), format.money(result.gratuityFils as Fils))}
            {line(
              t('leaving.leave', { count: result.leaveMilli / 1000 }),
              format.money(result.leaveFils as Fils),
            )}
            {result.advanceFils > 0 && line(t('leaving.advance'), format.money(result.advanceFils as Fils))}
          </dl>
          <p className="font-medium">{t('leaving.payBy', { date: format.date(result.payBy) })}</p>
        </>
      )}
      {can('people.manage_pay') && !staff.endDate && result && (
        <>
          <SelectField
            label={t('leaving.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value as typeof reason)}
            options={(['resigned', 'terminated', 'contract_end'] as const).map((r) => ({
              value: r,
              label: t(`leaving.${r}`),
            }))}
          />
          <Button variant="danger" onClick={() => setConfirm(true)}>
            {t('leaving.confirm')}
          </Button>
        </>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('leaving.confirm')}
        body={t('leaving.confirmBody')}
        action={t('leaving.confirm')}
        busy={end.isPending}
        onConfirm={() => end.mutate({ params: { id: staff.id }, body: { lastDay, reason } })}
      />
    </div>
  )
}
