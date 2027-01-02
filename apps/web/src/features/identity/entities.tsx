import { identityApi, type LegalEntity, LegalEntityInput } from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, Dialog, SelectField, Table, TextField, useErrorText, useToast } from '@/shared/ui'

const EMIRATES = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'] as const

/** The business's other companies, each with its own tax number. Quiet until there is a second one. */
export function Companies() {
  const t = useT('identity')
  const localName = useLocalName()
  const { me } = useSession()
  const { entities, several, nameOf, entityOf } = useLegalEntities()
  const [editing, setEditing] = useState<LegalEntity | 'new' | null>(null)
  if (me.node !== 'cloud' || entities.length === 0) return null
  const today = localDate(new Date())
  return (
    <section className="grid gap-3">
      {several ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{t('companies.title')}</h2>
            <Button
              size="sm"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setEditing('new')}
            >
              {t('companies.add')}
            </Button>
          </div>
          <p className="text-ink-soft">{t('companies.intro')}</p>
          <Table
            caption={t('companies.title')}
            rows={entities}
            rowKey={(e) => e.id}
            onOpen={setEditing}
            columns={[
              { key: 'name', header: t('company.legalName'), cell: nameOf },
              {
                key: 'trn',
                header: t('company.trn'),
                cell: (e) => (e.trn ? <bdi dir="ltr">{e.trn}</bdi> : t('companies.no_trn')),
              },
              {
                key: 'branches',
                header: t('company.branches'),
                cell: (e) =>
                  me.branches
                    .filter((b) => entityOf(b.id, today)?.id === e.id)
                    .map(localName)
                    .join(', '),
              },
            ]}
          />
        </>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setEditing('new')}>
            {t('companies.first')}
          </Button>
        </div>
      )}
      {editing && (
        <EntityDialog entity={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </section>
  )
}

function EntityDialog({ entity, onClose }: { entity: LegalEntity | null; onClose: () => void }) {
  const t = useT('identity')
  const toast = useToast()
  const errorText = useErrorText('identity')
  const [id] = useState(() => entity?.id ?? newId())
  const save = useAction(identityApi.saveLegalEntity, {
    refreshes: [identityApi.legalEntities, identityApi.me],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const form = useZodForm(LegalEntityInput, 'identity', {
    name: entity?.name ?? '',
    nameAr: entity?.nameAr ?? '',
    trn: entity?.trn ?? '',
    vatRegisteredOn: entity?.vatRegisteredOn ?? null,
    tradeLicenceNo: entity?.tradeLicenceNo ?? '',
    address: entity?.address ?? '',
    addressAr: entity?.addressAr ?? '',
    emirate: entity?.emirate ?? 'DXB',
  })
  const { errors } = form.formState
  const submit = form.handleSubmit((body) => save.mutate({ params: { id }, body }))
  const empty = (v: string) => v || null
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={entity ? t('companies.edit') : t('companies.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <form noValidate onSubmit={submit} className="grid gap-5">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField label={t('company.legalName')} error={errors.name?.message} {...form.register('name')} />
        <TextField label={t('company.legalNameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        <TextField
          label={t('company.trn')}
          hint={t('company.trn_hint')}
          inputMode="numeric"
          dir="ltr"
          error={errors.trn?.message}
          {...form.register('trn', { setValueAs: (v) => (v ?? '').replace(/\s/g, '') || null })}
        />
        <TextField
          label={t('companies.registered_on')}
          type="date"
          error={errors.vatRegisteredOn?.message}
          {...form.register('vatRegisteredOn', { setValueAs: empty })}
        />
        <TextField label={t('company.licence')} dir="ltr" {...form.register('tradeLicenceNo')} />
        <TextField label={t('branch.address')} {...form.register('address')} />
        <TextField label={t('branch.addressAr')} dir="rtl" lang="ar" {...form.register('addressAr')} />
        <SelectField
          label={t('signup.emirate')}
          options={EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) }))}
          {...form.register('emirate')}
        />
      </form>
    </Dialog>
  )
}
