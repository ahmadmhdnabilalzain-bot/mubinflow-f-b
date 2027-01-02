import { type Branch, type Brand, CompanyInput, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { BranchDialog } from '@/features/identity/branch-dialog'
import { BrandDialog } from '@/features/identity/brand-dialog'
import { Companies } from '@/features/identity/entities'
import { fileUrl, useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  Card,
  PageHeader,
  SelectField,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function CompanyPage() {
  const t = useT('identity')
  const localName = useLocalName()
  const { me } = useSession()
  const [branch, setBranch] = useState<Branch | 'new' | null>(null)
  const [brand, setBrand] = useState<Brand | null>(null)
  return (
    <>
      <PageHeader title={t('company.title')} intro={t('company.intro')} />
      <div className="grid gap-8">
        <Card title={t('company.details')}>
          <CompanyForm />
        </Card>
        <Companies />
        <Card title={t('security.title')}>
          <Security />
        </Card>
        <section className="grid gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">{t('company.branches')}</h2>
            <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setBranch('new')}>
              {t('company.add_branch')}
            </Button>
          </div>
          <Table
            caption={t('company.branches')}
            rows={me.branches}
            rowKey={(b) => b.id}
            onOpen={setBranch}
            columns={[
              { key: 'name', header: t('branch.name'), cell: localName },
              { key: 'emirate', header: t('signup.emirate'), cell: (b) => t(`common:emirate.${b.emirate}`) },
              {
                key: 'type',
                header: t('branch.type'),
                optional: true,
                cell: (b) => b.venueTypes.map((v) => t(`common:venue.${v}`)).join(', '),
              },
              {
                key: 'status',
                header: t('branch.status'),
                cell: (b) => (
                  <Badge tone={b.status === 'active' ? 'good' : 'neutral'}>
                    {t(`branch.status.${b.status}`)}
                  </Badge>
                ),
              },
            ]}
          />
        </section>
        <section className="grid gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">{t('company.brands')}</h2>
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setBrand({ id: newId(), name: '', nameAr: null, logoFileId: null, color: null })}
            >
              {t('company.add_brand')}
            </Button>
          </div>
          <ul className="flex flex-wrap gap-3">
            {me.brands.map((b) => (
              <li key={b.id}>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setBrand(b)}
                  icon={
                    b.logoFileId ? (
                      <img src={fileUrl(b.logoFileId, 96)} alt="" className="size-8 rounded object-contain" />
                    ) : (
                      <span
                        className="size-5 rounded-full border border-line"
                        style={{ background: b.color ?? 'transparent' }}
                      />
                    )
                  }
                >
                  {localName(b)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {branch && <BranchDialog branch={branch === 'new' ? null : branch} onClose={() => setBranch(null)} />}
      {brand && <BrandDialog brand={brand} onClose={() => setBrand(null)} />}
    </>
  )
}

function CompanyForm() {
  const t = useT('identity')
  const toast = useToast()
  const errorText = useErrorText('identity')
  const { me } = useSession()
  const save = useAction(identityApi.updateCompany, {
    refreshes: [identityApi.me],
    onDone: () => toast('done', t('common:saved')),
  })
  const c = me.company
  const form = useZodForm(CompanyInput, 'identity', {
    name: c.name,
    legalName: c.legalName,
    legalNameAr: c.legalNameAr ?? '',
    trn: c.trn ?? '',
    tradeLicenceNo: c.tradeLicenceNo ?? '',
    language: c.language,
    largeTaxpayer: c.largeTaxpayer,
  })
  const { errors } = form.formState
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((body) => save.mutate({ body }))}
      className="grid gap-5 md:grid-cols-2"
    >
      <TextField label={t('company.name')} error={errors.name?.message} {...form.register('name')} />
      <TextField
        label={t('company.legalName')}
        error={errors.legalName?.message}
        {...form.register('legalName')}
      />
      <TextField label={t('company.legalNameAr')} dir="rtl" lang="ar" {...form.register('legalNameAr')} />
      <TextField label={t('company.licence')} dir="ltr" {...form.register('tradeLicenceNo')} />
      <TextField
        label={t('company.trn')}
        hint={t('company.trn_hint')}
        inputMode="numeric"
        dir="ltr"
        error={errors.trn?.message}
        {...form.register('trn', { setValueAs: (v: string) => v.replace(/\s/g, '') || null })}
      />
      <SelectField
        label={t('company.language')}
        options={[
          { value: 'en', label: 'English' },
          { value: 'ar', label: 'العربية' },
        ]}
        {...form.register('language')}
      />
      <div className="flex items-center gap-4 md:col-span-2">
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </form>
  )
}

function Security() {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const { me } = useSession()
  const save = useAction(identityApi.saveSecurity, { refreshes: [identityApi.me] })
  return (
    <div className="grid gap-2">
      <Toggle
        label={t('security.two_step')}
        hint={t('security.two_step_hint')}
        checked={me.company.twoStepRequired}
        onChange={(twoStepRequired) => save.mutate({ body: { twoStepRequired } })}
      />
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
    </div>
  )
}
