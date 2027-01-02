import { customersApi, EMIRATES, type SellerBusiness, SellerBusinessInput } from '@mubinflow/contracts'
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
        {text('supportPhone')}
        <TextField
          label={t('business.supportEmail')}
          type="email"
          dir="ltr"
          error={errors.supportEmail?.message}
          {...form.register('supportEmail', { setValueAs: (v) => v || null })}
        />
        {text('supportHours')}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <Button type="submit" busy={save.isPending} className="justify-self-start">
          {t('business.save')}
        </Button>
      </form>
      <Card title={t('business.licence_key')} className="max-w-xl">
        <p className="mb-2 text-sm text-ink-soft">{t('business.licence_key_body')}</p>
        <code dir="ltr" className="break-all text-sm select-all">
          {data.licenceKey}
        </code>
      </Card>
    </div>
  )
}
