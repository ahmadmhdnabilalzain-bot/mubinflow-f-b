import { BUILTIN_ROLES, type BuiltinRole, identityApi, type User, UserInput } from '@mubinflow/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { Controller, useFieldArray } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  Dialog,
  IconButton,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { PersonCards } from './person-cards.tsx'
import type { CustomRole } from './role-dialog.tsx'

/** Adds a person who can sign in, or changes one. */
export function PersonDialog({
  person,
  roles,
  onClose,
}: {
  person: User | null
  roles: CustomRole[]
  onClose: () => void
}) {
  const t = useT('identity')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const { me, branch } = useSession()
  const done = () => {
    toast('done', t('common:saved'))
    onClose()
  }
  const create = useAction(identityApi.createUser, { refreshes: [identityApi.listUsers], onDone: done })
  const update = useAction(identityApi.updateUser, { refreshes: [identityApi.listUsers], onDone: done })
  // Somebody who runs one branch can only give roles there, so that is where a new role starts.
  const runsAll = me.permissions.includes('identity.manage_users')
  const startsIn = runsAll && me.branches.length === 1 ? null : branch.id
  const form = useZodForm(UserInput, 'identity', {
    name: person?.name ?? '',
    nameAr: person?.nameAr ?? '',
    email: person?.email ?? null,
    phone: person?.phone ?? '',
    language: person?.language ?? me.company.language,
    status: person?.status ?? 'active',
    roles: person?.roles ?? [{ branchId: startsIn, builtinRole: 'waiter', roleId: null }],
    reportDays: person?.reportDays ?? null,
  })
  const held = useFieldArray({ control: form.control, name: 'roles' })
  const { errors } = form.formState
  const resetStep = useAction(identityApi.resetTwoStep, {
    refreshes: [identityApi.listUsers],
    onDone: done,
  })
  const error = create.error ?? update.error ?? resetStep.error
  const empty = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const submit = form.handleSubmit((body) =>
    person ? update.mutate({ params: { id: person.id }, body }) : create.mutate({ body }),
  )
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={person ? t('people.edit') : t('people.add')}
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
      <form noValidate onSubmit={submit} className="grid gap-5">
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <TextField label={t('people.name')} error={errors.name?.message} {...form.register('name')} />
        <TextField label={t('people.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        <TextField
          label={t('people.report_days')}
          hint={t('people.report_days_hint')}
          inputMode="numeric"
          dir="ltr"
          error={errors.reportDays?.message}
          {...form.register('reportDays', { setValueAs: (v) => (v === '' || v === null ? null : Number(v)) })}
        />
        {held.fields.map((row, i) => (
          <div key={row.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <Controller
              control={form.control}
              name={`roles.${i}`}
              render={({ field }) => (
                <>
                  <SelectField
                    label={t('people.role')}
                    value={field.value.builtinRole ?? field.value.roleId ?? ''}
                    onChange={(e) => {
                      const builtin = BUILTIN_ROLES.find((r) => r === e.target.value) as
                        | BuiltinRole
                        | undefined
                      field.onChange({
                        ...field.value,
                        builtinRole: builtin ?? null,
                        roleId: builtin ? null : e.target.value,
                      })
                    }}
                    options={[
                      ...BUILTIN_ROLES.map((r) => ({ value: r, label: t(`role.${r}`) })),
                      ...roles.map((r) => ({ value: r.id, label: r.name })),
                    ]}
                  />
                  <SelectField
                    label={t('people.where')}
                    value={field.value.branchId ?? ''}
                    onChange={(e) => field.onChange({ ...field.value, branchId: e.target.value || null })}
                    options={[
                      { value: '', label: t('people.everywhere') },
                      ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
                    ]}
                  />
                </>
              )}
            />
            <IconButton
              label={t('common:delete')}
              disabled={held.fields.length === 1}
              onClick={() => held.remove(i)}
            >
              <Trash2 className="size-4.5" aria-hidden />
            </IconButton>
          </div>
        ))}
        <Button
          variant="quiet"
          size="sm"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() =>
            held.append({ branchId: runsAll ? null : branch.id, builtinRole: 'waiter', roleId: null })
          }
        >
          {t('roles.add')}
        </Button>
        <TextField
          label={t('people.pin')}
          hint={person?.hasPin ? t('people.pin_set') : t('people.pin_hint')}
          error={errors.pin?.message}
          inputMode="numeric"
          dir="ltr"
          type="password"
          autoComplete="off"
          {...form.register('pin', { setValueAs: empty })}
        />
        {person && <PersonCards userId={person.id} />}
        <TextField
          label={t('people.email')}
          type="email"
          dir="ltr"
          autoComplete="off"
          error={errors.email?.message}
          {...form.register('email', { setValueAs: (v) => empty(v) ?? null })}
        />
        <TextField
          label={t('people.password')}
          hint={person?.hasPassword ? t('people.password_set') : t('people.password_hint')}
          error={errors.password?.message}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          {...form.register('password', { setValueAs: empty })}
        />
        {person?.hasTwoStep && person.id !== me.user.id && (
          <div className="grid gap-2 rounded-card border border-line p-3">
            <p>{t('people.two_step_on')}</p>
            <Button
              variant="secondary"
              className="justify-self-start"
              busy={resetStep.isPending}
              onClick={() => resetStep.mutate({ params: { id: person.id } })}
            >
              {t('people.two_step_reset')}
            </Button>
          </div>
        )}
        <TextField label={t('people.phone')} type="tel" dir="ltr" {...form.register('phone')} />
        <SelectField
          label={t('people.language')}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية' },
          ]}
          {...form.register('language')}
        />
        <Controller
          control={form.control}
          name="status"
          render={({ field }) => (
            <Toggle
              label={t('people.active')}
              checked={field.value !== 'disabled'}
              onChange={(on) => field.onChange(on ? 'active' : 'disabled')}
            />
          )}
        />
      </form>
    </Dialog>
  )
}
