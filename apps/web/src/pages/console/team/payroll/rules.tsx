import { PayrollSettings, peopleApi } from '@mubinflow/contracts'
import { type ReactNode, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, QueryView, SelectField, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'

export function Rules() {
  const settings = useApi(peopleApi.payrollSettings)
  return <QueryView query={settings}>{(data) => <Form data={data} />}</QueryView>
}

type Percent =
  | 'serviceChargeShareBp'
  | 'labourTargetBp'
  | 'pensionUaeEmployeeBp'
  | 'pensionUaeEmployerBp'
  | 'pensionGccEmployeeBp'
  | 'pensionGccEmployerBp'

function Form({ data }: { data: PayrollSettings }) {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const { can } = useSession()
  const editable = can('people.manage_pay')
  const [form, setForm] = useState(data)
  const [invalid, setInvalid] = useState<Record<string, string>>({})
  const save = useAction(peopleApi.savePayrollSettings, {
    refreshes: [peopleApi.payrollSettings],
    onDone: () => toast('done', t('common:saved')),
  })
  const set = (next: Partial<PayrollSettings>) => setForm({ ...form, ...next })
  const percent = (key: Percent, label: string) => (
    <TextField
      label={label}
      type="number"
      inputMode="decimal"
      min={0}
      step="0.01"
      value={form[key] === null || form[key] === undefined ? '' : form[key] / 100}
      onChange={(e) => {
        const value = e.target.value === '' ? null : Math.round(Number(e.target.value) * 100)
        set({ [key]: value ?? (key.startsWith('pension') ? null : 0) })
      }}
    />
  )
  const text = (key: 'employerId' | 'employerRoutingCode' | 'employerReference', label: string) => (
    <TextField
      label={label}
      dir="ltr"
      value={form[key] ?? ''}
      error={invalid[key]}
      onChange={(e) => set({ [key]: e.target.value || null })}
    />
  )
  const rule = (key: 'restDayRule' | 'holidayRule', label: string) => (
    <SelectField
      label={label}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value as 'pay' | 'day_off' })}
      options={(['pay', 'day_off'] as const).map((v) => ({ value: v, label: t(`payroll.rule.${v}`) }))}
    />
  )
  const section = (title: string, children: ReactNode) => (
    <Card title={title}>
      <div className="grid gap-3">{children}</div>
    </Card>
  )
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        const checked = PayrollSettings.safeParse(form)
        if (!checked.success) {
          setInvalid(
            Object.fromEntries(
              checked.error.issues.map((i) => [String(i.path[0]), t(`validation.${i.message}`)]),
            ),
          )
          return
        }
        setInvalid({})
        save.mutate({ body: checked.data })
      }}
    >
      <fieldset disabled={!editable} className="grid items-start gap-4 lg:grid-cols-2">
        {section(
          t('payroll.shareSection'),
          <>
            {percent('serviceChargeShareBp', t('payroll.serviceShare'))}
            <Toggle
              label={t('payroll.tips')}
              checked={!!form.tipsThroughPayroll}
              onChange={(tipsThroughPayroll) => set({ tipsThroughPayroll })}
            />
            <SelectField
              label={t('payroll.shareBy')}
              value={form.shareBy}
              onChange={(e) => set({ shareBy: e.target.value as 'equal' | 'hours' | 'points' })}
              options={(['equal', 'hours', 'points'] as const).map((v) => ({
                value: v,
                label: t(`payroll.shareBy.${v}`),
              }))}
            />
          </>,
        )}
        {section(
          t('payroll.extraSection'),
          <>
            {rule('restDayRule', t('payroll.restDayRule'))}
            {rule('holidayRule', t('payroll.holidayRule'))}
            <TextField
              label={t('payroll.overtimeAfter')}
              type="number"
              inputMode="numeric"
              value={form.overtimeAfterMinutes}
              onChange={(e) => set({ overtimeAfterMinutes: Number(e.target.value) })}
            />
            {percent('labourTargetBp', t('payroll.target'))}
          </>,
        )}
        {section(
          t('payroll.wageSection'),
          <>
            {text('employerId', t('payroll.employerId'))}
            {text('employerRoutingCode', t('payroll.employerRouting'))}
            {text('employerReference', t('payroll.reference'))}
            <SelectField
              label={t('payroll.emiratiSector')}
              value={form.emiratiSector}
              onChange={(e) => set({ emiratiSector: e.target.value as PayrollSettings['emiratiSector'] })}
              options={(['ask', 'listed', 'not_listed'] as const).map((v) => ({
                value: v,
                label: t(`payroll.emiratiSector.${v}`),
              }))}
            />
          </>,
        )}
        {section(
          t('payroll.pensionSection'),
          <>
            <p className="text-sm text-ink-soft">{t('payroll.pensionHint')}</p>
            <div className="grid grid-cols-2 items-end gap-3">
              {percent('pensionUaeEmployeeBp', t('payroll.uaeEmployee'))}
              {percent('pensionUaeEmployerBp', t('payroll.uaeEmployer'))}
              {percent('pensionGccEmployeeBp', t('payroll.gccEmployee'))}
              {percent('pensionGccEmployerBp', t('payroll.gccEmployer'))}
            </div>
          </>,
        )}
      </fieldset>
      {save.error && (
        <p role="alert" className="mt-3 text-danger">
          {errorText(save.error)}
        </p>
      )}
      {editable && (
        <Button type="submit" className="mt-4" busy={save.isPending}>
          {t('payroll.saveRules')}
        </Button>
      )}
    </form>
  )
}
