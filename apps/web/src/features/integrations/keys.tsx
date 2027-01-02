import { API_SCOPES, type ApiKey, type ApiScope, integrationsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  EmptyState,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { SecretOnce } from './secret-once.tsx'

/** A day chosen here means the whole of it, in the UAE. */
const endOfDay = (day: string) => (day ? `${day}T23:59:59+04:00` : null)

export function Keys() {
  const t = useT('integrations')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('integrations')
  const { me, branch } = useSession()
  const list = useApi(integrationsApi.keys)
  const [label, setLabel] = useState('')
  const [branchId, setBranchId] = useState(branch.id)
  const [scopes, setScopes] = useState<ApiScope[]>([])
  const [sandbox, setSandbox] = useState(false)
  const [until, setUntil] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  const [stopping, setStopping] = useState<ApiKey | null>(null)
  const onError = (e: unknown) => toast('error', errorText(e))
  const create = useAction(integrationsApi.createKey, {
    refreshes: [integrationsApi.keys],
    onDone: ({ key }) => {
      setShown(key)
      setLabel('')
      setScopes([])
    },
  })
  const revoke = useAction(integrationsApi.revokeKey, {
    refreshes: [integrationsApi.keys],
    onDone: () => setStopping(null),
  })
  const branchName = (id: string) => {
    const found = me.branches.find((b) => b.id === id)
    return found ? name(found) : ''
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate(
      { body: { name: label, branchId, scopes, sandbox, expiresAt: endOfDay(until) } },
      { onError },
    )
  }
  const pick = (scope: ApiScope, on: boolean) =>
    setScopes((now) => (on ? [...now, scope] : now.filter((s) => s !== scope)))
  return (
    <Card title={t('keys.title')}>
      <div className="grid gap-4">
        {shown && <SecretOnce label={t('keys.yours')} value={shown} onDone={() => setShown(null)} />}
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('keys.name')}
              hint={t('keys.name_hint')}
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <SelectField
              label={t('branch')}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              options={me.branches.map((b) => ({ value: b.id, label: name(b) }))}
            />
          </div>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">{t('keys.may')}</legend>
            {API_SCOPES.map((scope) => (
              <CheckboxField
                key={scope}
                label={t(`scope.${scope.replace('.', '_')}`)}
                checked={scopes.includes(scope)}
                onChange={(on) => pick(scope, on)}
              />
            ))}
          </fieldset>
          <CheckboxField label={t('keys.sandbox')} checked={sandbox} onChange={setSandbox} />
          <TextField
            label={t('keys.until')}
            hint={t('keys.until_hint')}
            type="date"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
          <Button type="submit" busy={create.isPending} disabled={!label.trim() || scopes.length === 0}>
            {t('keys.make')}
          </Button>
        </form>
        <QueryView query={list}>
          {(keys) =>
            keys.length === 0 ? (
              <EmptyState title={t('keys.none')} />
            ) : (
              <ul className="grid gap-2">
                {keys.map((k) => (
                  <li key={k.id} className="grid gap-1 rounded-card border border-line p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{k.name}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        {k.sandbox && <Badge tone="neutral">{t('keys.sandbox_badge')}</Badge>}
                        {k.revokedAt ? (
                          <Badge tone="neutral">{t('keys.stopped')}</Badge>
                        ) : (
                          <Button variant="secondary" onClick={() => setStopping(k)}>
                            {t('keys.stop')}
                          </Button>
                        )}
                      </span>
                    </div>
                    <p className="text-sm text-ink-soft">
                      <code dir="ltr">{k.hint}…</code> · {branchName(k.branchId)}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {k.scopes.map((s) => t(`scope.${s.replace('.', '_')}`)).join(' · ')}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {k.lastUsedAt
                        ? t('keys.used', { at: format.dateTime(k.lastUsedAt) })
                        : t('keys.unused')}
                      {k.expiresAt ? ` · ${t('keys.expires', { at: format.date(k.expiresAt) })}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </div>
      <ConfirmDialog
        open={stopping !== null}
        onClose={() => setStopping(null)}
        onConfirm={() => stopping && revoke.mutate({ params: { id: stopping.id } }, { onError })}
        title={t('keys.stop_title', { name: stopping?.name ?? '' })}
        body={t('keys.stop_body')}
        action={t('keys.stop')}
        busy={revoke.isPending}
      />
    </Card>
  )
}
