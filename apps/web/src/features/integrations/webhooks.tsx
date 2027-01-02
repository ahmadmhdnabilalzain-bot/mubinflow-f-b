import { integrationsApi, WEBHOOK_EVENTS, type Webhook, type WebhookEvent } from '@mubinflow/contracts'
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
  EmptyState,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { SecretOnce } from './secret-once.tsx'

const key = (event: string) => `event.${event.replace('.', '_')}`

export function Webhooks() {
  const t = useT('integrations')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('integrations')
  const { me, branch } = useSession()
  const hooks = useApi(integrationsApi.webhooks)
  const sent = useApi(integrationsApi.deliveries)
  const [url, setUrl] = useState('')
  const [branchId, setBranchId] = useState(branch.id)
  const [events, setEvents] = useState<WebhookEvent[]>([])
  const [secret, setSecret] = useState<string | null>(null)
  const onError = (e: unknown) => toast('error', errorText(e))
  const refreshes = [integrationsApi.webhooks, integrationsApi.deliveries]
  const create = useAction(integrationsApi.createWebhook, {
    refreshes,
    onDone: (made) => {
      setSecret(made.secret)
      setUrl('')
      setEvents([])
    },
  })
  const update = useAction(integrationsApi.updateWebhook, { refreshes })
  const remove = useAction(integrationsApi.removeWebhook, { refreshes })
  const test = useAction(integrationsApi.testWebhook, {
    refreshes,
    onDone: () => toast('done', t('hooks.tested')),
  })
  const again = useAction(integrationsApi.sendAgain, { refreshes })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate({ body: { url, branchId, events } }, { onError })
  }
  const pause = (h: Webhook) =>
    update.mutate(
      {
        params: { id: h.id },
        body: { url: h.url, branchId: h.branchId, events: h.events, active: !h.active },
      },
      { onError },
    )
  const pick = (event: WebhookEvent, on: boolean) =>
    setEvents((now) => (on ? [...now, event] : now.filter((x) => x !== event)))
  const branchName = (id: string) => {
    const found = me.branches.find((b) => b.id === id)
    return found ? name(found) : ''
  }
  return (
    <>
      <Card title={t('hooks.title')}>
        <div className="grid gap-4">
          {secret && <SecretOnce label={t('hooks.secret')} value={secret} onDone={() => setSecret(null)} />}
          <form onSubmit={submit} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t('hooks.url')}
                hint={t('hooks.url_hint')}
                type="url"
                dir="ltr"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <SelectField
                label={t('branch')}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                options={me.branches.map((b) => ({ value: b.id, label: name(b) }))}
              />
            </div>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-1 text-sm font-medium">{t('hooks.when')}</legend>
              {WEBHOOK_EVENTS.map((event) => (
                <CheckboxField
                  key={event}
                  label={t(key(event))}
                  checked={events.includes(event)}
                  onChange={(on) => pick(event, on)}
                />
              ))}
            </fieldset>
            <Button type="submit" busy={create.isPending} disabled={!url.trim() || events.length === 0}>
              {t('hooks.add')}
            </Button>
          </form>
          <QueryView query={hooks}>
            {(rows) =>
              rows.length === 0 ? (
                <EmptyState title={t('hooks.none')} />
              ) : (
                <ul className="grid gap-2">
                  {rows.map((h) => (
                    <li key={h.id} className="grid gap-2 rounded-card border border-line p-4">
                      <code dir="ltr" className="break-all text-sm">
                        {h.url}
                      </code>
                      <p className="text-sm text-ink-soft">
                        {branchName(h.branchId)} · {h.events.map((e) => t(key(e))).join(' · ')}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {!h.active && <Badge tone="neutral">{t('hooks.paused')}</Badge>}
                        <Button
                          variant="secondary"
                          onClick={() => test.mutate({ params: { id: h.id } }, { onError })}
                        >
                          {t('hooks.test')}
                        </Button>
                        <Button variant="secondary" onClick={() => pause(h)}>
                          {t(h.active ? 'hooks.pause' : 'hooks.resume')}
                        </Button>
                        <Button
                          variant="quiet"
                          onClick={() => remove.mutate({ params: { id: h.id } }, { onError })}
                        >
                          {t('hooks.remove')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </Card>
      <Card title={t('sent.title')}>
        <QueryView query={sent}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('sent.none')} />
            ) : (
              <ul className="grid gap-2">
                {rows.map((d) => (
                  <li
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2"
                  >
                    <span>
                      {d.event === 'ping' ? t('event.ping') : t(key(d.event))}
                      <span className="block text-sm text-ink-soft">{format.dateTime(d.at)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge tone={d.state === 'delivered' ? 'good' : 'neutral'}>
                        {t(`sent.${d.state}`)}
                      </Badge>
                      <Button
                        variant="secondary"
                        onClick={() => again.mutate({ params: { id: d.id } }, { onError })}
                      >
                        {t('sent.again')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Card>
    </>
  )
}
