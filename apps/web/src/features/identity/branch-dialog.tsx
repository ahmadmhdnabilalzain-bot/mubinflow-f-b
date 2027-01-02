import { type Branch, BranchInput, englishName, identityApi } from '@mubinflow/contracts'
import { Controller } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, Dialog, SelectField, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'
import { BranchCompany } from './branch-company.tsx'
import { BranchRuleFields } from './branch-fields.tsx'

/** Adds a branch, or changes one. */
export function BranchDialog({ branch, onClose }: { branch: Branch | null; onClose: () => void }) {
  const t = useT('identity')
  const toast = useToast()
  const errorText = useErrorText('identity')
  const { me } = useSession()
  const done = () => {
    toast('done', t('common:saved'))
    onClose()
  }
  const create = useAction(identityApi.createBranch, { refreshes: [identityApi.me], onDone: done })
  const update = useAction(identityApi.updateBranch, { refreshes: [identityApi.me], onDone: done })
  const form = useZodForm(
    BranchInput,
    'identity',
    branch
      ? { ...branch, name: englishName(branch), email: branch.email }
      : // A new outlet is most often in the same emirate as the first.
        { name: '', emirate: me.branches[0]?.emirate, venueTypes: [], closingHour: 5 },
  )
  const { errors } = form.formState
  const error = create.error ?? update.error
  const text = (name: 'nameAr' | 'address' | 'addressAr' | 'area' | 'phone') => ({
    label: t(`branch.${name}`),
    error: errors[name]?.message,
    ...form.register(name),
  })
  const submit = form.handleSubmit((body) =>
    branch ? update.mutate({ params: { id: branch.id }, body }) : create.mutate({ body }),
  )
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={branch ? t('company.edit_branch') : t('company.add_branch')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={create.isPending || update.isPending} onClick={submit}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      {branch && (
        <div className="mb-5">
          <BranchCompany branchId={branch.id} />
        </div>
      )}
      <form noValidate onSubmit={submit} className="grid gap-5">
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <TextField label={t('branch.name')} error={errors.name?.message} {...form.register('name')} />
        <TextField {...text('nameAr')} dir="rtl" lang="ar" />
        <BranchRuleFields control={form.control} prefix="" />
        <Controller
          control={form.control}
          name="insideHotel"
          render={({ field }) => (
            <Toggle
              label={t('branch.insideHotel')}
              hint={t('branch.insideHotel_hint')}
              checked={field.value ?? false}
              onChange={field.onChange}
            />
          )}
        />
        <TextField
          type="date"
          label={t('branch.openedOn')}
          hint={t('branch.openedOn_hint')}
          {...form.register('openedOn', { setValueAs: (v) => v || null })}
        />
        <SelectField
          label={t('branch.zone')}
          hint={t('branch.zone_hint')}
          options={[...new Set(['mainland', 'difc', 'adgm', 'free_zone', branch?.zone ?? 'mainland'])].map(
            (z) => ({
              value: z,
              label: ['mainland', 'difc', 'adgm', 'free_zone'].includes(z) ? t(`branch.zone.${z}`) : z,
            }),
          )}
          {...form.register('zone')}
        />
        <TextField {...text('area')} />
        <TextField {...text('address')} />
        <TextField {...text('addressAr')} dir="rtl" lang="ar" />
        <TextField {...text('phone')} type="tel" dir="ltr" />
        <TextField
          label={t('branch.seats')}
          inputMode="numeric"
          error={errors.seats?.message}
          {...form.register('seats', {
            setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
          })}
        />
        <SelectField
          label={t('branch.closingHour')}
          hint={t('branch.closingHour_hint')}
          options={[0, 1, 2, 3, 4, 5, 6, 7, 8].map((h) => ({ value: String(h), label: `0${h}:00` }))}
          {...form.register('closingHour', { setValueAs: Number })}
        />
        <SelectField
          label={t('branch.status')}
          hint={t('branch.status_hint')}
          options={(['active', 'paused', 'closed'] as const).map((s) => ({
            value: s,
            label: t(`branch.status.${s}`),
          }))}
          {...form.register('status')}
        />
      </form>
    </Dialog>
  )
}
