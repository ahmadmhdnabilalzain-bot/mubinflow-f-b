import { customersApi, EMIRATES, type SellerBusiness, SellerBusinessInput } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useOperator } from '@/entities/operator'
import { ResellerAccount } from '@/features/operator/reseller-account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  Card,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function BusinessPage() {
  const t = useT('operator')
  const query = useApi(customersApi.sellerBusiness)
  return (
    <>
      <PageHeader title={t('nav.business')} intro={t('business.intro')} />
      <QueryView query={query}>{(data) => <Form data={data} />}</QueryView>
    </>
  )
}

function Form({ data }: { data: SellerBusiness }) {
  const { isSeller, staff } = useOperator()
  const t = useT('operator')
  const common = useT('common')
  const toast = useToast()
  const errorText = useErrorText('operator')
  const save = useAction(customersApi.saveSellerBusiness, {
    refreshes: [customersApi.sellerBusiness],
    onDone: () => toast('done', t('subscription.saved')),
  })
  const form = useZodForm(SellerBusinessInput, 'operator', {
    companyName: data.companyName ?? '',
    legalName: data.legalName ?? '',
    trn: data.trn ?? '',
    address: data.address ?? '',
    emirate: data.emirate ?? 'DXB',
    trialDays: data.trialDays,
    pausePercent: data.pausePercent,
    supportPhone: data.supportPhone ?? '',
    supportEmail: data.supportEmail ?? '',
    supportHours: data.supportHours ?? '',
    supportUrgentHours: data.supportUrgentHours,
    supportNormalHours: data.supportNormalHours,
    uptimeTargetPercent: data.uptimeTargetPercent,
  })
  const { errors } = form.formState
  const submit = form.handleSubmit((values) => save.mutate({ body: values }))
  const text = (name: 'companyName' | 'legalName' | 'address' | 'supportPhone' | 'supportHours') => (
    <TextField label={t(`business.${name}`)} error={errors[name]?.message} {...form.register(name)} />
  )
  return (
    <div className="grid gap-6">
      <form onSubmit={submit} className="grid max-w-xl gap-4" noValidate>
        {text('companyName')}
        {text('legalName')}
        <TextField
          label={t('business.trn')}
          dir="ltr"
          error={errors.trn?.message}
          {...form.register('trn', { setValueAs: (v) => v || null })}
        />
        {text('address')}
        <SelectField
          label={t('new.emirate')}
          {...form.register('emirate')}
          options={EMIRATES.map((e) => ({ value: e, label: common(`emirate.${e}`) }))}
        />
        {isSeller && (
          <>
            <TextField
              label={t('business.trialDays')}
              type="number"
              inputMode="numeric"
              error={errors.trialDays?.message}
              {...form.register('trialDays')}
            />
            <TextField
              label={t('business.pausePercent')}
              type="number"
              inputMode="numeric"
              error={errors.pausePercent?.message}
              {...form.register('pausePercent')}
            />
          </>
        )}
        {text('supportPhone')}
        <TextField
          label={t('business.supportEmail')}
          type="email"
          dir="ltr"
          error={errors.supportEmail?.message}
          {...form.register('supportEmail', { setValueAs: (v) => v || null })}
        />
        {text('supportHours')}
        {(['supportUrgentHours', 'supportNormalHours'] as const).map((name) => (
          <TextField
            key={name}
            label={t(`business.${name}`)}
            hint={t('business.promises_hint')}
            type="number"
            inputMode="numeric"
            error={errors[name]?.message}
            {...form.register(name, { setValueAs: (v) => (v === '' || v === null ? null : Number(v)) })}
          />
        ))}
        {isSeller && (
          <TextField
            label={t('business.uptimeTargetPercent')}
            hint={t('business.promises_hint')}
            type="number"
            step="0.01"
            inputMode="decimal"
            error={errors.uptimeTargetPercent?.message}
            {...form.register('uptimeTargetPercent', {
              setValueAs: (v) => (v === '' || v === null ? null : Number(v)),
            })}
          />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <Button type="submit" busy={save.isPending} className="justify-self-start">
          {t('business.save')}
        </Button>
      </form>
      {data.companyName && <BooksLogin email={data.booksEmail} />}
      {staff.resellerId && (
        <Card title={t('share.mine')} className="max-w-xl">
          <ResellerAccount id={staff.resellerId} />
        </Card>
      )}
      {isSeller && (
        <Card title={t('business.licence_key')} className="max-w-xl">
          <p className="mb-2 text-sm text-ink-soft">{t('business.licence_key_body')}</p>
          <code dir="ltr" className="break-all text-sm select-all">
            {data.licenceKey}
          </code>
        </Card>
      )}
    </div>
  )
}

/** The seller's books are a company's books: this is who signs in to them, on the normal sign-in page. */
function BooksLogin({ email: current }: { email: string | null }) {
  const t = useT('operator')
  const toast = useToast()
  const errorText = useErrorText('operator')
  const [email, setEmail] = useState(current ?? '')
  const [password, setPassword] = useState('')
  const save = useAction(customersApi.saveBooksLogin, {
    refreshes: [customersApi.sellerBusiness],
    onDone: () => {
      setPassword('')
      toast('done', t('subscription.saved'))
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ body: { email, password } })
  }
  return (
    <Card title={t('business.books')} className="max-w-xl">
      <form onSubmit={submit} className="grid gap-3">
        <p className="text-sm text-ink-soft">{t('business.books_body')}</p>
        <TextField
          label={t('login.email')}
          type="email"
          dir="ltr"
          required
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label={t('team.new_password')}
          type="password"
          dir="ltr"
          required
          minLength={10}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" variant="secondary" busy={save.isPending} className="justify-self-start">
          {t('business.books_save')}
        </Button>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Card>
  )
}
