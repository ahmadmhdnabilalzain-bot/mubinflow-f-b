import { identityApi, PERMISSIONS, type Permission } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, TextField, useErrorText } from '@/shared/ui'

export interface CustomRole {
  id: string
  name: string
  permissions: string[]
}

/** A role of the company's own: a name and what it allows. */
export function RoleDialog({ role, onClose }: { role: CustomRole; onClose: () => void }) {
  const t = useT('identity')
  const { lang } = useI18n()
  const { can } = useSession()
  const errorText = useErrorText('identity')
  const [name, setName] = useState(role.name)
  const [chosen, setChosen] = useState(() => new Set(role.permissions))
  const save = useAction(identityApi.saveRole, { refreshes: [identityApi.listRoles], onDone: onClose })
  const toggle = (key: string, on: boolean) =>
    setChosen((all) => {
      const next = new Set(all)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={role.name ? t('roles.edit') : t('roles.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!name.trim()}
            onClick={() => save.mutate({ params: { id: role.id }, body: { name, permissions: [...chosen] } })}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField label={t('roles.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">{t('roles.permissions')}</legend>
          {(Object.keys(PERMISSIONS) as Permission[]).map((key) => (
            <CheckboxField
              key={key}
              label={PERMISSIONS[key][lang]}
              checked={chosen.has(key)}
              disabled={!can(key) && !chosen.has(key)}
              onChange={(on) => toggle(key, on)}
            />
          ))}
        </fieldset>
      </div>
    </Dialog>
  )
}
