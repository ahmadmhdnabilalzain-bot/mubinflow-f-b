import { identityApi, Pin } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, LinkButton, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

const ROLES = ['waiter', 'cashier', 'kitchen', 'manager'] as const

/** A name, what they do, and a PIN for the till. */
export function TeamStep({ refresh }: { refresh: () => void }) {
  const t = useT('setup')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const { branch, can } = useSession()
  const [name, setName] = useState('')
  const [role, setRole] = useState<(typeof ROLES)[number]>('waiter')
  const [pin, setPin] = useState('')
  const add = useAction(identityApi.createUser, { onDone: refresh })
  const pinWrong = pin !== '' && !Pin.safeParse(pin).success
  if (!can('identity.manage_users')) return <p>{t('ask_owner')}</p>
  return (
    <form
      noValidate
      className="flex flex-wrap items-start gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        add.mutate(
          {
            body: {
              name: name.trim(),
              language: lang,
              status: 'active',
              pin,
              roles: [{ branchId: branch.id, builtinRole: role, roleId: null }],
            },
          },
          {
            onSuccess: (user) => {
              toast('done', t('team.added', { name: user.name }))
              setName('')
              setPin('')
            },
            onError: (err) => toast('error', errorText(err)),
          },
        )
      }}
    >
      <TextField label={t('team.name')} value={name} onChange={(e) => setName(e.target.value)} />
      <SelectField
        label={t('team.role')}
        value={role}
        onChange={(e) => setRole(e.target.value as typeof role)}
        options={ROLES.map((r) => ({ value: r, label: t(`identity:role.${r}`) }))}
      />
      <TextField
        className="w-36"
        label={t('team.pin')}
        hint={t('team.pin_hint')}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        value={pin}
        error={pinWrong ? t('team.pin_hint') : undefined}
        onChange={(e) => setPin(e.target.value)}
      />
      <div className="flex flex-wrap gap-2 self-end">
        <Button type="submit" busy={add.isPending} disabled={!name.trim() || !pin || pinWrong}>
          {t('team.add')}
        </Button>
        <LinkButton to="/settings/people" variant="quiet">
          {t('team.all')}
        </LinkButton>
      </div>
    </form>
  )
}
